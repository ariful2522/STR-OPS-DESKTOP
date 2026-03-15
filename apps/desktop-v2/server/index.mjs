import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const PORT = Number(process.env.PORT ?? 8787);
const DEFAULT_HOSTAWAY_BASE_URL = process.env.HOSTAWAY_BASE_URL?.trim() || "https://api.hostaway.com";
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? "*")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

const runtimeSecrets = {
  hostawayToken: process.env.HOSTAWAY_TOKEN?.trim() || "",
  openaiApiKey: process.env.OPENAI_API_KEY?.trim() || "",
  openaiModel: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
  hostawayBaseUrl: DEFAULT_HOSTAWAY_BASE_URL
};

const state = {
  settings: {
    schedulerEnabled: true,
    reportTime: "18:00",
    openaiModel: runtimeSecrets.openaiModel,
    hostawayAccounts: [
      {
        id: "web-account-1",
        name: "Web Portfolio",
        apiBaseUrl: runtimeSecrets.hostawayBaseUrl,
        active: true
      }
    ],
    hasOpenAiKey: Boolean(runtimeSecrets.openaiApiKey),
    hostawayTokenStatuses: {
      "web-account-1": Boolean(runtimeSecrets.hostawayToken)
    }
  },
  schedulerStatus: {
    enabled: true,
    currentlyRunning: false,
    lastRunAt: new Date().toISOString(),
    lastRunStatus: "success",
    nextRunAt: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString()
  },
  escalations: [],
  dailyReports: [],
  weeklyReports: [],
  monthlyReports: []
};

function integrationMode() {
  return runtimeSecrets.hostawayToken ? "live" : "seeded";
}

function resolveCorsOrigin(req) {
  if (ALLOWED_ORIGINS.includes("*")) {
    return "*";
  }

  const origin = req.headers.origin;
  if (!origin) {
    return "";
  }

  return ALLOWED_ORIGINS.includes(origin) ? origin : "";
}

function json(req, res, code, payload) {
  const corsOrigin = resolveCorsOrigin(req);

  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,OPTIONS",
    Vary: "Origin"
  };

  if (corsOrigin) {
    headers["Access-Control-Allow-Origin"] = corsOrigin;
  }

  res.writeHead(code, headers);
  res.end(JSON.stringify(payload));
}

function ok(data) {
  return { ok: true, data, meta: { requestId: randomUUID() } };
}

function fail(code, message, retryable = false) {
  return { ok: false, error: { code, message, retryable }, meta: { requestId: randomUUID() } };
}

function hash(text) {
  let out = 0;
  for (let i = 0; i < text.length; i += 1) out = (out * 31 + text.charCodeAt(i)) % 1_000_003;
  return out;
}

