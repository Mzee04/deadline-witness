import { Hono } from "hono";
import { ZodError } from "zod";
import { MAX_BODY_BYTES } from "../core/types.js";
import { decide } from "../core/verdict.js";

export const app = new Hono();

app.get("/health", (c) => c.json({ ok: true, service: "deadline-witness" }));

app.post("/api/verdict", async (c) => {
  const length = Number(c.req.header("content-length") ?? NaN);
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    return c.json({ error: "Request body is too large" }, 413);
  }
  const raw = await c.req.raw.arrayBuffer();
  if (raw.byteLength > MAX_BODY_BYTES) {
    return c.json({ error: "Request body is too large" }, 413);
  }
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return c.json({ error: "Body must be JSON" }, 400);
  }
  try {
    return c.json(decide(body));
  } catch (e) {
    if (e instanceof ZodError) return c.json({ error: "Invalid case", issues: e.issues }, 400);
    throw e;
  }
});
