import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ZodError } from "zod";
import { MAX_BODY_BYTES } from "../core/types.js";
import { DEMO_CASE } from "../core/demo-fixture.js";
import { decide } from "../core/verdict.js";

function isJsonContentType(value: string | undefined): boolean {
  if (!value) return false;
  const media = value.split(";", 1)[0]?.trim().toLowerCase();
  return media === "application/json";
}

/** Public error JSON. Never includes a stack or internal exception message. */
export function publicErrorBody(err: unknown): { error: string; issues?: ZodError["issues"] } {
  if (err instanceof ZodError) return { error: "Invalid case", issues: err.issues };
  return { error: "Internal error" };
}

export function createApp() {
  const app = new Hono();

  app.onError((err, c) => c.json(publicErrorBody(err), err instanceof ZodError ? 400 : 500));

  app.get("/health", (c) => c.json({ ok: true, service: "deadline-witness" }));

  app.get("/api/demo/verdict", (c) => c.json(decide(DEMO_CASE)));

  app.post(
    "/api/verdict",
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json({ error: "Request body is too large" }, 413),
    }),
    async (c) => {
      if (!isJsonContentType(c.req.header("content-type"))) {
        return c.json({ error: "Content-Type must be application/json" }, 415);
      }
      let body: unknown;
      try {
        body = JSON.parse(new TextDecoder().decode(await c.req.raw.arrayBuffer()));
      } catch {
        return c.json({ error: "Body must be JSON" }, 400);
      }
      try {
        return c.json(decide(body));
      } catch (e) {
        if (e instanceof ZodError) return c.json(publicErrorBody(e), 400);
        return c.json(publicErrorBody(e), 500);
      }
    },
  );

  return app;
}

export const app = createApp();