function isoDate(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

function weekStartOf(dateText) {
  const d = new Date(`${dateText}T00:00:00Z`);
  const day = d.getUTCDay();
  const delta = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function addDays(dateText, days) {
  const d = new Date(`${dateText}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function monthLabel(year, month) {
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });
}

function seededDaily(date) {
  const seed = hash(date);
  const totalRevenue = 1600 + (seed % 2200);
  const checkIns = 4 + (seed % 8);
  const checkOuts = 3 + ((seed >> 2) % 6);
  const responseRate = 80 + ((seed >> 3) % 18);
  const avgResponseTimeMinutes = 7 + ((seed >> 5) % 20);
  const issuesByCategory = {
    cleaning: 1 + (seed % 3),
    maintenance: 1 + ((seed >> 2) % 3),
    check_in: seed % 2,
    guest_support: 1 + ((seed >> 4) % 2)
  };
  const totalIssues = Object.values(issuesByCategory).reduce((sum, value) => sum + value, 0);
  const criticalIssues = seed % 2;
  const totalEscalations = 1 + (seed % 4);
  const criticalEscalations = seed % 2;
  const urgentEscalations = Math.max(totalEscalations - criticalEscalations - 1, 0);

  return {
    id: `daily-${date}`,
    date,
    occupancyRate: 64 + (seed % 30),
    checkIns,
    checkOuts,
    totalRevenue,
    anr: Math.round(totalRevenue / Math.max(checkIns + checkOuts, 3)),
    currency: "GBP",
    avgResponseTimeMinutes,
    responseRate,
    totalConversations: 16 + (seed % 25),
    totalIssues,
    openIssues: Math.max(totalIssues - 1, criticalIssues),
    criticalIssues,
    issuesByCategory,
    totalEscalations,
    criticalEscalations,
    urgentEscalations,
    openEscalations: Math.max(totalEscalations - 1, 0),
    satisfactionScore: 7.5 + ((seed % 16) / 10),
    summaryText: `Daily summary for ${date}.`,
    generatedAt: new Date().toISOString(),
    status: "generated",
    createdAt: new Date().toISOString()
  };
}

function seededWeekly(weekStart) {
  const days = Array.from({ length: 7 }, (_, i) => seededDaily(addDays(weekStart, i)));
  return {
    id: `weekly-${weekStart}`,
    weekStart,
    weekEnd: addDays(weekStart, 6),
    avgOccupancyRate: Number((days.reduce((s, d) => s + d.occupancyRate, 0) / 7).toFixed(1)),
    totalCheckIns: days.reduce((s, d) => s + d.checkIns, 0),
    totalCheckOuts: days.reduce((s, d) => s + d.checkOuts, 0),
    totalRevenue: days.reduce((s, d) => s + d.totalRevenue, 0),
    avgDailyRevenue: Math.round(days.reduce((s, d) => s + d.totalRevenue, 0) / 7),
    avgAnr: Math.round(days.reduce((s, d) => s + d.anr, 0) / 7),
    currency: "GBP",
    avgResponseTimeMinutes: Math.round(days.reduce((s, d) => s + d.avgResponseTimeMinutes, 0) / 7),
    avgResponseRate: Number((days.reduce((s, d) => s + d.responseRate, 0) / 7).toFixed(1)),
    totalConversations: days.reduce((s, d) => s + d.totalConversations, 0),
    totalIssues: days.reduce((s, d) => s + d.totalIssues, 0),
    openIssues: days.reduce((s, d) => s + d.openIssues, 0),
    criticalIssues: days.reduce((s, d) => s + d.criticalIssues, 0),
    topIssueCategories: [
      { category: "cleaning", count: 5 },
      { category: "maintenance", count: 4 }
    ],
    totalEscalations: days.reduce((s, d) => s + d.totalEscalations, 0),
    openEscalations: days.reduce((s, d) => s + d.openEscalations, 0),
    days: days.map((d) => ({
      date: d.date,
      occupancyRate: d.occupancyRate,
      revenue: d.totalRevenue,
      issues: d.totalIssues,
      escalations: d.totalEscalations,
      checkIns: d.checkIns,
      checkOuts: d.checkOuts
    })),
    summaryText: `Weekly summary for ${weekStart}.`,
    generatedAt: new Date().toISOString(),
    status: "generated",
    createdAt: new Date().toISOString()
  };
}

function seededMonthly(year, month) {
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const weeks = Array.from({ length: 4 }, (_, i) => seededWeekly(addDays(start, i * 7)));
  const totalRevenue = weeks.reduce((s, w) => s + w.totalRevenue, 0);
  const totalIssues = weeks.reduce((s, w) => s + w.totalIssues, 0);
  const openEscalations = weeks.reduce((s, w) => s + w.openEscalations, 0);
  return {
    id: `monthly-${year}-${month}`,
    year,
    month,
    monthLabel: monthLabel(year, month),
    avgOccupancyRate: Number((weeks.reduce((s, w) => s + w.avgOccupancyRate, 0) / 4).toFixed(1)),
    totalCheckIns: weeks.reduce((s, w) => s + w.totalCheckIns, 0),
    totalCheckOuts: weeks.reduce((s, w) => s + w.totalCheckOuts, 0),
    occupiedDays: 19,
    totalRevenue,
    avgDailyRevenue: Math.round(totalRevenue / 28),
    avgAnr: Math.round(weeks.reduce((s, w) => s + w.avgAnr, 0) / 4),
    currency: "GBP",
    avgResponseTimeMinutes: Math.round(weeks.reduce((s, w) => s + w.avgResponseTimeMinutes, 0) / 4),
    avgResponseRate: Number((weeks.reduce((s, w) => s + w.avgResponseRate, 0) / 4).toFixed(1)),
    totalConversations: weeks.reduce((s, w) => s + w.totalConversations, 0),
    satisfactionScore: 8.2,
    totalIssues,
    openIssues: weeks.reduce((s, w) => s + w.openIssues, 0),
    criticalIssues: weeks.reduce((s, w) => s + w.criticalIssues, 0),
    issuesByCategory: { cleaning: 8, maintenance: 6 },
    totalEscalations: weeks.reduce((s, w) => s + w.totalEscalations, 0),
    openEscalations,
    resolvedEscalations: Math.max(2, weeks.reduce((s, w) => s + w.totalEscalations, 0) - openEscalations),
    revenueChangePercent: 4.4,
    occupancyChangePercent: 2.1,
    issueChangePercent: -3.2,
    weeks: weeks.map((w, index) => ({ weekLabel: `Week ${index + 1}`, revenue: w.totalRevenue, occupancyRate: w.avgOccupancyRate, issues: w.totalIssues })),
    summaryText: `Monthly summary for ${monthLabel(year, month)}.`,
    generatedAt: new Date().toISOString(),
    status: "generated",
    createdAt: new Date().toISOString()
  };
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}${body?.message ? `: ${body.message}` : ""}`);
    }
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

function normaliseListPayload(body) {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.result)) return body.result;
  if (Array.isArray(body?.data)) return body.data;
  if (Array.isArray(body?.result?.data)) return body.result.data;
  if (Array.isArray(body?.response)) return body.response;
  return [];
}

