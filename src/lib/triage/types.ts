import type { Priority, TicketCategory, TriageProvider } from "@prisma/client";

export interface TriageInput {
  subject: string;
  body: string;
}

export interface TriageResult {
  category: TicketCategory;
  priority: Priority;
  summary: string;
  suggestedReply: string;
  /** 0..1 — how sure the triage is about category + priority. */
  confidence: number;
  provider: TriageProvider;
}

export interface TriageProviderClient {
  readonly name: TriageProvider;
  triage(input: TriageInput): Promise<TriageResult>;
}

export const CATEGORIES: TicketCategory[] = ["BILLING", "TECHNICAL", "ACCOUNT", "FEATURE_REQUEST", "OTHER"];
export const PRIORITIES: Priority[] = ["LOW", "MEDIUM", "HIGH", "URGENT"];
