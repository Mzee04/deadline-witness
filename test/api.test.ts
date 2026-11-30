import { describe, expect, it } from "vitest";
import { app, createApp, publicErrorBody } from "../src/api/app.js";
import { DEMO_CASE, DEMO_EXPECTED } from "../src/core/demo-fixture.js";
import { MAX_BODY_BYTES, MAX_SKEW_SECONDS } from "../src/core/types.js";
import { decide } from "../src/core/verdict.js";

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
  it("400 on invalid JSON when Content-Type is application/json", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "nope",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Body must be JSON" });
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

describe("request limits and error hygiene", () => {
  it("415 when Content-Type is not application/json", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "{}",
    });
    expect(res.status).toBe(415);
    const body = await res.json();
    expect(body.error).toBe("Content-Type must be application/json");
    expect(JSON.stringify(body)).not.toMatch(/stack|at /i);
  });

  it("415 when Content-Type is missing", async () => {
    const res = await app.request("/api/verdict", { method: "POST", body: "{}" });
    expect(res.status).toBe(415);
  });

  it("accepts application/json with a charset parameter", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        deadline: "2026-12-03T08:00:00Z",
        observations: [{ id: "s", kind: "server_receipt", at: "2026-12-03T07:00:00Z", skewSeconds: 5 }],
      }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).verdict).toBe("ON_TIME");
  });

  it("413 when a streamed body exceeds the limit and Content-Length is absent", async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(MAX_BODY_BYTES + 1)));
        controller.close();
      },
    });
    const req = new Request("http://localhost/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect(req.headers.has("content-length")).toBe(false);
    const res = await app.request(req);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "Request body is too large" });
  });

  it("does not put a stack trace into publicErrorBody", () => {
    const err = new Error("secret-internal-detail");
    const body = publicErrorBody(err);
    const text = JSON.stringify(body);
    expect(body).toEqual({ error: "Internal error" });
    expect(text).not.toContain("secret-internal-detail");
    expect(text).not.toContain("stack");
    expect(text).not.toMatch(/at /);
  });

  it("does not leak a thrown error's stack through the HTTP response", async () => {
    const isolated = createApp();
    isolated.get("/__boom", () => {
      throw new Error("STACKTRACE_LEAK_TEST");
    });
    const res = await isolated.request("/__boom");
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "Internal error" });
    expect(text).not.toContain("STACKTRACE_LEAK_TEST");
    expect(text).not.toContain("stack");
    expect(text).not.toMatch(/at /);
  });
});

describe("IANA zoned clocks via the API", () => {
  it("accepts a deadline given as a local time in America/Los_Angeles", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deadline: { clock: "2026-12-02T23:59:59", timeZone: "America/Los_Angeles" },
        observations: [{ id: "s", kind: "server_receipt", at: "2026-12-03T07:50:00Z", skewSeconds: 0 }],
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deadline).toBe("2026-12-03T07:59:59.000Z");
    expect(body.verdict).toBe("ON_TIME");
  });

  it("400 on a spring-forward gap", async () => {
    const res = await app.request("/api/verdict", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deadline: { clock: "2026-03-08T02:30:00", timeZone: "America/Los_Angeles" },
        observations: [{ id: "s", kind: "server_receipt", at: "2026-03-08T10:00:00Z", skewSeconds: 0 }],
      }),
    });
    expect(res.status).toBe(400);
  });
});

describe("GET /api/demo/verdict", () => {
  it("runs the real engine on the fixed fixture", async () => {
    const res = await app.request("/api/demo/verdict");
    expect(res.status).toBe(200);
    const body = await res.json();
    const report = decide(DEMO_CASE);
    expect(body).toEqual(report);
    expect(body.verdict).toBe(DEMO_EXPECTED.verdict);
    expect(body.deadline).toBe(DEMO_EXPECTED.deadline);
    expect(body.window).toEqual(DEMO_EXPECTED.window);
  });
});
