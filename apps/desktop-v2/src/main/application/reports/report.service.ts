import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import { readCollection, writeCollection, upsertById } from "../../infra/db/local-json.store";
import { listExtractedEvents } from "../extraction/extraction.service";
import { listEscalations } from "../escalations/escalations.service";
import { getRevenueForDate, getRevenueForRange } from "../revenue/revenue.service";
import { getResponseRateForRange } from "../response-rate/response-rate.service";
import { getRuntimeSettings } from "../settings/settings.runtime";
import {
  buildDailyReportPrompt,
  buildWeeklyReportPrompt,
  buildMonthlyReportPrompt
} from "../../infra/integrations/openai/prompts/report.prompt";
import type { DailyMetrics, DailyReport, WeeklyReport, MonthlyReport, ReportGenerateInput } from "../../../shared/schemas";

const TZ = "Europe/London";

// ── Helpers ───────────────────────────────────────────────────────────────────
function today(): string {
  return DateTime.now().setZone(TZ).toISODate() ?? new Date().toISOString().slice(0, 10);
}

function weekStartFor(date: string): string {
  const dt = DateTime.fromISO(date, { zone: TZ });
  return dt.startOf("week").toISODate()!;
}

function weekEndFor(date: string): string {
  const dt = DateTime.fromISO(date, { zone: TZ });
  return dt.endOf("week").toISODate()!;
}

function datesInRange(from: string, to: string): string[] {
  const dates: string[] = [];
  let cur = DateTime.fromISO(from, { zone: TZ });
  const end = DateTime.fromISO(to, { zone: TZ });
  while (cur <= end) {
    dates.push(cur.toISODate()!);
    cur = cur.plus({ days: 1 });
  }
  return dates;
}

function avg(arr: number[]): number {
  if (arr.length === 0) return 0;
  return Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10;
}

/** Compute satisfaction score 0-100 from event sentiments */
function satisfactionScore(events: Awaited<ReturnType<typeof listExtractedEvents>>): number {
  if (events.length === 0) return 75; // default neutral
  const sentimentWeights: Record<string, number> = {
    calm: 100,
    unknown: 70,
    unhappy: 40,
    frustrated: 25,
    angry: 5
  };
  const total = events.reduce((sum, e) => sum + (sentimentWeights[e.guestSentiment] ?? 70), 0);
  return Math.round(total / events.length);
}

async function callOpenAiForSummary(prompt: string, model: string, apiKey: string): Promise<string | undefined> {
  try {
    const resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "You are an STR operations manager generating a professional report." },
          { role: "user", content: prompt }
        ],
        temperature: 0.3,
        max_tokens: 600
      })
    });
    if (!resp.ok) return undefined;
    const body = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return body.choices?.[0]?.message?.content?.trim();
  } catch {
    return undefined;
  }
}

// ── Daily Report ──────────────────────────────────────────────────────────────
export async function generateDailyReport(
  date: string,
  withAiSummary = false
): Promise<DailyReport> {
  const [events, allMetrics, escalations, revenue] = await Promise.all([
    listExtractedEvents({ date }),
    readCollection<DailyMetrics>("daily_metrics"),
    listEscalations({ date }),
    getRevenueForDate(date)
  ]);

  const metrics = allMetrics.filter((m) => m.date === date);
  const occupancyRate = avg(metrics.map((m) => m.occupancyRate));
  const checkIns = metrics.reduce((s, m) => s + m.checkIns, 0);
  const checkOuts = metrics.reduce((s, m) => s + m.checkOuts, 0);

  const responseData = await getResponseRateForRange(date, date);

  const openIssues = events.filter((e) => e.status === "open").length;
  const criticalIssues = events.filter((e) => e.severity === "critical").length;

  const issuesByCategory: Record<string, number> = {};
  for (const e of events) {
    issuesByCategory[e.category] = (issuesByCategory[e.category] ?? 0) + 1;
  }

  const criticalEscalations = escalations.filter((e) => e.priority === "critical").length;
  const urgentEscalations = escalations.filter((e) => e.priority === "urgent").length;
  const openEscalations = escalations.filter((e) => e.status === "open").length;

  const now = new Date().toISOString();

  const report: DailyReport = {
    id: randomUUID(),
    date,
    occupancyRate,
    checkIns,
    checkOuts,
    totalRevenue: revenue.totalRevenue,
    anr: revenue.anr,
    currency: revenue.currency,
    avgResponseTimeMinutes: responseData.avgResponseTimeMinutes,
    responseRate: responseData.avgResponseRate,
    totalConversations: responseData.totalConversations,
    totalIssues: events.length,
    openIssues,
    criticalIssues,
    issuesByCategory,
    totalEscalations: escalations.length,
    criticalEscalations,
    urgentEscalations,
    openEscalations,
    satisfactionScore: satisfactionScore(events),
    status: "draft",
    createdAt: now
  };

  if (withAiSummary) {
    const settings = await getRuntimeSettings();
    if (settings.openaiApiKey) {
      const prompt = buildDailyReportPrompt({
        date,
        occupancyRate,
        totalRevenue: revenue.totalRevenue,
        anr: revenue.anr,
        currency: revenue.currency,
        checkIns,
        checkOuts,
        responseRate: responseData.avgResponseRate,
        totalIssues: events.length,
        openIssues,
        criticalIssues,
        issuesByCategory,
        totalEscalations: escalations.length,
        openEscalations
      });
      report.summaryText = await callOpenAiForSummary(prompt, settings.openaiModel, settings.openaiApiKey);
      report.generatedAt = new Date().toISOString();
      report.status = "generated";
    }
  }

  // Upsert (replace if same date exists)
  const all = await readCollection<DailyReport>("daily_reports");
  const filtered = all.filter((r) => r.date !== date);
  await writeCollection("daily_reports", [...filtered, report]);

  return report;
}

