import { describe, expect, it } from "vitest";
import { ERRORS, isErrorCode } from "../../src/shared/errors.ts";

describe("error contract", () => {
  it("maps every code to an HTTP error status and a message", () => {
    for (const [code, spec] of Object.entries(ERRORS)) {
      expect(spec.status, code).toBeGreaterThanOrEqual(400);
      expect(spec.status, code).toBeLessThan(600);
      expect(spec.message.length, code).toBeGreaterThan(0);
    }
  });

  it("recognises only known codes", () => {
    expect(isErrorCode("PIN_NOT_FOUND")).toBe(true);
    expect(isErrorCode("toString")).toBe(false);
    expect(isErrorCode(42)).toBe(false);
  });
});
