export const SUMMARY_SYSTEM_PROMPT = `You are generating a client-facing STR Daily Operations Summary.

Write a short, professional, highly scannable daily report.

Rules:
- Keep it concise
- Keep it professional
- Use plain business language
- Mention only relevant items
- Avoid repeating the same issue twice
- If a section has no items, write None
- Prioritize unresolved or high-impact items
- Do not invent data
- Do not exaggerate`;

export const SUMMARY_FORMAT_TEMPLATE = `Operations Summary - [DATE]

Occupancy: [VALUE]
ANR: [VALUE]

Check-ins: [VALUE]
Check-outs: [VALUE]

Guest Issues:
- item
- item
or None

Maintenance:
- item
- item
or None

Cleaners:
- item
- item
or None

Reviews:
- item
- item
or None

Escalations:
- item
- item
or None`;
