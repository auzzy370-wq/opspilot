import { describe, expect, it, vi } from "vitest";
import { RulesTriageProvider, classifyCategory, classifyPriority } from "@/lib/triage/rules";
import { OpenAiTriageProvider } from "@/lib/triage/openai";
import { TriageService } from "@/lib/triage";

describe("rules triage", () => {
  it.each([
    ["Charged twice", "I was charged twice for my subscription, please refund", "BILLING"],
    ["App crash", "The dashboard shows an error and crashes when loading", "TECHNICAL"],
    ["Locked out", "I can't log in, password reset link expired", "ACCOUNT"],
    ["CSV export", "It would be great if you could add CSV export", "FEATURE_REQUEST"],
    ["Hello", "Just saying hi to the team", "OTHER"],
  ])("categorizes %s as %s", (subject, body, expected) => {
    expect(classifyCategory(`${subject}\n${body}`).category).toBe(expected);
  });

  it("marks outages urgent and questions low", () => {
    expect(classifyPriority("URGENT production is down", "TECHNICAL")).toBe("URGENT");
    expect(classifyPriority("How do I change my avatar?", "OTHER")).toBe("LOW");
    expect(classifyPriority("Something odd happened", "OTHER")).toBe("MEDIUM");
  });

  it("returns a suggested reply addressed to the customer generically", async () => {
    const r = await new RulesTriageProvider().triage({ subject: "Invoice", body: "Please resend my invoice" });
    expect(r.provider).toBe("RULES");
    expect(r.suggestedReply).toContain("Hi there");
    expect(r.confidence).toBeGreaterThan(0);
    expect(r.confidence).toBeLessThanOrEqual(0.85);
  });
});

function fakeFetch(status: number, content: unknown) {
  return vi.fn(async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status }),
  ) as unknown as typeof fetch;
}

describe("LLM triage with fallback", () => {
  const input = { subject: "Refund", body: "I was charged twice" };

  it("uses validated LLM output", async () => {
    const llm = new OpenAiTriageProvider({
      apiKey: "k",
      fetchImpl: fakeFetch(200, { category: "BILLING", priority: "HIGH", summary: "Double charge", suggestedReply: "Sorry!", confidence: 0.9 }),
    });
    const r = await new TriageService(llm).triage(input);
    expect(r.provider).toBe("OPENAI");
    expect(r.priority).toBe("HIGH");
  });

  it("falls back to rules when the LLM returns an invalid category", async () => {
    const llm = new OpenAiTriageProvider({
      apiKey: "k",
      fetchImpl: fakeFetch(200, { category: "NONSENSE", priority: "HIGH", summary: "x", suggestedReply: "y", confidence: 0.9 }),
    });
    const r = await new TriageService(llm).triage(input);
    expect(r.provider).toBe("RULES");
    expect(r.category).toBe("BILLING");
    expect(r.fallbackReason).toBeTruthy();
  });

  it("falls back to rules on HTTP errors", async () => {
    const llm = new OpenAiTriageProvider({ apiKey: "k", fetchImpl: fakeFetch(500, {}) });
    const r = await new TriageService(llm).triage(input);
    expect(r.provider).toBe("RULES");
  });

  it("uses rules when no API key is configured", async () => {
    const r = await TriageService.fromEnv({}).triage(input);
    expect(r.provider).toBe("RULES");
  });
});
