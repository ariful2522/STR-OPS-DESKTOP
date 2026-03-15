import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { AppSettingsInput, HostawayAccount } from "@shared/schemas";
import type { ConnectionTestResult } from "@shared/ipc";
import { deploymentMode, getOpsApi } from "../lib/ops-api";

type EditableAccount = HostawayAccount & { token?: string };

function createAccount(): EditableAccount {
  return {
    id: crypto.randomUUID(),
    name: "",
    apiBaseUrl: "https://api.hostaway.com",
    active: true,
    token: ""
  };
}

export default function SettingsPage() {
  const mode = deploymentMode();

  const settingsQuery = useQuery({
    queryKey: ["settings"],
    queryFn: async () => {
      const result = await getOpsApi().settings.get();
      if (!result.ok) {
        throw new Error(result.error.message);
      }
      return result.data;
    }
  });

  const schedulerQuery = useQuery({
    queryKey: ["scheduler-status"],
    queryFn: async () => {
      const result = await getOpsApi().settings.getSchedulerStatus();
      if (!result.ok) {
        throw new Error(result.error.message);
      }
      return result.data;
    }
  });

  const [openaiApiKey, setOpenaiApiKey] = useState("");
  const [openaiModel, setOpenaiModel] = useState("gpt-4o-mini");
  const [schedulerEnabled, setSchedulerEnabled] = useState(true);
  const [reportTime, setReportTime] = useState("18:00");
  const [accounts, setAccounts] = useState<EditableAccount[]>([]);
  const [connectionResults, setConnectionResults] = useState<ConnectionTestResult[]>([]);

  useEffect(() => {
    if (!settingsQuery.data) {
      return;
    }
    setOpenaiModel(settingsQuery.data.openaiModel);
    setSchedulerEnabled(settingsQuery.data.schedulerEnabled);
    setReportTime(settingsQuery.data.reportTime);
    setAccounts(
      settingsQuery.data.hostawayAccounts.map((account) => ({
        ...account,
        token: ""
      }))
    );
  }, [settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async (input: AppSettingsInput) => {
      const result = await getOpsApi().settings.save(input);
      if (!result.ok) {
        throw new Error(result.error.message);
      }
      return result.data;
    },
    onSuccess: (saved) => {
      setOpenaiApiKey("");
      setConnectionResults([]);
      setAccounts(saved.hostawayAccounts.map((account) => ({ ...account, token: "" })));
      settingsQuery.refetch();
      schedulerQuery.refetch();
    }
  });

  const testConnectionsMutation = useMutation({
    mutationFn: async () => {
      const result = await getOpsApi().settings.testConnections();
      if (!result.ok) {
        throw new Error(result.error.message);
      }
      return result.data;
    },
    onSuccess: (results) => setConnectionResults(results)
  });

  const pipelineMutation = useMutation({
    mutationFn: async () => {
      const result = await getOpsApi().settings.runPipelineNow();
      if (!result.ok) {
        throw new Error(result.error.message);
      }
      return result.data;
    },
    onSuccess: async () => {
      await schedulerQuery.refetch();
    }
  });

  function updateAccount(id: string, patch: Partial<EditableAccount>) {
    setAccounts((current) => current.map((account) => (account.id === id ? { ...account, ...patch } : account)));
  }

  function removeAccount(id: string) {
    setAccounts((current) => current.filter((account) => account.id !== id));
  }

  function saveSettings() {
    saveMutation.mutate({
      openaiApiKey,
      openaiModel,
      schedulerEnabled,
      reportTime,
      hostawayAccounts: accounts.map((account) => ({
        id: account.id,
        name: account.name,
        apiBaseUrl: account.apiBaseUrl,
        active: account.active,
        token: account.token
      }))
    });
  }

  return (
    <section>
      <header className="page-header">
        <div>
          <div className="eyebrow">Settings</div>
          <h2 className="page-title">Manage integrations, scheduler behavior, and manual pipeline runs.</h2>
          <p className="muted mt-2 max-w-2xl text-sm leading-6">
            This release keeps configuration focused on OpenAI, Hostaway, and scheduler execution. Timezone and outbound email stay out of scope.
          </p>
          {mode !== "desktop" ? (
            <p className="mt-3 text-sm text-white/80">
              {mode === "web-api"
                ? "Web API mode is active. Requests go through your backend endpoint configured by VITE_STR_OPS_API_URL."
                : "Browser mode stores data locally and does not send live requests to Hostaway or OpenAI."}
            </p>
          ) : null}
        </div>
        <button type="button" className="button button-primary" onClick={saveSettings} disabled={saveMutation.isPending}>
          {saveMutation.isPending ? "Saving..." : "Save Settings"}
        </button>
      </header>

      <div className="space-y-6">
        <section className="panel p-6">
          <div className="eyebrow">OpenAI</div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <label className="block md:col-span-2">
              <span className="mb-2 block text-sm text-white/80">API key</span>
              <input
                className="input"
                type="password"
                placeholder={settingsQuery.data?.hasOpenAiKey ? "Stored securely. Enter to replace." : "sk-..."}
                value={openaiApiKey}
                onChange={(event) => setOpenaiApiKey(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm text-white/80">Model</span>
              <select className="select" value={openaiModel} onChange={(event) => setOpenaiModel(event.target.value)}>
                <option value="gpt-4o-mini">gpt-4o-mini</option>
                <option value="gpt-4o">gpt-4o</option>
                <option value="gpt-3.5-turbo">gpt-3.5-turbo</option>
              </select>
            </label>
          </div>
        </section>

        <section className="panel p-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="eyebrow">Hostaway Accounts</div>
              <p className="muted mt-2 text-sm">Connect one or more Hostaway accounts for sync and reporting.</p>
            </div>
            <button type="button" className="button button-secondary" onClick={() => setAccounts((current) => [...current, createAccount()])}>
              Add Account
            </button>
          </div>

          <div className="mt-5 space-y-4">
            {accounts.map((account) => (
              <div key={account.id} className="panel panel-strong p-4">
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  <label className="block">
                    <span className="mb-2 block text-sm text-white/80">Name</span>
                    <input className="input" value={account.name} onChange={(event) => updateAccount(account.id, { name: event.target.value })} />
                  </label>
                  <label className="block">
                    <span className="mb-2 block text-sm text-white/80">API base URL</span>
                    <input
                      className="input"
                      value={account.apiBaseUrl}
                      onChange={(event) => updateAccount(account.id, { apiBaseUrl: event.target.value })}
                    />
                  </label>
                  <label className="block">
                    <span className="mb-2 block text-sm text-white/80">Token</span>
                    <input
                      className="input"
                      type="password"
                      placeholder={settingsQuery.data?.hostawayTokenStatuses[account.id] ? "Stored securely. Enter to replace." : "Hostaway token"}
                      value={account.token ?? ""}
                      onChange={(event) => updateAccount(account.id, { token: event.target.value })}
                    />
                  </label>
                  <div className="flex items-end gap-3">
                    <label className="flex flex-1 items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm">
                      <span>Active</span>
                      <input
                        type="checkbox"
                        checked={account.active}
                        onChange={(event) => updateAccount(account.id, { active: event.target.checked })}
                      />
                    </label>
                    <button type="button" className="button button-danger" onClick={() => removeAccount(account.id)}>
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="panel p-6">
          <div className="eyebrow">Scheduler</div>
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <label className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm">
              <span>Enable daily pipeline</span>
              <input type="checkbox" checked={schedulerEnabled} onChange={(event) => setSchedulerEnabled(event.target.checked)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm text-white/80">Report time</span>
              <input className="input" type="time" value={reportTime} onChange={(event) => setReportTime(event.target.value)} />
            </label>
            <div className="panel panel-strong p-4 text-sm">
              <div className="muted">Scheduler status</div>
              <div className="mt-2 font-semibold text-white">
                {schedulerQuery.data?.currentlyRunning ? "Running" : schedulerQuery.data?.enabled ? "Enabled" : "Disabled"}
              </div>
              <div className="muted mt-2">Next run: {schedulerQuery.data?.nextRunAt ?? "Not scheduled"}</div>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                className="button button-primary w-full"
                onClick={() => pipelineMutation.mutate()}
                disabled={pipelineMutation.isPending}
              >
                {pipelineMutation.isPending ? "Running..." : "Run Pipeline Now"}
              </button>
            </div>
          </div>

          {pipelineMutation.data ? (
            <div className="mt-4 panel panel-strong p-4 text-sm">
              <div className="font-semibold text-white">Manual run: {pipelineMutation.data.status}</div>
              <div className="muted mt-2">Duration {pipelineMutation.data.durationMs} ms</div>
              <div className="mt-3 space-y-2">
                {pipelineMutation.data.steps.map((step) => (
                  <div key={step.step} className="flex items-center justify-between rounded-2xl bg-white/5 px-4 py-3">
                    <span>{step.step}</span>
                    <span>{step.status}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>

        <section className="panel p-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="eyebrow">Connection Tests</div>
              <p className="muted mt-2 text-sm">Validate OpenAI and Hostaway access with the current configuration.</p>
            </div>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => testConnectionsMutation.mutate()}
              disabled={testConnectionsMutation.isPending}
            >
              {testConnectionsMutation.isPending ? "Testing..." : "Test Connections"}
            </button>
          </div>

          <div className="mt-5 space-y-3">
            {connectionResults.map((result) => (
              <div key={result.service} className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm">
                <div>
                  <div className="font-semibold text-white">{result.service}</div>
                  <div className="muted mt-1">{result.hint ?? "Connection succeeded."}</div>
                </div>
                <div className="text-right">
                  <div className="font-semibold text-white">{result.status}</div>
                  <div className="muted mt-1">{result.latencyMs ? `${result.latencyMs} ms` : ""}</div>
                </div>
              </div>
            ))}

            {saveMutation.isError ? <div className="text-sm text-[var(--color-danger)]">{(saveMutation.error as Error).message}</div> : null}
            {testConnectionsMutation.isError ? (
              <div className="text-sm text-[var(--color-danger)]">{(testConnectionsMutation.error as Error).message}</div>
            ) : null}
            {settingsQuery.isLoading ? <div className="muted text-sm">Loading settings...</div> : null}
          </div>
        </section>
      </div>
    </section>
  );
}