// ── Weekly Report ─────────────────────────────────────────────────────────────
export async function generateWeeklyReport(
  weekStart: string,
  withAiSummary = false
): Promise<WeeklyReport> {
  const weekEnd = weekEndFor(weekStart);
  const dates = datesInRange(weekStart, weekEnd);

  const [allMetrics, events, escalations, revenueRange, responseData] = await Promise.all([
    readCollection<DailyMetrics>("daily_metrics"),
    listExtractedEvents({ dateFrom: weekStart, dateTo: weekEnd }),
    listEscalations({ dateFrom: weekStart, dateTo: weekEnd }),
    getRevenueForRange(weekStart, weekEnd),
    getResponseRateForRange(weekStart, weekEnd)
  ]);

  const revenueByDate = new Map(revenueRange.map((r) => [r.date, r]));
  const metricsByDate = new Map<string, DailyMetrics[]>();
  for (const m of allMetrics) {
    if (m.date >= weekStart && m.date <= weekEnd) {
      const list = metricsByDate.get(m.date) ?? [];
      list.push(m);
      metricsByDate.set(m.date, list);
    }
  }

  const dayBreakdown = dates.map((d) => {
    const dayMetrics = metricsByDate.get(d) ?? [];
    const rev = revenueByDate.get(d);
    const dayEvents = events.filter((e) => e.date === d);
    const dayEscalations = escalations.filter((e) => e.date === d);
    return {
      date: d,
      occupancyRate: avg(dayMetrics.map((m) => m.occupancyRate)),
      revenue: rev?.totalRevenue ?? 0,
      issues: dayEvents.length,
      escalations: dayEscalations.length,
      checkIns: dayMetrics.reduce((s, m) => s + m.checkIns, 0),
      checkOuts: dayMetrics.reduce((s, m) => s + m.checkOuts, 0)
    };
  });

  const totalRevenue = revenueRange.reduce((s, r) => s + r.totalRevenue, 0);
  const daysWithRevenue = dayBreakdown.filter((d) => d.revenue > 0);
  const avgDailyRevenue = daysWithRevenue.length > 0 ? totalRevenue / daysWithRevenue.length : 0;

  const allAnr = allMetrics
    .filter((m) => m.date >= weekStart && m.date <= weekEnd && m.anr > 0)
    .map((m) => m.anr);
  const avgAnr = avg(allAnr);

  const currency = revenueRange[0]?.currency ?? "GBP";
  const openIssues = events.filter((e) => e.status === "open").length;
  const criticalIssues = events.filter((e) => e.severity === "critical").length;

  // Top issue categories
  const catCounts: Record<string, number> = {};
  for (const e of events) catCounts[e.category] = (catCounts[e.category] ?? 0) + 1;
  const topIssueCategories = Object.entries(catCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([category, count]) => ({ category, count }));

  const now = new Date().toISOString();
  const report: WeeklyReport = {
    id: randomUUID(),
    weekStart,
    weekEnd,
    avgOccupancyRate: avg(dayBreakdown.map((d) => d.occupancyRate).filter((v) => v > 0)),
    totalCheckIns: dayBreakdown.reduce((s, d) => s + d.checkIns, 0),
    totalCheckOuts: dayBreakdown.reduce((s, d) => s + d.checkOuts, 0),
    totalRevenue: Math.round(totalRevenue * 100) / 100,
    avgDailyRevenue: Math.round(avgDailyRevenue * 100) / 100,
    avgAnr,
    currency,
    avgResponseTimeMinutes: responseData.avgResponseTimeMinutes,
    avgResponseRate: responseData.avgResponseRate,
    totalConversations: responseData.totalConversations,
    totalIssues: events.length,
    openIssues,
    criticalIssues,
    topIssueCategories,
    totalEscalations: escalations.length,
    openEscalations: escalations.filter((e) => e.status === "open").length,
    days: dayBreakdown,
    status: "draft",
    createdAt: now
  };

  if (withAiSummary) {
    const settings = await getRuntimeSettings();
    if (settings.openaiApiKey) {
      const prompt = buildWeeklyReportPrompt({
        weekStart,
        weekEnd,
        totalRevenue,
        avgOccupancyRate: report.avgOccupancyRate,
        currency,
        totalIssues: events.length,
        openIssues,
        totalEscalations: escalations.length,
        avgResponseRate: responseData.avgResponseRate,
        topIssueCategories
      });
      report.summaryText = await callOpenAiForSummary(prompt, settings.openaiModel, settings.openaiApiKey!);
      report.generatedAt = new Date().toISOString();
      report.status = "generated";
    }
  }

  const all = await readCollection<WeeklyReport>("weekly_reports");
  const filtered = all.filter((r) => r.weekStart !== weekStart);
  await writeCollection("weekly_reports", [...filtered, report]);

  return report;
}

