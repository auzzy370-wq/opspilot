import { describe, expect, it } from "vitest";
import { assertCan, can, ForbiddenError } from "@/lib/rbac";

describe("RBAC", () => {
  it("viewers are read-only", () => {
    expect(can("VIEWER", "ticket:read")).toBe(true);
    expect(can("VIEWER", "ticket:reply")).toBe(false);
    expect(can("VIEWER", "ticket:update")).toBe(false);
  });
  it("agents can work tickets but not manage settings", () => {
    expect(can("AGENT", "ticket:reply")).toBe(true);
    expect(can("AGENT", "apikey:manage")).toBe(false);
    expect(can("AGENT", "member:manage")).toBe(false);
  });
  it("admins manage settings but cannot manage the org itself", () => {
    expect(can("ADMIN", "sla:manage")).toBe(true);
    expect(can("ADMIN", "org:manage")).toBe(false);
    expect(can("OWNER", "org:manage")).toBe(true);
  });
  it("assertCan throws ForbiddenError", () => {
    expect(() => assertCan("VIEWER", "ticket:update")).toThrow(ForbiddenError);
  });
});
