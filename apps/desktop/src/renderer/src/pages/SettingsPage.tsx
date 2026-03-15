import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { AppSettingsInputSchema, type AppSettingsInput } from "@str-ops/shared-contracts";

const defaultValues: AppSettingsInput = {
  schedulerEnabled: true,
  neonDatabaseUrl: "",
  defaultTimezone: "Europe/London",
  reportSendTime: "18:00",
  recipients: [],
  hostawayAccounts: [],
  summaryPreferences: {
    includeReviews: true,
    includeEscalationsOnlyWhenOpen: true
  },
  escalationPreferences: {
    autoEscalateAccessIssues: true,
    autoEscalateRefundRisk: true
  }
};

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: number | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (typeof timeoutId === "number") {
      window.clearTimeout(timeoutId);
    }
  }
}

function getHostawayTokenWarning(token: string): string | undefined {
  const value = token.trim();
  if (value.length === 0) return undefined;

  // Hostaway access tokens are JWT-like in docs; this helps catch pasted client secrets.
  const segments = value.split(".");
  const looksJwtLike = segments.length === 3 && segments.every((segment) => segment.length > 0);

  if (!looksJwtLike) {
    return "Token does not look like a Hostaway access token. Paste access_token from /v1/accessTokens, not client_secret.";
  }

  if (value.length < 60) {
    return "Token seems unusually short. Verify you pasted the full Hostaway access_token.";
  }

  return undefined;
}

function parseIngestionStats(message?: string): string | undefined {
  if (!message) return undefined;
  const match = message.match(/messages\s+fetched\s+(\d+),\s*inserted\s+(\d+),\s*skipped\s+(\d+)/i);
  if (!match) return undefined;
  const fetched = match[1] ?? "0";
  const inserted = match[2] ?? "0";
  const skipped = match[3] ?? "0";
  return `fetched ${fetched}, inserted ${inserted}, skipped ${skipped}`;
}