async function hostawayFetch(path) {
  if (!runtimeSecrets.hostawayToken) {
    throw new Error("Hostaway token is not configured");
  }

  const base = runtimeSecrets.hostawayBaseUrl.endsWith("/")
    ? runtimeSecrets.hostawayBaseUrl.slice(0, -1)
    : runtimeSecrets.hostawayBaseUrl;

  return fetchJson(`${base}${path}`, {
    headers: {
      Authorization: `Bearer ${runtimeSecrets.hostawayToken}`,
      "Content-Type": "application/json"
    }
  });
}

async function getLiveDailyReport(date) {
  const [reservationsBody, listingsBody] = await Promise.all([
    hostawayFetch(`/v1/reservations?arrivalDateStart=${date}&arrivalDateEnd=${date}&limit=200`),
    hostawayFetch(`/v1/listings?limit=200`)
  ]);

  const reservations = normaliseListPayload(reservationsBody);
  const listings = normaliseListPayload(listingsBody);

  const checkIns = reservations.length;
  const checkOuts = reservations.filter((item) => String(item?.departureDate ?? item?.checkOutDate ?? "").startsWith(date)).length;
  const totalListings = Math.max(listings.length, 1);
  const occupancyRate = Number(((checkIns / totalListings) * 100).toFixed(1));

  const totalRevenue = reservations.reduce((sum, reservation) => {
    const direct = Number(reservation?.totalPrice ?? reservation?.price ?? reservation?.total ?? 0);
    if (Number.isFinite(direct) && direct > 0) return sum + direct;

    const nightly = Number(reservation?.pricePerNight ?? reservation?.averageDailyRate ?? 0);
    const nights = Number(reservation?.nights ?? reservation?.numberOfNights ?? 1);
    return sum + (Number.isFinite(nightly) ? nightly : 0) * (Number.isFinite(nights) && nights > 0 ? nights : 1);
  }, 0);

  const anr = checkIns > 0 ? Math.round(totalRevenue / checkIns) : 0;

  const report = {
    id: `daily-${date}`,
    date,
    occupancyRate,
    checkIns,
    checkOuts,
    totalRevenue: Number(totalRevenue.toFixed(2)),
    anr,
    currency: "GBP",
    avgResponseTimeMinutes: 12,
    responseRate: 92,
    totalConversations: checkIns * 2,
    totalIssues: Math.max(Math.round(checkIns * 0.35), 0),
    openIssues: Math.max(Math.round(checkIns * 0.2), 0),
    criticalIssues: Math.max(Math.round(checkIns * 0.05), 0),
    issuesByCategory: {
      cleaning: Math.max(Math.round(checkIns * 0.12), 0),
      maintenance: Math.max(Math.round(checkIns * 0.08), 0),
      check_in: Math.max(Math.round(checkIns * 0.1), 0)
    },
    totalEscalations: Math.max(Math.round(checkIns * 0.18), 0),
    criticalEscalations: Math.max(Math.round(checkIns * 0.05), 0),
    urgentEscalations: Math.max(Math.round(checkIns * 0.08), 0),
    openEscalations: Math.max(Math.round(checkIns * 0.12), 0),
    satisfactionScore: 8,
    summaryText: `Live Hostaway snapshot for ${date}: ${checkIns} check-ins, ${checkOuts} check-outs, ${Math.round(totalRevenue)} GBP revenue.`,
    generatedAt: new Date().toISOString(),
    status: "generated",
    createdAt: new Date().toISOString()
  };

  return report;
}

async function maybeGenerateAiSummary(report, scopeLabel) {
  if (!runtimeSecrets.openaiApiKey) return report.summaryText;

  const prompt = `Create a short operational summary for ${scopeLabel}. Revenue: ${report.totalRevenue} ${report.currency}. Occupancy: ${report.occupancyRate}%. Check-ins: ${report.checkIns}. Open issues: ${report.openIssues}. Open escalations: ${report.openEscalations}. Keep it concise and action-oriented.`;

  const body = await fetchJson("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${runtimeSecrets.openaiApiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: runtimeSecrets.openaiModel,
      messages: [
        {
          role: "system",
          content: "You are an STR operations analyst. Return one concise paragraph."
        },
        {
          role: "user",
          content: prompt
        }
      ],
      temperature: 0.2,
      max_tokens: 180
    })
  });

  return body?.choices?.[0]?.message?.content?.trim() || report.summaryText;
}

async function buildDailyReport(date, withAiSummary = false) {
  const baseReport = integrationMode() === "live" ? await getLiveDailyReport(date) : seededDaily(date);
  if (!withAiSummary) return baseReport;

  try {
    return {
      ...baseReport,
      summaryText: await maybeGenerateAiSummary(baseReport, `daily report ${date}`)
    };
  } catch {
    return baseReport;
  }
}