// ── Monthly Report ────────────────────────────────────────────────────────────
export async function generateMonthlyReport(
  year: number,
  month: number,
  withAiSummary = false
): Promise<MonthlyReport> {
  const dt = DateTime.fromObject({ year, month }, { zone: TZ });
  const monthStart = dt.startOf("month").toISODate()!;
  const monthEnd = dt.endOf("month").toISODate()!;

  const [allMetrics, events, escalations, revenueRange, responseData] = await Promise.all([
    readCollection<DailyMetrics>("daily_metrics"),
    listExtractedEvents({ dateFrom: monthStart, dateTo: monthEnd }),
    listEscalations({ dateFrom: monthStart, dateTo: monthEnd }),
    getRevenueForRange(monthStart, monthEnd),
    getResponseRateForRange(monthStart, monthEnd)
  ]);

  const metricsInMonth = allMetrics.filter((m) => m.date >= monthStart && m.date <= monthEnd);
  const totalRevenue = revenueRange.reduce((s, r) => s + r.totalRevenue, 0);
  const daysWithRevenue = revenueRange.length;
  const avgDailyRevenue = daysWithRevenue > 0 ? totalRevenue / daysWithRevenue : 0;
  const allAnr = metricsInMonth.filter((m) => m.anr > 0).map((m) => m.anr);
  const avgAnr = avg(allAnr);
  const currency = revenueRange[0]?.currency ?? metricsInMonth[0]?.currency ?? "GBP";

  // Week breakdown (4 or 5 weeks)
  const weeks: MonthlyReport["weeks"] = [];
  let weekCursor = dt.startOf("month");
  while (weekCursor.month === month) {
    const wStart = weekCursor.toISODate()!;
    const wEnd = weekCursor.endOf("week").month > month
      ? monthEnd
      : weekCursor.endOf("week").toISODate()!;
    const wRevenue = revenueRange.filter((r) => r.date >= wStart && r.date <= wEnd)
      .reduce((s, r) => s + r.totalRevenue, 0);
    const wMetrics = metricsInMonth.filter((m) => m.date >= wStart && m.date <= wEnd);
    const wIssues = events.filter((e) => e.date >= wStart && e.date <= wEnd).length;
    weeks.push({
      weekLabel: `${wStart} – ${wEnd}`,
      revenue: Math.round(wRevenue * 100) / 100,
      occupancyRate: avg(wMetrics.map((m) => m.occupancyRate).filter((v) => v > 0)),
      issues: wIssues
    });
    weekCursor = weekCursor.plus({ weeks: 1 }).startOf("week");
    if (weekCursor.month !== month) break;
  }

  // Issues by category
  const issuesByCategory: Record<string, number> = {};
  for (const e of events) issuesByCategory[e.category] = (issuesByCategory[e.category] ?? 0) + 1;

  const openEscalations = escalations.filter((e) => e.status === "open").length;
  const resolvedEscalations = escalations.filter((e) => e.status === "resolved").length;

  // Compare to prior month
  const priorDt = dt.minus({ months: 1 });
  const priorStart = priorDt.startOf("month").toISODate()!;
  const priorEnd = priorDt.endOf("month").toISODate()!;
  const priorRevenue = await getRevenueForRange(priorStart, priorEnd);
  const priorTotal = priorRevenue.reduce((s, r) => s + r.totalRevenue, 0);
  const priorMetrics = allMetrics.filter((m) => m.date >= priorStart && m.date <= priorEnd);
  const priorOccupancy = avg(priorMetrics.map((m) => m.occupancyRate).filter((v) => v > 0));
  const priorEvents = await listExtractedEvents({ dateFrom: priorStart, dateTo: priorEnd });

  const revenueChangePercent = priorTotal > 0 ? Math.round(((totalRevenue - priorTotal) / priorTotal) * 100 * 10) / 10 : undefined;
  const currentOccupancy = avg(metricsInMonth.map((m) => m.occupancyRate).filter((v) => v > 0));
  const occupancyChangePercent = priorOccupancy > 0 ? Math.round(((currentOccupancy - priorOccupancy) / priorOccupancy) * 100 * 10) / 10 : undefined;
  const issueChangePercent = priorEvents.length > 0 ? Math.round(((events.length - priorEvents.length) / priorEvents.length) * 100 * 10) / 10 : undefined;

  const now = new Date().toISOString();
  const report: MonthlyReport = {
    id: randomUUID(),
    year,
    month,
    monthLabel: dt.toFormat("MMMM yyyy"),
    avgOccupancyRate: currentOccupancy,
    totalCheckIns: metricsInMonth.reduce((s, m) => s + m.checkIns, 0),
    totalCheckOuts: metricsInMonth.reduce((s, m) => s + m.checkOuts, 0),
    occupiedDays: revenueRange.length,
    totalRevenue: Math.round(totalRevenue * 100) / 100,
    avgDailyRevenue: Math.round(avgDailyRevenue * 100) / 100,
    avgAnr,
    currency,
    avgResponseTimeMinutes: responseData.avgResponseTimeMinutes,
    avgResponseRate: responseData.avgResponseRate,
    totalConversations: responseData.totalConversations,
    satisfactionScore: satisfactionScore(events),
    totalIssues: events.length,
    openIssues: events.filter((e) => e.status === "open").length,
    criticalIssues: events.filter((e) => e.severity === "critical").length,
    issuesByCategory,
    totalEscalations: escalations.length,
    openEscalations,
    resolvedEscalations,
    revenueChangePercent,
    occupancyChangePercent,
    issueChangePercent,
    weeks,
    status: "draft",
    createdAt: now
  };

  if (withAiSummary) {
    const settings = await getRuntimeSettings();
    if (settings.openaiApiKey) {
      const prompt = buildMonthlyReportPrompt({
        monthLabel: report.monthLabel,
        totalRevenue,
        avgOccupancyRate: currentOccupancy,
        currency,
        totalIssues: events.length,
        satisfactionScore: report.satisfactionScore,
        revenueChangePercent,
        occupancyChangePercent,
        avgResponseRate: responseData.avgResponseRate,
        openEscalations
      });
      report.summaryText = await callOpenAiForSummary(prompt, settings.openaiModel, settings.openaiApiKey!);
      report.generatedAt = new Date().toISOString();
      report.status = "generated";
    }
  }

  const all = await readCollection<MonthlyReport>("monthly_reports");
  const filtered = all.filter((r) => !(r.year === year && r.month === month));
  await writeCollection("monthly_reports", [...filtered, report]);

  return report;
}

