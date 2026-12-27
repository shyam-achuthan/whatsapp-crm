import { z } from "zod";
import { readBody } from "./body";
import { sql } from "./db";
import { sha256 } from "./crypto";
import { UserError } from "./outbound";
import type { Workspace } from "./types";

/** Wraps a /api/v1 handler with key auth, validation and consistent errors. */
export function apiRoute<S extends z.ZodType>(schema: S, fn: (ws: Workspace, body: z.infer<S>) => Promise<object>) {
  return async (req: Request) => {
    const key = req.headers.get("authorization")?.replace(/^Bearer /i, "") ?? "";
    const [k] = await sql`update api_keys set last_used_at = now() where key_hash = ${sha256(key)} returning workspace_id`;
    if (!k) return Response.json({ error: "Invalid API key" }, { status: 401 });
    const [ws] = await sql<Workspace[]>`select * from workspaces where id = ${k.workspace_id} and active`;
    if (!ws) return Response.json({ error: "Workspace is suspended" }, { status: 403 });
    let body: unknown;
    const raw = req.method === "GET" ? null : await readBody(req, 1024 * 1024);
    if (req.method !== "GET" && !raw) return Response.json({ error: "Body can be up to 1 MB" }, { status: 413 });
    try { body = raw ? JSON.parse(raw.toString("utf8")) : Object.fromEntries(new URL(req.url).searchParams); } catch { return Response.json({ error: "Body must be JSON" }, { status: 400 }); }
    const p = schema.safeParse(body);
    if (!p.success) return Response.json({ error: "Invalid request", details: z.flattenError(p.error) }, { status: 400 });
    // Sending the same key again returns the first answer, so a lost connection never means a second message.
    const given = req.method === "POST" ? req.headers.get("idempotency-key") : null;
    if (given && given.length > 200) return Response.json({ error: "Idempotency-Key can have up to 200 characters" }, { status: 400 });
    const once = given && `api:${ws.id}:${new URL(req.url).pathname}:${given}`, print = sha256(JSON.stringify(p.data));
    if (once && !(await sql`insert into once (key) values (${once}) on conflict do nothing returning 1`).length) {
      const [was] = await sql`select response from once where key = ${once}`;
      if (!was?.response) return Response.json({ error: "The first request with this key hasn't finished" }, { status: 409 });
      return was.response.print === print ? Response.json(was.response.body) : Response.json({ error: "This key was already used for a different request" }, { status: 422 });
    }
    try {
      const body = await fn(ws, p.data);
      if (once) await sql`update once set response = ${sql.json({ print, body: JSON.parse(JSON.stringify(body)) })} where key = ${once}`;
      return Response.json(body);
    } catch (e) {
      if (once) await sql`delete from once where key = ${once} and response is null`;
      if (e instanceof UserError) return Response.json({ error: e.message }, { status: 422 });
      console.error(e);
      return Response.json({ error: "Something went wrong" }, { status: 500 });
    }
  };
}