export function SettingsPage(): JSX.Element {
  const [statusText, setStatusText] = useState<string>("");
  const [hostawayTokenMasks, setHostawayTokenMasks] = useState<Record<string, string | undefined>>({});

  const settingsQuery = useQuery({
    queryKey: ["app-settings"],
    retry: false,
    queryFn: async () => {
      if (!window.opsApi?.settings) {
        throw new Error("Desktop API bridge unavailable. Please open this app in the Electron window.");
      }
      const response = await withTimeout(window.opsApi.settings.get(), 10_000, "Settings request timed out after 10s");
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    }
  });

  const schedulerStatusQuery = useQuery({
    queryKey: ["scheduler-status"],
    retry: false,
    queryFn: async () => {
      if (!window.opsApi?.settings) {
        throw new Error("Desktop API bridge unavailable. Please open this app in the Electron window.");
      }
      const response = await withTimeout(
        window.opsApi.settings.getSchedulerStatus(),
        10_000,
        "Scheduler status request timed out after 10s"
      );
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    }
  });

  const form = useForm<AppSettingsInput>({
    resolver: zodResolver(AppSettingsInputSchema),
    defaultValues
  });

  const accounts = useFieldArray({ control: form.control, name: "hostawayAccounts" });

  const saveMutation = useMutation({
    mutationFn: async (payload: AppSettingsInput) => {
      const response = await window.opsApi.settings.save(payload);
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    },
    onSuccess: (data) => {
      setStatusText("Settings saved.");
      setHostawayTokenMasks(
        Object.fromEntries(data.hostawayAccounts.map((item) => [item.id, item.tokenMasked]))
      );
      form.reset({
        ...form.getValues(),
        openaiApiKey: "",
        hostawayAccounts: data.hostawayAccounts.map((item) => ({
          id: item.id,
          name: item.name,
          apiBaseUrl: item.apiBaseUrl,
          token: "",
          active: item.active
        }))
      });
    },
    onError: (error) => {
      setStatusText(`Save failed: ${(error as Error).message}`);
    }
  });

  const testMutation = useMutation({
    mutationFn: async () => {
      const response = await window.opsApi.settings.testConnections();
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    },
    onSuccess: (data) => {
      const summary = data.map((item) => `${item.provider}: ${item.ok ? "OK" : "FAIL"} (${item.message})`).join(" | ");
      setStatusText(summary);
    },
    onError: (error) => {
      setStatusText(`Connection test failed: ${(error as Error).message}`);
    }
  });

  const runPipelineMutation = useMutation({
    mutationFn: async () => {
      const response = await window.opsApi.settings.runDailyPipelineNow();
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    },
    onSuccess: (data) => {
      setStatusText(`Manual pipeline run ${data.status} for ${data.runDate}${data.message ? `: ${data.message}` : ""}`);
      void schedulerStatusQuery.refetch();
    },
    onError: (error) => {
      setStatusText(`Manual run failed: ${(error as Error).message}`);
    }
  });

  useEffect(() => {
    if (!settingsQuery.data) return;

    setHostawayTokenMasks(
      Object.fromEntries(settingsQuery.data.hostawayAccounts.map((item) => [item.id, item.tokenMasked]))
    );

    form.reset({
      schedulerEnabled: settingsQuery.data.schedulerEnabled,
      neonDatabaseUrl: settingsQuery.data.neonDatabaseUrl,
      defaultTimezone: settingsQuery.data.defaultTimezone,
      reportSendTime: settingsQuery.data.reportSendTime,
      recipients: settingsQuery.data.recipients,
      openaiApiKey: "",
      summaryPreferences: settingsQuery.data.summaryPreferences,
      escalationPreferences: settingsQuery.data.escalationPreferences,
      hostawayAccounts: settingsQuery.data.hostawayAccounts.map((item) => ({
        id: item.id,
        name: item.name,
        apiBaseUrl: item.apiBaseUrl,
        token: "",
        active: item.active
      }))
    });
  }, [form, settingsQuery.data]);

  if (settingsQuery.isLoading) {
    return <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">Loading settings...</div>;
  }

  if (settingsQuery.error) {
    return (
      <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-red-700">
        Failed to load settings: {(settingsQuery.error as Error).message}
      </div>
    );
  }

  return (
    <section className="space-y-4">
      <header>
        <h2 className="text-2xl font-semibold">Settings</h2>
        <p className="text-sm text-muted">Configure API keys, schedule, recipients, and integration accounts.</p>
      </header>

      <form
        onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
        className="grid gap-4 rounded-lg border border-slate-200 bg-panel p-4 dark:border-slate-800"
      >
        <div className="grid gap-4 md:grid-cols-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" {...form.register("schedulerEnabled")} /> Enable Scheduler Automation
          </label>

          <label className="flex flex-col gap-1 text-sm">
            OpenAI API Key
            <input type="password" className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900" {...form.register("openaiApiKey")} />
            <span className="text-xs text-muted">Current: {settingsQuery.data?.openaiApiKeyMasked ?? "Not configured"}</span>
          </label>

          <label className="flex flex-col gap-1 text-sm">
            Neon Database URL
            <input
              className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
              placeholder="postgresql://..."
              {...form.register("neonDatabaseUrl")}
            />
          </label>

          <label className="flex flex-col gap-1 text-sm">
            Default Timezone
            <input className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900" {...form.register("defaultTimezone")} />
          </label>

          <label className="flex flex-col gap-1 text-sm">
            Report Send Time (HH:mm)
            <input className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900" {...form.register("reportSendTime")} />
          </label>

          <label className="flex flex-col gap-1 text-sm">
            Recipients (comma separated)
            <input
              className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
              value={form.watch("recipients").join(",")}
              onChange={(event) => {
                const recipients = event.target.value
                  .split(",")
                  .map((item) => item.trim())
                  .filter(Boolean);
                form.setValue("recipients", recipients, { shouldDirty: true });
              }}
            />
          </label>
        </div>

        <div className="rounded border border-slate-200 p-3 dark:border-slate-700">
          <h3 className="mb-2 text-sm font-semibold">Scheduler Status</h3>
          {schedulerStatusQuery.isLoading ? <p className="text-sm text-muted">Loading scheduler status...</p> : null}
          {schedulerStatusQuery.error ? <p className="text-sm text-red-600">Failed to load scheduler status.</p> : null}
          {schedulerStatusQuery.data ? (
            <div className="grid gap-2 text-sm md:grid-cols-2">
              <p>Enabled: {schedulerStatusQuery.data.enabled ? "Yes" : "No"}</p>
              <p>In flight: {schedulerStatusQuery.data.inFlight ? "Yes" : "No"}</p>
              <p>Timezone: {schedulerStatusQuery.data.timezone}</p>
              <p>Send time: {schedulerStatusQuery.data.reportSendTime}</p>
              <p>Next run: {schedulerStatusQuery.data.nextRunAtLocal ?? "N/A"}</p>
              <p>Last run: {schedulerStatusQuery.data.lastRunAt ?? "N/A"}</p>
              <p>Status: {schedulerStatusQuery.data.lastRunStatus ?? "N/A"}</p>
              <p>Message: {schedulerStatusQuery.data.lastRunMessage ?? "N/A"}</p>
              <p>Last ingestion: {parseIngestionStats(schedulerStatusQuery.data.lastRunMessage) ?? "N/A"}</p>
            </div>
          ) : null}

          <div className="mt-3">
            <button
              type="button"
              className="rounded border border-slate-300 px-4 py-2"
              onClick={() => runPipelineMutation.mutate()}
              disabled={runPipelineMutation.isPending}
            >
              {runPipelineMutation.isPending ? "Running Pipeline..." : "Run Daily Pipeline Now"}
            </button>
          </div>
        </div>

        <div className="rounded border border-slate-200 p-3 dark:border-slate-700">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Hostaway Accounts</h3>
            <button
              type="button"
              className="rounded border border-slate-300 px-3 py-1 text-sm"
              onClick={() =>
                accounts.append({
                  id: crypto.randomUUID(),
                  name: "",
                  apiBaseUrl: "https://api.hostaway.com",
                  token: "",
                  active: true
                })
              }
            >
              Add Account
            </button>
          </div>

          <div className="space-y-3">
            {accounts.fields.map((field, index) => (
              <div key={field.id} className="grid gap-2 rounded border border-slate-200 p-3 dark:border-slate-700 md:grid-cols-5">
                <input className="rounded border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-900" placeholder="Account name" {...form.register(`hostawayAccounts.${index}.name`)} />
                <input className="rounded border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-900" placeholder="API base URL" {...form.register(`hostawayAccounts.${index}.apiBaseUrl`)} />
                <div className="flex flex-col gap-1">
                  <input type="password" className="rounded border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-900" placeholder="Token (leave blank to keep)" {...form.register(`hostawayAccounts.${index}.token`)} />
                  <span className="text-xs text-muted">
                    Current: {hostawayTokenMasks[form.getValues(`hostawayAccounts.${index}.id`)] ?? "Not configured"}
                  </span>
                  {(() => {
                    const tokenWarning = getHostawayTokenWarning(form.watch(`hostawayAccounts.${index}.token`) ?? "");
                    return tokenWarning ? <span className="text-xs text-amber-700">{tokenWarning}</span> : null;
                  })()}
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" {...form.register(`hostawayAccounts.${index}.active`)} /> Active
                </label>
                <button type="button" className="rounded border border-red-300 px-2 py-1 text-sm text-red-700" onClick={() => accounts.remove(index)}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button type="submit" className="rounded bg-accent px-4 py-2 text-white" disabled={saveMutation.isPending}>
            {saveMutation.isPending ? "Saving..." : "Save Settings"}
          </button>
          <button type="button" className="rounded border border-slate-300 px-4 py-2" onClick={() => testMutation.mutate()} disabled={testMutation.isPending}>
            {testMutation.isPending ? "Testing..." : "Test Connections"}
          </button>
          <span className="text-sm text-muted">{statusText}</span>
        </div>
      </form>
    </section>
  );
}
