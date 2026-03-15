import { randomUUID } from "node:crypto";
import { readCollection, writeCollection } from "../../infra/db/local-json.store";
import type { ConversationRecord, ResponseRateRecord } from "../../../shared/schemas";

/**
 * Computes and persists response rate records for a given date from
 * conversation records that have timing data.
 */
export async function computeResponseRate(params: {
  date: string;
  hostawayAccountId?: string;
}): Promise<ResponseRateRecord[]> {
  const conversations = await readCollection<ConversationRecord>("raw_conversations");

  const relevant = conversations.filter(
    (c) =>
      c.conversationDate === params.date &&
      (!params.hostawayAccountId || c.hostawayAccountId === params.hostawayAccountId)
  );

  if (relevant.length === 0) return [];

  // Group by account
  const byAccount = new Map<string, ConversationRecord[]>();
  for (const c of relevant) {
    const list = byAccount.get(c.hostawayAccountId) ?? [];
    list.push(c);
    byAccount.set(c.hostawayAccountId, list);
  }

  const records: ResponseRateRecord[] = [];

  for (const [accountId, convs] of byAccount) {
    const withResponse = convs.filter((c) => c.responseTimeMinutes !== undefined);
    const responseTimes = withResponse
      .map((c) => c.responseTimeMinutes!)
      .filter((t) => t >= 0 && t < 24 * 60); // sanity: < 24h

    const avgResponseTime =
      responseTimes.length > 0
        ? Math.round(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length)
        : 0;

    const responseRate =
      convs.length > 0 ? Math.round((withResponse.length / convs.length) * 100 * 10) / 10 : 0;

    const record: ResponseRateRecord = {
      id: randomUUID(),
      date: params.date,
      hostawayAccountId: accountId,
      totalConversations: convs.length,
      conversationsWithResponse: withResponse.length,
      avgResponseTimeMinutes: avgResponseTime,
      responseRate,
      createdAt: new Date().toISOString()
    };

    records.push(record);
  }

  // Upsert by date+account
  const existing = await readCollection<ResponseRateRecord>("response_rate_records");
  const filtered = existing.filter(
    (r) =>
      r.date !== params.date ||
      (params.hostawayAccountId ? r.hostawayAccountId !== params.hostawayAccountId : false)
  );
  await writeCollection("response_rate_records", [...filtered, ...records]);

  return records;
}

/** Aggregate response rate for a date range */
export async function getResponseRateForRange(dateFrom: string, dateTo: string) {
  const all = await readCollection<ResponseRateRecord>("response_rate_records");
  const relevant = all.filter((r) => r.date >= dateFrom && r.date <= dateTo);

  if (relevant.length === 0) return { avgResponseRate: 0, avgResponseTimeMinutes: 0, totalConversations: 0 };

  const totalConversations = relevant.reduce((s, r) => s + r.totalConversations, 0);
  const avgResponseRate =
    Math.round(
      (relevant.reduce((s, r) => s + r.responseRate, 0) / relevant.length) * 10
    ) / 10;

  const timesWithData = relevant.filter((r) => r.avgResponseTimeMinutes > 0);
  const avgResponseTimeMinutes =
    timesWithData.length > 0
      ? Math.round(
          timesWithData.reduce((s, r) => s + r.avgResponseTimeMinutes, 0) / timesWithData.length
        )
      : 0;

  return { avgResponseRate, avgResponseTimeMinutes, totalConversations };
}
