export const REPORT_SYSTEM_PROMPT = `You are an STR operations manager generating a concise, professional report.

Rules:
- Write in plain business language
- Be concise — no padding or repetition
- Highlight revenue performance vs context if available
- Prioritise open issues and unresolved escalations
- Never invent data
- Do not use markdown headers or bullet symbols, use plain text sections`;

export function buildDailyReportPrompt(data: {
  date: string;
  occupancyRate: number;
  totalRevenue: number;
  anr: number;
  currency: string;
  checkIns: number;
  checkOuts: number;
  responseRate: number;
  totalIssues: number;
  openIssues: number;
  criticalIssues: number;
  issuesByCategory: Record<string, number>;
  totalEscalations: number;
  openEscalations: number;
}): string {
  return `Generate a STR Daily Operations Summary for ${data.date}.

Metrics:
- Occupancy: ${data.occupancyRate.toFixed(1)}%
- Revenue: ${data.currency}${data.totalRevenue.toFixed(0)}
- Avg Nightly Rate: ${data.currency}${data.anr.toFixed(0)}
- Check-ins: ${data.checkIns}, Check-outs: ${data.checkOuts}
- Guest Response Rate: ${data.responseRate.toFixed(1)}%
- Total Issues: ${data.totalIssues} (${data.openIssues} open, ${data.criticalIssues} critical)
- Issues by Category: ${JSON.stringify(data.issuesByCategory)}
- Active Escalations: ${data.openEscalations} of ${data.totalEscalations}

Write a 3-5 paragraph operations summary for this day.`;
}

export function buildWeeklyReportPrompt(data: {
  weekStart: string;
  weekEnd: string;
  totalRevenue: number;
  avgOccupancyRate: number;
  currency: string;
  totalIssues: number;
  openIssues: number;
  totalEscalations: number;
  avgResponseRate: number;
  topIssueCategories: Array<{ category: string; count: number }>;
}): string {
  return `Generate a STR Weekly Operations Summary for ${data.weekStart} to ${data.weekEnd}.

Metrics:
- Total Revenue: ${data.currency}${data.totalRevenue.toFixed(0)}
- Avg Occupancy: ${data.avgOccupancyRate.toFixed(1)}%
- Guest Response Rate: ${data.avgResponseRate.toFixed(1)}%
- Total Issues: ${data.totalIssues} (${data.openIssues} open)
- Active Escalations: ${data.totalEscalations}
- Top Issue Categories: ${data.topIssueCategories.map((c) => `${c.category}(${c.count})`).join(", ")}

Write a concise weekly operations summary highlighting trends and key actions.`;
}

export function buildMonthlyReportPrompt(data: {
  monthLabel: string;
  totalRevenue: number;
  avgOccupancyRate: number;
  currency: string;
  totalIssues: number;
  satisfactionScore: number;
  revenueChangePercent?: number;
  occupancyChangePercent?: number;
  avgResponseRate: number;
  openEscalations: number;
}): string {
  const revChange =
    data.revenueChangePercent !== undefined
      ? `${data.revenueChangePercent > 0 ? "+" : ""}${data.revenueChangePercent.toFixed(1)}% vs prior month`
      : "no prior month data";

  return `Generate a STR Monthly Operations Summary for ${data.monthLabel}.

Metrics:
- Total Revenue: ${data.currency}${data.totalRevenue.toFixed(0)} (${revChange})
- Avg Occupancy: ${data.avgOccupancyRate.toFixed(1)}%${data.occupancyChangePercent !== undefined ? ` (${data.occupancyChangePercent > 0 ? "+" : ""}${data.occupancyChangePercent.toFixed(1)}% vs prior)` : ""}
- Guest Satisfaction Score: ${data.satisfactionScore}/100
- Guest Response Rate: ${data.avgResponseRate.toFixed(1)}%
- Total Issues: ${data.totalIssues}
- Open Escalations: ${data.openEscalations}

Write a concise monthly operations review covering performance, guest experience, and operational highlights.`;
}