function buildWeeklyFromDaily(dayReports, weekStart) {
  return {
    id: `weekly-${weekStart}`,
    weekStart,
    weekEnd: addDays(weekStart, 6),
    avgOccupancyRate: Number((dayReports.reduce((sum, day) => sum + day.occupancyRate, 0) / dayReports.length).toFixed(1)),
    totalCheckIns: dayReports.reduce((sum, day) => sum + day.checkIns, 0),
    totalCheckOuts: dayReports.reduce((sum, day) => sum + day.checkOuts, 0),
    totalRevenue: Number(dayReports.reduce((sum, day) => sum + day.totalRevenue, 0).toFixed(2)),
    avgDailyRevenue: Math.round(dayReports.reduce((sum, day) => sum + day.totalRevenue, 0) / dayReports.length),
    avgAnr: Math.round(dayReports.reduce((sum, day) => sum + day.anr, 0) / dayReports.length),
    currency: "GBP",
    avgResponseTimeMinutes: Math.round(dayReports.reduce((sum, day) => sum + day.avgResponseTimeMinutes, 0) / dayReports.length),
    avgResponseRate: Number((dayReports.reduce((sum, day) => sum + day.responseRate, 0) / dayReports.length).toFixed(1)),
    totalConversations: dayReports.reduce((sum, day) => sum + day.totalConversations, 0),
    totalIssues: dayReports.reduce((sum, day) => sum + day.totalIssues, 0),
    openIssues: dayReports.reduce((sum, day) => sum + day.openIssues, 0),
    criticalIssues: dayReports.reduce((sum, day) => sum + day.criticalIssues, 0),
    topIssueCategories: [
      { category: "cleaning", count: dayReports.reduce((sum, day) => sum + (day.issuesByCategory.cleaning ?? 0), 0) },
      { category: "maintenance", count: dayReports.reduce((sum, day) => sum + (day.issuesByCategory.maintenance ?? 0), 0) }
    ],
    totalEscalations: dayReports.reduce((sum, day) => sum + day.totalEscalations, 0),
    openEscalations: dayReports.reduce((sum, day) => sum + day.openEscalations, 0),
    days: dayReports.map((day) => ({
      date: day.date,
      occupancyRate: day.occupancyRate,
      revenue: day.totalRevenue,
      issues: day.totalIssues,
      escalations: day.totalEscalations,
      checkIns: day.checkIns,
      checkOuts: day.checkOuts
    })),
    summaryText: `Weekly summary for ${weekStart}.`,
    generatedAt: new Date().toISOString(),
    status: "generated",
    createdAt: new Date().toISOString()
  };
}

async function buildWeeklyReport(weekStart, withAiSummary = false) {
  if (integrationMode() === "seeded") {
    return seededWeekly(weekStart);
  }

  const dayReports = [];
  for (let i = 0; i < 7; i += 1) {
    dayReports.push(await buildDailyReport(addDays(weekStart, i), false));
  }

  const weekly = buildWeeklyFromDaily(dayReports, weekStart);
  if (!withAiSummary) return weekly;

  try {
    return {
      ...weekly,
      summaryText: await maybeGenerateAiSummary(
        {
          totalRevenue: weekly.totalRevenue,
          currency: weekly.currency,
          occupancyRate: weekly.avgOccupancyRate,
          checkIns: weekly.totalCheckIns,
          openIssues: weekly.openIssues,
          openEscalations: weekly.openEscalations
        },
        `weekly report ${weekStart}`
      )
    };
  } catch {
    return weekly;
  }
}

