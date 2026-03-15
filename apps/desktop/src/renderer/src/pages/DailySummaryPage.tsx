import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function DailySummaryPage(): JSX.Element {
  const [date, setDate] = useState(todayIsoDate());
  const [includeExecutiveSummary, setIncludeExecutiveSummary] = useState(true);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [editorText, setEditorText] = useState("");
  const [statusText, setStatusText] = useState("");

  const historyQuery = useQuery({
    queryKey: ["summary-history", date],
    queryFn: async () => {
      const response = await window.opsApi.summary.listHistory({ date, limit: 50 });
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    }
  });

  const selectedSummary = useMemo(
    () => (historyQuery.data ?? []).find((item) => item.id === selectedId) ?? (historyQuery.data ?? [])[0],
    [historyQuery.data, selectedId]
  );

  const exportFileMutation = useMutation({
    mutationFn: async (format: "text" | "email" | "pdf-ready") => {
      if (!selectedSummary) throw new Error("No summary selected");
      const response = await window.opsApi.summary.exportToFile({ id: selectedSummary.id, format });
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    },
    onSuccess: (data) => {
      setStatusText(`Exported ${data.format} file: ${data.filePath}`);
    },
    onError: (error) => setStatusText(`File export failed: ${(error as Error).message}`)
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const escalationResponse = await window.opsApi.escalations.evaluate({ date });
      if (!escalationResponse.ok) throw new Error(`Escalation evaluation failed: ${escalationResponse.error.message}`);

      const summaryResponse = await window.opsApi.summary.generate({
        date,
        timezone: "Europe/London",
        includeExecutiveSummary
      });
      if (!summaryResponse.ok) throw new Error(summaryResponse.error.message);

      return {
        summary: summaryResponse.data
      };
    },
    onSuccess: (data) => {
      setStatusText(`Summary generated: ${data.summary.id} (lite mode)`);
      setSelectedId(data.summary.id);
      setEditorText(data.summary.editedSummaryText ?? data.summary.generatedSummaryText);
      void historyQuery.refetch();
    },
    onError: (error) => {
      setStatusText(`Generate failed: ${(error as Error).message}`);
    }
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!selectedSummary) throw new Error("No summary selected");
      const response = await window.opsApi.summary.update({
        id: selectedSummary.id,
        editedSummaryText: editorText,
        reviewedFlag: true,
        generationStatus: "reviewed"
      });
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    },
    onSuccess: () => {
      setStatusText("Summary updated.");
      void historyQuery.refetch();
    },
    onError: (error) => setStatusText(`Update failed: ${(error as Error).message}`)
  });

  const exportMutation = useMutation({
    mutationFn: async (format: "text" | "email" | "pdf-ready") => {
      if (!selectedSummary) throw new Error("No summary selected");
      const response = await window.opsApi.summary.exportContent({ id: selectedSummary.id, format });
      if (!response.ok) throw new Error(response.error.message);
      return response.data;
    },
    onSuccess: async (data) => {
      await navigator.clipboard.writeText(data.content);
      setStatusText(`${data.format} content copied to clipboard.`);
    },
    onError: (error) => setStatusText(`Export failed: ${(error as Error).message}`)
  });

  return (
    <section className="space-y-4">
      <header>
        <h2 className="text-2xl font-semibold">Daily Summary Generator</h2>
        <p className="text-sm text-muted">Generate, review, edit, and export client-facing daily operations summaries.</p>
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-panel p-4 dark:border-slate-800">
        <label className="text-sm">
          Date
          <input
            type="date"
            className="ml-2 rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={includeExecutiveSummary}
            onChange={(event) => setIncludeExecutiveSummary(event.target.checked)}
          />
          Include Executive Summary
        </label>

        <button
          type="button"
          className="rounded bg-accent px-4 py-2 text-white"
          onClick={() => generateMutation.mutate()}
          disabled={generateMutation.isPending}
        >
          {generateMutation.isPending ? "Generating..." : "Generate Summary"}
        </button>
        <span className="text-sm text-muted">{statusText}</span>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <article className="rounded-lg border border-slate-200 bg-panel p-4 dark:border-slate-800">
          <h3 className="mb-3 text-lg font-semibold">Summary History (Selected Date)</h3>
          {historyQuery.isLoading ? <p className="text-sm text-muted">Loading history...</p> : null}
          {historyQuery.error ? <p className="text-sm text-red-600">Failed to load history.</p> : null}
          <div className="space-y-2">
            {(historyQuery.data ?? []).map((item) => (
              <button
                key={item.id}
                type="button"
                className="block w-full rounded border border-slate-200 p-3 text-left text-sm dark:border-slate-700"
                onClick={() => {
                  setSelectedId(item.id);
                  setEditorText(item.editedSummaryText ?? item.generatedSummaryText);
                }}
              >
                <p className="font-semibold">{item.summaryDate} | {item.generationStatus}</p>
                <p>Occupancy {item.occupancyPercent.toFixed(2)}% | ANR {item.anr.toFixed(2)}</p>
              </button>
            ))}
            {(historyQuery.data ?? []).length === 0 ? <p className="text-sm text-muted">No summaries for this date.</p> : null}
          </div>
        </article>

        <article className="rounded-lg border border-slate-200 bg-panel p-4 dark:border-slate-800">
          <h3 className="mb-3 text-lg font-semibold">Summary Preview & Edit</h3>
          <textarea
            className="h-96 w-full rounded border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-900"
            value={editorText}
            onChange={(event) => setEditorText(event.target.value)}
            placeholder="Select or generate a summary to edit"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => updateMutation.mutate()}>
              Save Edit
            </button>
            <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => exportMutation.mutate("text")}>
              Copy Text
            </button>
            <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => exportMutation.mutate("email")}>
              Copy Email-Ready
            </button>
            <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => exportMutation.mutate("pdf-ready")}>
              Copy PDF-Ready
            </button>
            <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => exportFileMutation.mutate("text")}>
              Export Text File
            </button>
            <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => exportFileMutation.mutate("email")}>
              Export Email File
            </button>
            <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={() => exportFileMutation.mutate("pdf-ready")}>
              Export PDF-Ready File
            </button>
          </div>
        </article>
      </div>
    </section>
  );
}
