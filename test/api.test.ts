import { describe, expect, it } from "vitest";
import { app } from "../src/api/app.js";

describe("GET /health", () => {
  it("reports the service is up", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.service).toBe("deadline-witness");
  });
});
