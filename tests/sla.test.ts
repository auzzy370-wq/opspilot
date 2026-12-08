import { describe, expect, it } from "vitest";
import { computeDueDates, DEFAULT_SLA_TARGETS, evaluateClock, evaluateTicketSla } from "@/lib/sla/sla";

const t0 = new Date("2026-01-01T00:00:00Z");
const mins = (n: number) => new Date(t0.getTime() + n * 60_000);

describe("computeDueDates", () => {
  it("uses the priority targets", () => {
    const due = computeDueDates(t0, DEFAULT_SLA_TARGETS.URGENT);
    expect(due.firstResponseDueAt).toEqual(mins(15));
    expect(due.resolutionDueAt).toEqual(mins(240));
  });
});

describe("evaluateClock", () => {
  const due = mins(100);
  it("is ON_TRACK early in the window", () => {
    expect(evaluateClock({ start: t0, due, completedAt: null, now: mins(10) })).toBe("ON_TRACK");
  });
  it("is AT_RISK after 75% of the window", () => {
    expect(evaluateClock({ start: t0, due, completedAt: null, now: mins(75) })).toBe("AT_RISK");
    expect(evaluateClock({ start: t0, due, completedAt: null, now: mins(99) })).toBe("AT_RISK");
  });
  it("is BREACHED when still running past due", () => {
    expect(evaluateClock({ start: t0, due, completedAt: null, now: mins(101) })).toBe("BREACHED");
  });
  it("is MET when completed on time (inclusive)", () => {
    expect(evaluateClock({ start: t0, due, completedAt: mins(100), now: mins(500) })).toBe("MET");
  });
  it("is BREACHED when completed late", () => {
    expect(evaluateClock({ start: t0, due, completedAt: mins(101), now: mins(500) })).toBe("BREACHED");
  });
});

describe("evaluateTicketSla", () => {
  it("does not flag a PENDING ticket's resolution clock as at risk", () => {
    const r = evaluateTicketSla(
      { createdAt: t0, status: "PENDING", firstResponseDueAt: mins(60), resolutionDueAt: mins(100), firstRespondedAt: mins(5), resolvedAt: null },
      mins(90),
    );
    expect(r.resolutionSla).toBe("ON_TRACK");
    expect(r.firstResponseSla).toBe("MET");
  });
  it("still marks a PENDING ticket breached after the due time", () => {
    const r = evaluateTicketSla(
      { createdAt: t0, status: "PENDING", firstResponseDueAt: mins(60), resolutionDueAt: mins(100), firstRespondedAt: null, resolvedAt: null },
      mins(120),
    );
    expect(r.resolutionSla).toBe("BREACHED");
    expect(r.firstResponseSla).toBe("BREACHED");
  });
});
