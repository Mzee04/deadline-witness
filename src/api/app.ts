import { Hono } from "hono";
import { ZodError } from "zod";
import { decide } from "../core/verdict.js";

export const app = new Hono();

app.get("/health", (c) => c.json({ ok: true }));

app.post("/api/verdict", async (c) => {
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "Body must be JSON" }, 400); }
  try { return c.json(decide(body)); }
  catch (e) {
    if (e instanceof ZodError) return c.json({ error: "Invalid case", issues: e.issues }, 400);
    throw e;
  }
});