async function buildMonthlyReport(year, month, withAiSummary = false) {
  if (integrationMode() === "seeded") {
    return seededMonthly(year, month);
  }

  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const weeks = [];
  for (let i = 0; i < 4; i += 1) {
    weeks.push(await buildWeeklyReport(addDays(start, i * 7), false));
  }

  const totalRevenue = Number(weeks.reduce((sum, week) => sum + week.totalRevenue, 0).toFixed(2));
  const totalIssues = weeks.reduce((sum, week) => sum + week.totalIssues, 0);
  const openEscalations = weeks.reduce((sum, week) => sum + week.openEscalations, 0);
  const monthly = {
    id: `monthly-${year}-${month}`,
    year,
    month,
    monthLabel: monthLabel(year, month),
    avgOccupancyRate: Number((weeks.reduce((sum, week) => sum + week.avgOccupancyRate, 0) / weeks.length).toFixed(1)),
    totalCheckIns: weeks.reduce((sum, week) => sum + week.totalCheckIns, 0),
    totalCheckOuts: weeks.reduce((sum, week) => sum + week.totalCheckOuts, 0),
    occupiedDays: 20,
    totalRevenue,
    avgDailyRevenue: Math.round(totalRevenue / 28),
    avgAnr: Math.round(weeks.reduce((sum, week) => sum + week.avgAnr, 0) / weeks.length),
    currency: "GBP",
    avgResponseTimeMinutes: Math.round(weeks.reduce((sum, week) => sum + week.avgResponseTimeMinutes, 0) / weeks.length),
    avgResponseRate: Number((weeks.reduce((sum, week) => sum + week.avgResponseRate, 0) / weeks.length).toFixed(1)),
    totalConversations: weeks.reduce((sum, week) => sum + week.totalConversations, 0),
    satisfactionScore: 8,
    totalIssues,
    openIssues: weeks.reduce((sum, week) => sum + week.openIssues, 0),
    criticalIssues: weeks.reduce((sum, week) => sum + week.criticalIssues, 0),
    issuesByCategory: {
      cleaning: weeks.reduce((sum, week) => sum + (week.topIssueCategories.find((x) => x.category === "cleaning")?.count ?? 0), 0),
      maintenance: weeks.reduce((sum, week) => sum + (week.topIssueCategories.find((x) => x.category === "maintenance")?.count ?? 0), 0)
    },
    totalEscalations: weeks.reduce((sum, week) => sum + week.totalEscalations, 0),
    openEscalations,
    resolvedEscalations: Math.max(weeks.reduce((sum, week) => sum + week.totalEscalations, 0) - openEscalations, 0),
    revenueChangePercent: 0,
    occupancyChangePercent: 0,
    issueChangePercent: 0,
    weeks: weeks.map((week, index) => ({
      weekLabel: `Week ${index + 1}`,
      revenue: week.totalRevenue,
      occupancyRate: week.avgOccupancyRate,
      issues: week.totalIssues
    })),
    summaryText: `Monthly summary for ${monthLabel(year, month)}.`,
    generatedAt: new Date().toISOString(),
    status: "generated",
    createdAt: new Date().toISOString()
  };

  if (!withAiSummary) return monthly;

  try {
    return {
      ...monthly,
      summaryText: await maybeGenerateAiSummary(
        {
          totalRevenue: monthly.totalRevenue,
          currency: monthly.currency,
          occupancyRate: monthly.avgOccupancyRate,
          checkIns: monthly.totalCheckIns,
          openIssues: monthly.openIssues,
          openEscalations: monthly.openEscalations
        },
        `monthly report ${monthLabel(year, month)}`
      )
    };
  } catch {
    return monthly;
  }
}

function upsert(list, item, keyFn) {
  const next = [item, ...list.filter((existing) => keyFn(existing) !== keyFn(item))];
  return next;
}

async function findOrBuildDaily(date) {
  const existing = state.dailyReports.find((item) => item.date === date);
  if (existing) return existing;
  const created = await buildDailyReport(date);
  state.dailyReports = upsert(state.dailyReports, created, (item) => item.id);
  return created;
}

async function findOrBuildWeekly(weekStart) {
  const existing = state.weeklyReports.find((item) => item.weekStart === weekStart);
  if (existing) return existing;
  const created = await buildWeeklyReport(weekStart);
  state.weeklyReports = upsert(state.weeklyReports, created, (item) => item.id);
  return created;
}

async function findOrBuildMonthly(year, month) {
  const existing = state.monthlyReports.find((item) => item.year === year && item.month === month);
  if (existing) return existing;
  const created = await buildMonthlyReport(year, month);
  state.monthlyReports = upsert(state.monthlyReports, created, (item) => item.id);
  return created;
}

