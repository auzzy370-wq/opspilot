import { describe, expect, it } from "vitest";
import { buildDailyVolume, complianceRate, median } from "@/lib/kpi/metrics";

describe("KPI helpers", () => {
  it("computes medians for odd and even counts", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
  it("compliance only counts finished clocks", () => {
    expect(complianceRate(["MET", "MET", "BREACHED", "ON_TRACK", "AT_RISK"])).toBeCloseTo(2 / 3);
    expect(complianceRate(["ON_TRACK"])).toBeNull();
  });
  it("builds a continuous daily series", () => {
    const now = new Date("2026-03-10T12:00:00Z");
    const series = buildDailyVolume([new Date("2026-03-10T01:00:00Z"), new Date("2026-03-09T01:00:00Z")], [new Date("2026-03-09T05:00:00Z")], 3, now);
    expect(series.map((p) => p.date)).toEqual(["2026-03-08", "2026-03-09", "2026-03-10"]);
    expect(series[1]).toEqual({ date: "2026-03-09", created: 1, resolved: 1 });
    expect(series[2].created).toBe(1);
  });
});
