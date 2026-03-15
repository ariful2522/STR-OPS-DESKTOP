import { randomUUID } from "node:crypto";
import { readCollection, writeCollection } from "../../infra/db/local-json.store";
import type { RevenueRecord } from "../../../shared/schemas";

/** Returns all revenue records for a date range, grouped by date */
export async function getRevenueForRange(
  dateFrom: string,
  dateTo: string
): Promise<{ date: string; totalRevenue: number; currency: string; nightlyRate: number }[]> {
  const all = await readCollection<RevenueRecord>("revenue_records");

  // Group active reservations (those arriving on or before the date range end and departing after the range start)
  const byDate = new Map<string, { total: number; count: number; currency: string }>();

  for (const r of all) {
    // r.date is the arrival date; the reservation is "active" on arrival date
    if (r.date >= dateFrom && r.date <= dateTo) {
      const entry = byDate.get(r.date) ?? { total: 0, count: 0, currency: r.currency };
      entry.total += r.nightlyRate;
      entry.count++;
      entry.currency = r.currency;
      byDate.set(r.date, entry);
    }
  }

  return Array.from(byDate.entries())
    .map(([date, v]) => ({
      date,
      totalRevenue: Math.round(v.total * 100) / 100,
      currency: v.currency,
      nightlyRate: v.count > 0 ? Math.round((v.total / v.count) * 100) / 100 : 0
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function getRevenueForDate(date: string): Promise<{ totalRevenue: number; currency: string; anr: number }> {
  const all = await readCollection<RevenueRecord>("revenue_records");
  const relevant = all.filter((r) => r.date === date);

  if (relevant.length === 0) return { totalRevenue: 0, currency: "GBP", anr: 0 };

  const total = relevant.reduce((sum, r) => sum + r.nightlyRate, 0);
  const currency = relevant[0]!.currency;

  return {
    totalRevenue: Math.round(total * 100) / 100,
    currency,
    anr: relevant.length > 0 ? Math.round((total / relevant.length) * 100) / 100 : 0
  };
}

export async function listRevenueRecords(filters: {
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
}): Promise<RevenueRecord[]> {
  const all = await readCollection<RevenueRecord>("revenue_records");
  return all
    .filter((r) => {
      if (filters.dateFrom && r.date < filters.dateFrom) return false;
      if (filters.dateTo && r.date > filters.dateTo) return false;
      return true;
    })
    .slice(-(filters.limit ?? 500));
}