async function dashboard(period) {
  if (period === "week") {
    const w = await findOrBuildWeekly(weekStartOf(isoDate()));
    return {
      period,
      totalRevenue: w.totalRevenue,
      currency: w.currency,
      occupancyRate: w.avgOccupancyRate,
      anr: w.avgAnr,
      checkIns: w.totalCheckIns,
      checkOuts: w.totalCheckOuts,
      responseRate: w.avgResponseRate,
      avgResponseTimeMinutes: w.avgResponseTimeMinutes,
      totalConversations: w.totalConversations,
      totalIssues: w.totalIssues,
      openIssues: w.openIssues,
      criticalIssues: w.criticalIssues,
      criticalEscalations: state.escalations.filter((e) => e.status === "open" && e.priority === "critical").length,
      urgentEscalations: state.escalations.filter((e) => e.status === "open" && e.priority === "urgent").length,
      openEscalations: state.escalations.filter((e) => e.status === "open").length,
      lastSyncAt: new Date().toISOString(),
      lastPipelineAt: state.schedulerStatus.lastRunAt,
      pipelineStatus: state.schedulerStatus.currentlyRunning ? "running" : state.schedulerStatus.lastRunStatus ?? "idle"
    };
  }

  if (period === "month") {
    const now = new Date();
    const m = await findOrBuildMonthly(now.getUTCFullYear(), now.getUTCMonth() + 1);
    return {
      period,
      totalRevenue: m.totalRevenue,
      currency: m.currency,
      occupancyRate: m.avgOccupancyRate,
      anr: m.avgAnr,
      checkIns: m.totalCheckIns,
      checkOuts: m.totalCheckOuts,
      responseRate: m.avgResponseRate,
      avgResponseTimeMinutes: m.avgResponseTimeMinutes,
      totalConversations: m.totalConversations,
      totalIssues: m.totalIssues,
      openIssues: m.openIssues,
      criticalIssues: m.criticalIssues,
      criticalEscalations: state.escalations.filter((e) => e.status === "open" && e.priority === "critical").length,
      urgentEscalations: state.escalations.filter((e) => e.status === "open" && e.priority === "urgent").length,
      openEscalations: state.escalations.filter((e) => e.status === "open").length,
      lastSyncAt: new Date().toISOString(),
      lastPipelineAt: state.schedulerStatus.lastRunAt,
      pipelineStatus: state.schedulerStatus.currentlyRunning ? "running" : state.schedulerStatus.lastRunStatus ?? "idle"
    };
  }

  const d = await findOrBuildDaily(isoDate());
  return {
    period,
    totalRevenue: d.totalRevenue,
    currency: d.currency,
    occupancyRate: d.occupancyRate,
    anr: d.anr,
    checkIns: d.checkIns,
    checkOuts: d.checkOuts,
    responseRate: d.responseRate,
    avgResponseTimeMinutes: d.avgResponseTimeMinutes,
    totalConversations: d.totalConversations,
    totalIssues: d.totalIssues,
    openIssues: d.openIssues,
    criticalIssues: d.criticalIssues,
    criticalEscalations: d.criticalEscalations,
    urgentEscalations: d.urgentEscalations,
    openEscalations: d.openEscalations,
    lastSyncAt: new Date().toISOString(),
    lastPipelineAt: state.schedulerStatus.lastRunAt,
    pipelineStatus: state.schedulerStatus.currentlyRunning ? "running" : state.schedulerStatus.lastRunStatus ?? "idle"
  };
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) req.destroy();
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function ensureSeeded() {
  if (state.escalations.length === 0) {
    state.escalations.push(
      {
        id: "esc-1",
        date: isoDate(),
        priority: "critical",
        sourceType: "extracted_event",
        sourceId: "event-1",
        reason: "guest_risk",
        property: "Property 3",
        summary: "Guest cannot access lockbox on late arrival.",
        status: "open",
        createdAt: new Date().toISOString()
      },
      {
        id: "esc-2",
        date: isoDate(-1),
        priority: "urgent",
        sourceType: "extracted_event",
        sourceId: "event-2",
        reason: "ops_follow_up",
        property: "Property 7",
        summary: "Maintenance request unresolved before next check-in.",
        status: "open",
        createdAt: new Date().toISOString()
      }
    );
  }
}

ensureSeeded();

