import { describe, expect, it } from "vitest";
import { app } from "../src/api/app.js";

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
});

describe("GET /health", () => {
  it("reports the service is up", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });
});
