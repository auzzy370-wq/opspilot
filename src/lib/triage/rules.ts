import type { Priority, TicketCategory } from "@prisma/client";
import type { TriageInput, TriageProviderClient, TriageResult } from "./types";

/**
 * Deterministic keyword triage. Used when no LLM key is configured and as the
 * fallback when an LLM call fails, so ingestion never blocks on an external API.
 */

type Rule = { pattern: RegExp; weight: number };

const CATEGORY_RULES: Record<Exclude<TicketCategory, "OTHER">, Rule[]> = {
  BILLING: [
    { pattern: /\b(invoice|billing|charged?|refund|payment|subscription|receipt|credit card|overcharged?|pricing)\b/gi, weight: 2 },
    { pattern: /\b(plan|upgrade|downgrade|renew(al)?)\b/gi, weight: 1 },
  ],
  TECHNICAL: [
    { pattern: /\b(error|bug|crash(es|ed)?|broken|not working|fails?|failure|500|timeout|outage|down|slow|exception)\b/gi, weight: 2 },
    { pattern: /\b(api|integration|webhook|sync|loading)\b/gi, weight: 1 },
  ],
  ACCOUNT: [
    { pattern: /\b(log ?in|sign ?in|password|locked out|2fa|mfa|account access|reset|verify|verification|sso)\b/gi, weight: 2 },
    { pattern: /\b(email address|profile|username)\b/gi, weight: 1 },
  ],
  FEATURE_REQUEST: [
    { pattern: /\b(feature request|would be (great|nice)|please add|suggestion|wish|roadmap|could you add)\b/gi, weight: 3 },
    { pattern: /\b(enhancement|improvement)\b/gi, weight: 1 },
  ],
};

const URGENCY_RULES: { pattern: RegExp; priority: Priority }[] = [
  { pattern: /\b(urgent|asap|emergency|critical|immediately|production (is )?down|outage|can'?t access|locked out|data loss)\b/i, priority: "URGENT" },
  { pattern: /\b(blocked|broken|not working|failing|error|crash|charged twice|overcharged)\b/i, priority: "HIGH" },
  { pattern: /\b(question|how do i|wondering|curious|feature request|suggestion)\b/i, priority: "LOW" },
];

function countMatches(text: string, rule: Rule): number {
  const matches = text.match(rule.pattern);
  return matches ? matches.length * rule.weight : 0;
}

export function classifyCategory(text: string): { category: TicketCategory; score: number; runnerUp: number } {
  const scores = (Object.keys(CATEGORY_RULES) as (keyof typeof CATEGORY_RULES)[]).map((category) => ({
    category,
    score: CATEGORY_RULES[category].reduce((sum, rule) => sum + countMatches(text, rule), 0),
  }));
  scores.sort((a, b) => b.score - a.score);
  const [top, second] = scores;
  if (top.score === 0) return { category: "OTHER", score: 0, runnerUp: 0 };
  return { category: top.category, score: top.score, runnerUp: second.score };
}

export function classifyPriority(text: string, category: TicketCategory): Priority {
  for (const rule of URGENCY_RULES) {
    if (rule.priority === "LOW") continue;
    if (rule.pattern.test(text)) return rule.priority;
  }
  if (URGENCY_RULES[2].pattern.test(text) || category === "FEATURE_REQUEST") return "LOW";
  return "MEDIUM";
}

const REPLY_TEMPLATES: Record<TicketCategory, string> = {
  BILLING:
    "Hi {name},\n\nThanks for reaching out about your billing. I'm looking into the charges on your account now and will follow up with what I find, including any correction if one is needed.\n\nBest,\nSupport Team",
  TECHNICAL:
    "Hi {name},\n\nSorry for the trouble. To help us reproduce this, could you share the steps you took, any error message you saw, and roughly when it happened? We're investigating and will keep you posted.\n\nBest,\nSupport Team",
  ACCOUNT:
    "Hi {name},\n\nThanks for contacting us about your account. For security, we may need to verify a few details before making changes. In the meantime, you can use the \"Forgot password\" link on the sign-in page to reset your password.\n\nBest,\nSupport Team",
  FEATURE_REQUEST:
    "Hi {name},\n\nThank you for the suggestion! I've shared it with our product team. We can't promise a timeline, but customer feedback like yours directly shapes what we build next.\n\nBest,\nSupport Team",
  OTHER:
    "Hi {name},\n\nThanks for getting in touch. We've received your message and a member of our team will get back to you shortly.\n\nBest,\nSupport Team",
};

export function buildSuggestedReply(category: TicketCategory, customerName?: string | null): string {
  const name = customerName?.trim() ? customerName.trim().split(/\s+/)[0] : "there";
  return REPLY_TEMPLATES[category].replace("{name}", name);
}

export function summarize(subject: string, body: string, maxLength = 160): string {
  const clean = body.replace(/\s+/g, " ").trim();
  const firstSentence = clean.match(/^.*?[.!?](\s|$)/)?.[0]?.trim() ?? clean;
  const base = firstSentence.length >= 20 ? firstSentence : clean || subject;
  return base.length > maxLength ? base.slice(0, maxLength - 1).trimEnd() + "…" : base;
}

export class RulesTriageProvider implements TriageProviderClient {
  readonly name = "RULES" as const;

  async triage(input: TriageInput): Promise<TriageResult> {
    const text = `${input.subject}\n${input.body}`;
    const { category, score, runnerUp } = classifyCategory(text);
    const priority = classifyPriority(text, category);
    // Confidence grows with evidence and with the gap to the next category.
    const confidence = score === 0 ? 0.3 : Math.min(0.85, 0.45 + 0.1 * score + 0.05 * (score - runnerUp));
    return {
      category,
      priority,
      summary: summarize(input.subject, input.body),
      suggestedReply: buildSuggestedReply(category),
      confidence: Math.round(confidence * 100) / 100,
      provider: "RULES",
    };
  }
}