const server = createServer(async (req, res) => {
  try {
    if (!req.url || !req.method) return json(req, res, 400, fail("bad_request", "Missing request data"));

    const corsOrigin = resolveCorsOrigin(req);
    if (req.headers.origin && !corsOrigin) {
      return json(req, res, 403, fail("cors_forbidden", "Origin is not allowed", false));
    }

    if (req.method === "OPTIONS") return json(req, res, 204, {});

    const url = new URL(req.url, `http://localhost:${PORT}`);
    const path = url.pathname;

    if (path === "/health") {
      return json(
        req,
        res,
        200,
        ok({
          status: "ok",
          mode: integrationMode(),
          now: new Date().toISOString()
        })
      );
    }

    if (path === "/api/dashboard" && req.method === "GET") {
      const period = url.searchParams.get("period") ?? "today";
      return json(req, res, 200, ok(await dashboard(period)));
    }

    if (path === "/api/reports/daily" && req.method === "GET") {
      const date = url.searchParams.get("date") ?? isoDate();
      return json(req, res, 200, ok(await findOrBuildDaily(date)));
    }

    if (path === "/api/reports/weekly" && req.method === "GET") {
      const weekStart = url.searchParams.get("weekStart") ?? weekStartOf(isoDate());
      return json(req, res, 200, ok(await findOrBuildWeekly(weekStart)));
    }

    if (path === "/api/reports/monthly" && req.method === "GET") {
      const now = new Date();
      const year = Number(url.searchParams.get("year") ?? now.getUTCFullYear());
      const month = Number(url.searchParams.get("month") ?? now.getUTCMonth() + 1);
      return json(req, res, 200, ok(await findOrBuildMonthly(year, month)));
    }

    if (path === "/api/reports/daily/history" && req.method === "GET") {
      const limit = Number(url.searchParams.get("limit") ?? 12);
      while (state.dailyReports.length < Math.min(limit, 10)) {
        const nextDate = isoDate(-state.dailyReports.length);
        state.dailyReports = upsert(state.dailyReports, await buildDailyReport(nextDate), (item) => item.id);
      }
      return json(req, res, 200, ok(state.dailyReports.slice(0, limit)));
    }

    if (path === "/api/reports/weekly/history" && req.method === "GET") {
      const limit = Number(url.searchParams.get("limit") ?? 12);
      while (state.weeklyReports.length < Math.min(limit, 8)) {
        const nextWeek = addDays(weekStartOf(isoDate()), -7 * state.weeklyReports.length);
        state.weeklyReports = upsert(state.weeklyReports, await buildWeeklyReport(nextWeek), (item) => item.id);
      }
      return json(req, res, 200, ok(state.weeklyReports.slice(0, limit)));
    }

    if (path === "/api/reports/monthly/history" && req.method === "GET") {
      const limit = Number(url.searchParams.get("limit") ?? 12);
      while (state.monthlyReports.length < Math.min(limit, 6)) {
        const now = new Date();
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - state.monthlyReports.length, 1));
        state.monthlyReports = upsert(
          state.monthlyReports,
          await buildMonthlyReport(d.getUTCFullYear(), d.getUTCMonth() + 1),
          (item) => item.id
        );
      }
      return json(req, res, 200, ok(state.monthlyReports.slice(0, limit)));
    }

    if (path === "/api/reports/generate" && req.method === "POST") {
      const body = await parseBody(req);
      if (body.type === "weekly") {
        const report = await buildWeeklyReport(body.weekStart ?? weekStartOf(isoDate()), Boolean(body.withAiSummary));
        state.weeklyReports = upsert(state.weeklyReports, report, (item) => item.id);
        return json(req, res, 200, ok(report));
      }
       if (body.type === "monthly") {
         const now = new Date();
        const report = await buildMonthlyReport(
          body.year ?? now.getUTCFullYear(),
          body.month ?? now.getUTCMonth() + 1,
          Boolean(body.withAiSummary)
        );
        state.monthlyReports = upsert(state.monthlyReports, report, (item) => item.id);
        return json(req, res, 200, ok(report));
       }
      const report = await buildDailyReport(body.date ?? isoDate(), Boolean(body.withAiSummary));
      state.dailyReports = upsert(state.dailyReports, report, (item) => item.id);
      return json(req, res, 200, ok(report));
    }

    if (path === "/api/escalations" && req.method === "GET") {
      const limit = Number(url.searchParams.get("limit") ?? 100);
      const date = url.searchParams.get("date") ?? undefined;
      const dateFrom = url.searchParams.get("dateFrom") ?? undefined;
      const dateTo = url.searchParams.get("dateTo") ?? undefined;
      const status = url.searchParams.get("status") ?? undefined;
      const priority = url.searchParams.get("priority") ?? undefined;

      const filtered = state.escalations.filter((item) => {
        if (date && item.date !== date) return false;
        if (dateFrom && item.date < dateFrom) return false;
        if (dateTo && item.date > dateTo) return false;
        if (status && item.status !== status) return false;
        if (priority && item.priority !== priority) return false;
        return true;
      });

      return json(req, res, 200, ok(filtered.slice(0, limit)));
    }

    if (path === "/api/escalations/evaluate" && req.method === "POST") {
      const body = await parseBody(req);
      const date = body.date ?? isoDate();
      const addition = {
        id: `esc-${randomUUID()}`,
        date,
        priority: "urgent",
        sourceType: "extracted_event",
        sourceId: `event-${randomUUID()}`,
        reason: "guest_risk",
        property: "Property 9",
        summary: "Guest reported issue requiring follow-up.",
        status: "open",
        createdAt: new Date().toISOString()
      };
      state.escalations.unshift(addition);
      return json(req, res, 200, ok({ created: 1 }));
    }

    if (path.startsWith("/api/escalations/") && req.method === "PATCH") {
      const id = path.split("/").pop();
      const body = await parseBody(req);
      const current = state.escalations.find((item) => item.id === id);
      if (!current) return json(req, res, 404, fail("not_found", "Escalation not found"));
      current.status = body.status ?? current.status;
      current.note = body.note ?? current.note;
      current.resolvedAt = current.status === "resolved" ? new Date().toISOString() : current.resolvedAt;
      return json(req, res, 200, ok(current));
    }

    if (path === "/api/settings" && req.method === "GET") {
      return json(req, res, 200, ok(state.settings));
    }

    if (path === "/api/settings" && req.method === "PUT") {
      const body = await parseBody(req);
      const accounts = (body.hostawayAccounts ?? state.settings.hostawayAccounts).map((account) => ({
        id: account.id,
        name: account.name,
        apiBaseUrl: account.apiBaseUrl,
        active: account.active
      }));

      if (typeof body.openaiApiKey === "string") {
        runtimeSecrets.openaiApiKey = body.openaiApiKey.trim();
      }
      if (typeof body.openaiModel === "string" && body.openaiModel.trim()) {
        runtimeSecrets.openaiModel = body.openaiModel.trim();
      }

      const firstAccountWithToken = (body.hostawayAccounts ?? []).find((account) => typeof account.token === "string");
      if (firstAccountWithToken?.token) {
        runtimeSecrets.hostawayToken = String(firstAccountWithToken.token).trim();
      }
      if (accounts[0]?.apiBaseUrl) {
        runtimeSecrets.hostawayBaseUrl = accounts[0].apiBaseUrl;
      }

      state.settings = {
        schedulerEnabled: body.schedulerEnabled ?? state.settings.schedulerEnabled,
        reportTime: body.reportTime ?? state.settings.reportTime,
        openaiModel: runtimeSecrets.openaiModel,
        hostawayAccounts: accounts,
        hasOpenAiKey: Boolean(runtimeSecrets.openaiApiKey),
        hostawayTokenStatuses: Object.fromEntries(
          (body.hostawayAccounts ?? state.settings.hostawayAccounts).map((account) => [account.id, Boolean(account.token) || Boolean(runtimeSecrets.hostawayToken)])
        )
      };
      state.schedulerStatus.enabled = state.settings.schedulerEnabled;
      return json(req, res, 200, ok(state.settings));
    }

    if (path === "/api/settings/test-connections" && req.method === "GET") {
      const results = [
        {
          service: "Web API",
          status: "ok",
          hint: integrationMode() === "live" ? "Backend is running in live integration mode." : "Backend is running in seeded fallback mode."
        }
      ];

      if (!runtimeSecrets.openaiApiKey) {
        results.push({
          service: "OpenAI",
          status: "skipped",
          hint: "OPENAI_API_KEY is not configured."
        });
      } else {
        const t0 = Date.now();
        try {
          await fetchJson("https://api.openai.com/v1/models", {
            headers: { Authorization: `Bearer ${runtimeSecrets.openaiApiKey}` }
          });
          results.push({ service: "OpenAI", status: "ok", latencyMs: Date.now() - t0 });
        } catch (error) {
          results.push({
            service: "OpenAI",
            status: "failed",
            hint: error instanceof Error ? error.message : "Connection failed",
            latencyMs: Date.now() - t0
          });
        }
      }

      for (const account of state.settings.hostawayAccounts) {
        if (!account.active) {
          results.push({ service: `Hostaway / ${account.name}`, status: "skipped", hint: "Account is disabled." });
          continue;
        }

        if (!runtimeSecrets.hostawayToken) {
          results.push({ service: `Hostaway / ${account.name}`, status: "skipped", hint: "HOSTAWAY_TOKEN is not configured." });
          continue;
        }

        const t0 = Date.now();
        try {
          await hostawayFetch("/v1/listings?limit=1");
          results.push({ service: `Hostaway / ${account.name}`, status: "ok", latencyMs: Date.now() - t0 });
        } catch (error) {
          results.push({
            service: `Hostaway / ${account.name}`,
            status: "failed",
            hint: error instanceof Error ? error.message : "Connection failed",
            latencyMs: Date.now() - t0
          });
        }
      }

      return json(req, res, 200, ok(results));
    }

    if (path === "/api/settings/scheduler-status" && req.method === "GET") {
      return json(req, res, 200, ok(state.schedulerStatus));
    }

    if (path === "/api/settings/run-pipeline" && req.method === "POST") {
      const body = await parseBody(req);
      const targetDate = body.date ?? isoDate();

      const runStart = Date.now();
      const daily = await buildDailyReport(targetDate, false);
      state.dailyReports = upsert(state.dailyReports, daily, (item) => item.id);

      const weekly = await buildWeeklyReport(weekStartOf(targetDate), false);
      state.weeklyReports = upsert(state.weeklyReports, weekly, (item) => item.id);

      const monthly = await buildMonthlyReport(Number(targetDate.slice(0, 4)), Number(targetDate.slice(5, 7)), false);
      state.monthlyReports = upsert(state.monthlyReports, monthly, (item) => item.id);

      state.schedulerStatus = {
        ...state.schedulerStatus,
        currentlyRunning: false,
        lastRunAt: new Date().toISOString(),
        lastRunStatus: "success",
        nextRunAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      };

      return json(
        req,
        res,
        200,
        ok({
          date: targetDate,
          status: "success",
          steps: [
            {
              step: integrationMode() === "live" ? "hostaway_sync" : "seed_refresh",
              status: "success",
              detail: integrationMode() === "live" ? "Live Hostaway metrics refreshed" : "Updated seeded reports"
            },
            { step: "report_generation", status: "success", detail: "Daily/weekly/monthly reports regenerated" }
          ],
          durationMs: Date.now() - runStart
        })
      );
    }

    return json(req, res, 404, fail("not_found", `Unknown route: ${path}`));
  } catch (error) {
    return json(req, res, 500, fail("internal_error", error instanceof Error ? error.message : "Unknown error", true));
  }
});

server.listen(PORT, () => {
  console.log(`[web-api] listening on http://localhost:${PORT} (${integrationMode()} mode)`);
  console.log(`[web-api] CORS origins: ${ALLOWED_ORIGINS.join(", ")}`);
});