// ── List history ──────────────────────────────────────────────────────────────
export async function listDailyReports(limit = 30): Promise<DailyReport[]> {
  const all = await readCollection<DailyReport>("daily_reports");
  return all.slice(-limit).reverse();
}

export async function listWeeklyReports(limit = 12): Promise<WeeklyReport[]> {
  const all = await readCollection<WeeklyReport>("weekly_reports");
  return all.slice(-limit).reverse();
}

export async function listMonthlyReports(limit = 12): Promise<MonthlyReport[]> {
  const all = await readCollection<MonthlyReport>("monthly_reports");
  return all.slice(-limit).reverse();
}

export async function getDailyReport(date: string): Promise<DailyReport | null> {
  const all = await readCollection<DailyReport>("daily_reports");
  return all.find((r) => r.date === date) ?? null;
}

export async function getWeeklyReport(weekStart: string): Promise<WeeklyReport | null> {
  const all = await readCollection<WeeklyReport>("weekly_reports");
  return all.find((r) => r.weekStart === weekStart) ?? null;
}

export async function getMonthlyReport(year: number, month: number): Promise<MonthlyReport | null> {
  const all = await readCollection<MonthlyReport>("monthly_reports");
  return all.find((r) => r.year === year && r.month === month) ?? null;
}

// ── Unified generate entry-point ──────────────────────────────────────────────
export async function generateReport(
  input: ReportGenerateInput
): Promise<DailyReport | WeeklyReport | MonthlyReport> {
  const withAiSummary = input.withAiSummary ?? false;

  if (input.type === "daily") {
    const date = input.date ?? today();
    return generateDailyReport(date, withAiSummary);
  }

  if (input.type === "weekly") {
    const ws = input.weekStart ?? weekStartFor(today());
    return generateWeeklyReport(ws, withAiSummary);
  }

  // monthly
  const dt = DateTime.now().setZone(TZ);
  const year = input.year ?? dt.year;
  const month = input.month ?? dt.month;
  return generateMonthlyReport(year, month, withAiSummary);
}
