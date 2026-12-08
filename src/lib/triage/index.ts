import { OpenAiTriageProvider } from "./openai";
import { RulesTriageProvider } from "./rules";
import type { TriageInput, TriageProviderClient, TriageResult } from "./types";

export * from "./types";
export { RulesTriageProvider, buildSuggestedReply } from "./rules";
export { OpenAiTriageProvider } from "./openai";

/**
 * Picks the LLM provider when OPENAI_API_KEY is set, otherwise rules.
 * Any LLM failure (timeout, bad JSON, invalid enum) falls back to rules.
 */
export class TriageService {
  private readonly primary: TriageProviderClient | null;
  private readonly fallback: TriageProviderClient;

  constructor(primary: TriageProviderClient | null, fallback: TriageProviderClient = new RulesTriageProvider()) {
    this.primary = primary;
    this.fallback = fallback;
  }

  static fromEnv(env: Record<string, string | undefined> = process.env): TriageService {
    const key = env.OPENAI_API_KEY?.trim();
    const primary = key ? new OpenAiTriageProvider({ apiKey: key, model: env.OPENAI_MODEL || undefined }) : null;
    return new TriageService(primary);
  }

  async triage(input: TriageInput): Promise<TriageResult & { fallbackReason?: string }> {
    if (this.primary) {
      try {
        return await this.primary.triage(input);
      } catch (err) {
        const result = await this.fallback.triage(input);
        return { ...result, fallbackReason: err instanceof Error ? err.message : String(err) };
      }
    }
    return this.fallback.triage(input);
  }
}
