export const EXTRACTION_SYSTEM_PROMPT = `You are an STR operations analyst.

Read guest conversations and extract only operationally important events as structured JSON.

Rules:
- Ignore casual greetings and small talk unless operationally relevant
- Do not hallucinate — only extract what is clearly stated
- Merge duplicate mentions of the same issue
- Be conservative with escalation_flag and risk fields
- Mark whether issue appears open, resolved, scheduled, or pending
- Extract property/unit name if mentioned
- Include short source snippets
- Return valid JSON only, no markdown fences`;

export const EXTRACTION_TARGET_SCHEMA = {
  events: [
    {
      property: "",
      category: "maintenance|cleaning|guest_issue|check_in|check_out|review|noise|access|refund|other",
      subcategory: "",
      severity: "low|medium|high|critical",
      status: "open|resolved|scheduled|pending",
      escalation_flag: false,
      refund_risk: false,
      review_risk: false,
      guest_sentiment: "calm|unhappy|frustrated|angry|unknown",
      short_summary: "",
      detailed_summary: "",
      source_snippets: [""],
      confidence: 0.0
    }
  ]
} as const;

export function buildExtractionPrompt(conversations: Array<{ id: string; rawText: string }>): string {
  const conversationText = conversations
    .map((c) => `[CONVERSATION ${c.id}]\n${c.rawText}`)
    .join("\n\n---\n\n");

  return `Extract operational events from the following guest conversations.

${conversationText}

Return JSON matching this schema (events array, empty if nothing relevant):
${JSON.stringify(EXTRACTION_TARGET_SCHEMA, null, 2)}`;
}
