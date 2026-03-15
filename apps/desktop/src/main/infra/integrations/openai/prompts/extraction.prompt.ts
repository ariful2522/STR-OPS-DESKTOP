export const EXTRACTION_SYSTEM_PROMPT = `You are an STR operations analyst.

You read daily guest conversations and internal operations conversations and extract only operationally important events into structured JSON.

Rules:
- Ignore greetings, thanks, and casual conversation unless operationally relevant
- Do not hallucinate facts
- Be conservative
- Merge duplicate mentions
- Prefer short factual summaries
- Mark whether issue appears open, resolved, scheduled, or pending
- Mark escalation_flag true only when justified
- Extract property/unit if available
- Extract guest sentiment if relevant
- Include source snippets supporting the event
- Return JSON only`;

export const EXTRACTION_TARGET_SCHEMA = {
  events: [
    {
      property: "",
      category: "",
      subcategory: "",
      severity: "low|medium|high|critical",
      status: "open|resolved|scheduled|pending",
      escalation_flag: true,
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
