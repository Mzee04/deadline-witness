import demoCase from "../../fixtures/demo-case.json" with { type: "json" };
import demoExpected from "../../fixtures/demo-verdict-expected.json" with { type: "json" };

/** Fixed case served by GET /api/demo/verdict. */
export const DEMO_CASE = demoCase;

/** Verdict and window the live scheduled check must match. */
export const DEMO_EXPECTED = demoExpected;
