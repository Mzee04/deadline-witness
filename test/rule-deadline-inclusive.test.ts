import { describe, expect, it } from "vitest";
import { decide } from "../src/core/verdict.js";

/**
 * Enforces AGENTS.md Rule 2: the deadline is inclusive.
 * An instant equal to the deadline is ON_TIME; LATE needs an instant strictly after it.
 */
describe("Rule 2: deadline is inclusive", () => {
  const deadline = "2026-12-03T08:00:00.000Z";
  const obs = (id: string, at: string, skewSeconds: number) => ({
    id,
    kind: "server_receipt" as const,
    at,
    skewSeconds,
  });

  it("treats a zero-skew instant equal to the deadline as ON_TIME", () => {
    const r = decide({ deadline, observations: [obs("s", deadline, 0)] });
    expect(r.verdict).toBe("ON_TIME");
    expect(r.window?.latest).toBe(deadline);
  });

  it("treats a window that ends exactly on the deadline as ON_TIME", () => {
    const r = decide({
      deadline,
      observations: [obs("s", "2026-12-03T07:59:59.000Z", 1)],
    });
    expect(r.window?.latest).toBe(deadline);
    expect(r.verdict).toBe("ON_TIME");
  });

  it("is LATE when the earliest allowed instant is 1 ms after the deadline", () => {
    const r = decide({
      deadline,
      observations: [obs("s", "2026-12-03T08:00:00.001Z", 0)],
    });
    expect(r.verdict).toBe("LATE");
    expect(r.window?.earliest).toBe("2026-12-03T08:00:00.001Z");
  });
});
