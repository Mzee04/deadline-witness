import { describe, expect, it } from "vitest";
import { app } from "../src/api/app.js";
import { MAX_SKEW_SECONDS } from "../src/core/types.js";

describe("POST /api/verdict", () => {
  it("returns a report", async () => {
    const res = await app.request("/api/verdict", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ deadline: "2026-12-03T08:00:00Z", observations: [{ id: "s", kind: "server_receipt", at: "2026-12-03T07:00:00Z", skewSeconds: 5 }] }) });
    expect(res.status).toBe(200);
    expect((await res.json()).verdict).toBe("ON_TIME");
  });
  it("400 on invalid input", async () => {
    const res = await app.request("/api/verdict", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
    expect(res.status).toBe(400);
  });
  it("400 on non-JSON", async () => {
    const res = await app.request("/api/verdict", { method: "POST", body: "nope" });
    expect(res.status).toBe(400);
  });
  it("returns wouldSettle for a straddling case", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deadline: "2026-12-03T08:00:00Z",
        observations: [{ id: "e", kind: "server_receipt", at: "2026-12-03T07:59:00Z", skewSeconds: 120 }],
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.verdict).toBe("INCONCLUSIVE");
    expect(body.wouldSettle).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ proves: "ON_TIME", via: "tighten", observationId: "e" }),
      ]),
    );
  });

});

describe("GET /health", () => {
  it("reports the service is up", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.service).toBe("deadline-witness");
  });
});

describe("input limits and invalid instants", () => {
  const valid = {
    deadline: "2026-12-03T08:00:00Z",
    observations: [{ id: "s", kind: "server_receipt", at: "2026-12-03T07:00:00Z", skewSeconds: 5 }],
  };

  it("400 on a datetime offset that is not a real instant", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...valid, deadline: "2026-12-03T08:00:00+99:99" }),
    });
    expect(res.status).toBe(400);
  });

  it("400 on a skew larger than the allowed maximum", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deadline: valid.deadline,
        observations: [{ id: "s", kind: "server_receipt", at: "2026-12-03T07:00:00Z", skewSeconds: 9_000_000_000_000 }],
      }),
    });
    expect(res.status).toBe(400);
  });

  it("400 when there are too many observations", async () => {
    const observations = Array.from({ length: 51 }, (_, i) => ({
      id: `o${i}`,
      kind: "server_receipt",
      at: "2026-12-03T07:00:00Z",
      skewSeconds: 1,
    }));
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deadline: valid.deadline, observations }),
    });
    expect(res.status).toBe(400);
  });

  it("413 when the body is larger than the limit", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": "40000" },
      body: "x".repeat(40_000),
    });
    expect(res.status).toBe(413);
  });

  it("400 on an instant with more than three fractional-second digits", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deadline: valid.deadline,
        observations: [{ id: "s", kind: "server_receipt", at: "2026-12-03T07:00:00.1234Z", skewSeconds: 5 }],
      }),
    });
    expect(res.status).toBe(400);
  });

  it("400 on a whitespace-only observation ID", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deadline: valid.deadline,
        observations: [{ id: "   ", kind: "server_receipt", at: "2026-12-03T07:00:00Z", skewSeconds: 5 }],
      }),
    });
    expect(res.status).toBe(400);
  });

  it("400 on a clock error finer than one millisecond", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deadline: valid.deadline,
        observations: [{ id: "s", kind: "server_receipt", at: "2026-12-03T07:00:00Z", skewSeconds: 0.0004 }],
      }),
    });
    expect(res.status).toBe(400);
  });

  it("accepts a clock error of exactly the allowed maximum", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deadline: valid.deadline,
        observations: [{ id: "s", kind: "server_receipt", at: "2026-12-03T07:00:00Z", skewSeconds: MAX_SKEW_SECONDS }],
      }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).verdict).toBe("INCONCLUSIVE");
  });
});

describe("evidence assumptions via the API", () => {
  it("400 when an email header has no relationToSubmission", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deadline: "2026-12-03T08:00:00Z",
        observations: [{ id: "email", kind: "email_header", at: "2026-12-03T07:58:00Z", skewSeconds: 120 }],
      }),
    });
    expect(res.status).toBe(400);
  });

  it("copies note into the report", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deadline: "2026-12-03T08:00:00Z",
        observations: [{
          id: "email",
          kind: "email_header",
          at: "2026-12-03T07:58:00Z",
          skewSeconds: 120,
          relationToSubmission: "submission_at_or_before",
          note: "Date header",
        }],
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.observations[0].note).toBe("Date header");
    expect(body.assumptions.length).toBeGreaterThan(0);
  });
});
