import { createHash, createPrivateKey, sign } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { decrypt } from "./crypto";
import { modelOf, PROVIDERS, type Provider } from "./models";
import { UserError } from "./outbound";
import type { Workspace } from "./types";

/** Who answers for a brand, and with which key. */
export interface Brain { provider: Provider; model: string; key: string }
export const AI_MODEL = () => process.env.AI_MODEL || "claude-opus-5-6";
type Chosen = Pick<Workspace, "ai_key_enc" | "ai_provider" | "ai_model">;
export const modelFor = (ws: Chosen) => ws.ai_model || AI_MODEL();
/** The shared key is a Claude key. A brand that chose someone else never falls back to it: their customers' words go only where they said. */
export const engineOf = (ws: Chosen): "own" | "shared" | "none" => (ws.ai_key_enc ? "own" : (ws.ai_provider ?? "claude") === "claude" && process.env.ANTHROPIC_API_KEY ? "shared" : "none");
export function brainOf(ws: Chosen): Brain | null {
  const from = engineOf(ws), provider = ws.ai_provider ?? "claude";
  return from === "none" ? null : { provider, model: modelFor(ws), key: from === "own" ? decrypt(ws.ai_key_enc!) : process.env.ANTHROPIC_API_KEY! };
}
export const brainName = (b: Pick<Brain, "provider" | "model">) => modelOf(b.provider, b.model)?.name ?? b.model;

type Kind = "key" | "limit" | "funds" | "model" | "request" | "down";
/** The same few problems, whichever provider it was. */
export class AiError extends Error {
  constructor(public kind: Kind, public provider: Provider, detail: string, public status?: number) { super(detail.slice(0, 300)); }
  /** Reads on from "because". */
  get why() {
    const p = PROVIDERS[this.provider].name;
    return { key: `the ${p} key was rejected`, limit: `the ${p} rate limit was reached`, funds: `the ${p} account has no credit left`, model: `this ${p} key can't use the chosen model`, request: `${p} could not read the request`, down: `${p} did not answer` }[this.kind];
  }
}
export const whyFailed = (e: unknown) => (e instanceof AiError ? e.why : "of an unexpected error");
function kindOf(status: number | undefined, text: string): Kind {
  if (/API_KEY_INVALID|api key not valid|invalid_grant/i.test(text) || status === 401) return "key";
  if (status === 402 || /insufficient_quota|credit balance is too low|(credit_balance_exhausted|spend_limit_exceeded)/i.test(text)) return "funds";
  if (status === 429) return "limit";
  if (status === 404 || /model_not_found/.test(text)) return "model";
  if (status === 403) return "key";
  return status && status < 500 && status !== 408 ? "request" : "down";
}

export interface Turn { role: "user" | "assistant"; content: string }
export interface Lookup { name: string; description: string; schema: Record<string, unknown>; run: (args: Record<string, unknown>) => Promise<{ ok: boolean; text: string }> }
export interface Ask<T> { quick?: boolean; system: string; now?: string; messages: Turn[]; schema: z.ZodType<T>; tools: Lookup[] }
interface Call { id: string; name: string; args: Record<string, unknown> | null }
interface Step { calls: Call[]; text: string; ok: boolean; stop: string; input: number; output: number }
/** One conversation with one provider. It keeps its own history, because each needs its replies handed back exactly as they came. */
interface Talk { step(tools: Lookup[], mayCall: boolean): Promise<Step>; answer(results: { call: Call; ok: boolean; text: string }[]): void }

const MOST = 8000;
const jsonSchema = (s: z.ZodType) => { const { $schema: _, ...rest } = z.toJSONSchema(s) as Record<string, unknown>; return rest; };
/** Gemini takes a smaller schema language, without additionalProperties. */
const slim = (v: unknown): unknown => (Array.isArray(v) ? v.map(slim) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== "additionalProperties").map(([k, x]) => [k, slim(x)])) : v);
const readArgs = (s: unknown): Call["args"] => { try { const v = typeof s === "string" ? JSON.parse(s || "{}") : (s ?? {}); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; } };
const base = (env: string, usual: string) => (process.env[env] || usual).replace(/\/$/, "");

/* eslint-disable @typescript-eslint/no-explicit-any */
async function post(b: Brain, url: string, headers: Record<string, string>, body: unknown, quick?: boolean): Promise<any> {
  for (let n = 0; ; n++) {
    let status: number | undefined, text = "";
    try {
      const r = await fetch(url, { method: "POST", redirect: "error", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body), signal: AbortSignal.timeout(quick ? 8_000 : 60_000) });
      status = r.status; text = await r.text();
      if (r.ok) {
        const j = JSON.parse(text), err = j.error ?? j.choices?.[0]?.error;
        // OpenRouter can report a failure inside a normal answer.
        if (!err) return j;
        status = Number(err.code) || 502; text = JSON.stringify(err);
      }
    } catch (e) { status = undefined; text = (e as Error).name === "TimeoutError" ? "Took too long" : "No usable answer"; }
    const kind = kindOf(status, text);
    if (!quick && !n && (kind === "limit" || (kind === "down" && text !== "Took too long"))) { await new Promise((r) => setTimeout(r, 800)); continue; }
    let said = text; try { const j = JSON.parse(text); said = j.error?.message ?? j.message ?? j.error_description ?? text; } catch { /* Not JSON. */ }
    throw new AiError(kind, b.provider, String(said).replaceAll(b.key, "(key)"), status);
  }
}

function claude(b: Brain, o: Ask<unknown>): Talk {
  const client = new Anthropic({ apiKey: b.key, timeout: o.quick ? 8_000 : 60_000, maxRetries: o.quick ? 0 : 1 });
  const messages: Anthropic.Beta.BetaMessageParam[] = [...o.messages];
  return {
    async step(tools, mayCall) {
      let res;
      try {
        res = await client.beta.messages.create({
          model: b.model, max_tokens: MOST, messages, output_config: { effort: "low", format: betaZodOutputFormat(o.schema) },
          system: [{ type: "text", text: o.system, cache_control: { type: "ephemeral" } }, ...(o.now ? [{ type: "text" as const, text: o.now }] : [])],
          ...(tools.length && { tools: tools.map((t): Anthropic.Beta.BetaTool => ({ name: t.name, description: t.description, input_schema: t.schema as Anthropic.Beta.BetaTool.InputSchema })), tool_choice: { type: mayCall ? "auto" as const : "none" as const } }),
          // Haiku has no other model to pass a declined request to.
          ...(!b.model.includes("haiku") && { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const }),
        });
      } catch (e) { if (e instanceof Anthropic.APIError) throw new AiError(kindOf(e.status, e.message), b.provider, e.message, e.status); throw e; }
      const u = res.usage, uses = res.content.filter((c) => c.type === "tool_use");
      messages.push({ role: "assistant", content: res.content });
      return { calls: res.stop_reason === "tool_use" ? uses.map((c) => ({ id: c.id, name: c.name, args: readArgs(c.input) })) : [], text: res.content.filter((c) => c.type === "text").at(-1)?.text ?? "", ok: res.stop_reason === "end_turn", stop: res.stop_reason ?? "unknown", input: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens };
    },
    answer(results) { messages.push({ role: "user", content: results.map((r) => ({ type: "tool_result" as const, tool_use_id: r.call.id, is_error: !r.ok, content: r.text })) }); },
  };
}

function openai(b: Brain, o: Ask<unknown>): Talk {
  const input: any[] = [...(o.now ? [{ role: "developer", content: o.now }] : []), ...o.messages];
  return {
    async step(tools, mayCall) {
      const r = await post(b, `${base("OPENAI_BASE_URL", "https://api.openai.com/v1")}/responses`, { Authorization: `Bearer ${b.key}` }, {
        // store: false keeps customers' chats out of OpenAI's saved responses.
        model: b.model, store: false, instructions: o.system, input, reasoning: { effort: "low" }, max_output_tokens: MOST,
        text: { format: { type: "json_schema", name: "answer", strict: true, schema: jsonSchema(o.schema) } },
        ...(tools.length && { tools: tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.schema, strict: false })), tool_choice: mayCall ? "auto" : "none" }),
      }, o.quick);
      const out: any[] = r.output ?? [], parts = out.filter((x) => x.type === "message").flatMap((x) => x.content ?? []), refused = parts.some((p) => p.type === "refusal");
      input.push(...out);
      return { calls: r.status === "completed" ? out.filter((x) => x.type === "function_call").map((c) => ({ id: c.call_id, name: c.name, args: readArgs(c.arguments) })) : [], text: parts.filter((p) => p.type === "output_text").at(-1)?.text ?? "", ok: r.status === "completed" && !refused, stop: refused ? "refusal" : (r.incomplete_details?.reason ?? r.status ?? "unknown"), input: r.usage?.input_tokens ?? 0, output: r.usage?.output_tokens ?? 0 };
    },
    answer(results) { input.push(...results.map((r) => ({ type: "function_call_output", call_id: r.call.id, output: r.text }))); },
  };
}

function openrouter(b: Brain, o: Ask<unknown>): Talk {
  const messages: any[] = [{ role: "system", content: o.now ? `${o.system}\n\n${o.now}` : o.system }, ...o.messages];
  return {
    async step(tools, mayCall) {
      const r = await post(b, `${base("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1")}/chat/completions`, { Authorization: `Bearer ${b.key}` }, {
        model: b.model, messages, max_tokens: MOST, reasoning: { effort: "low" },
        response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema: jsonSchema(o.schema) } },
        ...(tools.length && { tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } })), tool_choice: mayCall ? "auto" : "none" }),
        // Only hosts that support everything asked for, and that don't collect what customers write.
        provider: { require_parameters: true, data_collection: "deny" },
      }, o.quick);
      const c = r.choices?.[0], m = c?.message ?? {}, calls: any[] = m.tool_calls ?? [];
      messages.push({ ...m, role: "assistant" });
      return { calls: c?.finish_reason === "tool_calls" ? calls.map((x) => ({ id: x.id, name: x.function?.name, args: readArgs(x.function?.arguments) })) : [], text: typeof m.content === "string" ? m.content : "", ok: c?.finish_reason === "stop" && !m.refusal, stop: m.refusal ? "refusal" : (c?.finish_reason ?? "unknown"), input: r.usage?.prompt_tokens ?? 0, output: r.usage?.completion_tokens ?? 0 };
    },
    answer(results) { messages.push(...results.map((r) => ({ role: "tool", tool_call_id: r.call.id, content: r.text }))); },
  };
}

interface Account { client_email: string; private_key: string; project_id: string }
const passes = new Map<string, { token: string; until: number }>();
/** Google Cloud swaps a signed note from the service account for a pass that lasts an hour. */
async function googlePass(b: Brain, a: Account, quick?: boolean) {
  const id = createHash("sha256").update(b.key).digest("hex"), have = passes.get(id);
  if (have && have.until > Date.now()) return have.token;
  // Always this address, never the one inside the pasted file.
  const aud = "https://oauth2.googleapis.com/token", iat = Math.floor(Date.now() / 1000), part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const note = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: a.client_email, scope: "https://www.googleapis.com/auth/cloud-platform", aud, iat, exp: iat + 3600 })}`;
  const r = await post(b, process.env.GOOGLE_TOKEN_URL || aud, { "Content-Type": "application/x-www-form-urlencoded" }, new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${note}.${sign("RSA-SHA256", Buffer.from(note), a.private_key).toString("base64url")}` }).toString(), quick);
  if (!r.access_token) throw new AiError("key", b.provider, "Google gave no pass for this service account.");
  if (passes.size > 500) passes.clear();
  passes.set(id, { token: r.access_token, until: Date.now() + (Math.min(Number(r.expires_in) || 3600, 3600) - 300) * 1000 });
  return r.access_token as string;
}
async function geminiAt(b: Brain, quick?: boolean): Promise<[string, Record<string, string>]> {
  const call = `/publishers/google/models/${b.model}:generateContent`;
  if (b.provider === "google") return [`${base("GEMINI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta")}/models/${b.model}:generateContent`, { "x-goog-api-key": b.key }];
  const at = base("VERTEX_BASE_URL", "https://aiplatform.googleapis.com/v1");
  if (!b.key.startsWith("{")) return [at + call, { "x-goog-api-key": b.key }];
  const a = JSON.parse(b.key) as Account;
  return [`${at}/projects/${a.project_id}/locations/global${call}`, { Authorization: `Bearer ${await googlePass(b, a, quick)}` }];
}
function gemini(b: Brain, o: Ask<unknown>): Talk {
  const contents: any[] = o.messages.map((m) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.content }] }));
  return {
    async step(tools, mayCall) {
      const [url, headers] = await geminiAt(b, o.quick);
      const r = await post(b, url, headers, {
        systemInstruction: { parts: [{ text: o.system }, ...(o.now ? [{ text: o.now }] : [])] }, contents,
        generationConfig: { maxOutputTokens: MOST, responseMimeType: "application/json", responseSchema: slim(jsonSchema(o.schema)), thinkingConfig: { thinkingLevel: "LOW" } },
        ...(tools.length && { tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.schema })) }], toolConfig: { functionCallingConfig: { mode: mayCall ? "AUTO" : "NONE" } } }),
      }, o.quick);
      const c = r.candidates?.[0], parts: any[] = c?.content?.parts ?? [], u = r.usageMetadata ?? {}, stop = c?.finishReason ?? r.promptFeedback?.blockReason ?? "unknown";
      if (c?.content) contents.push(c.content);
      return { calls: stop === "STOP" ? parts.filter((p) => p.functionCall).map((p) => ({ id: p.functionCall.id ?? "", name: p.functionCall.name, args: readArgs(p.functionCall.args) })) : [], text: parts.filter((p) => p.text && !p.thought).map((p) => p.text).join(""), ok: stop === "STOP", stop, input: u.promptTokenCount ?? 0, output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) };
    },
    answer(results) { contents.push({ role: "user", parts: results.map((r) => ({ functionResponse: { ...(r.call.id && { id: r.call.id }), name: r.call.name, response: r.ok ? { result: r.text } : { error: r.text } } })) }); },
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
const TALK: Record<Provider, (b: Brain, o: Ask<unknown>) => Talk> = { claude, openai, openrouter, google: gemini, vertex: gemini };

/** Lets the model look things up, within limits, and returns its final structured answer. */
export async function think<T>(b: Brain, o: Ask<T>) {
  const talk = TALK[b.provider](b, o), byName = new Map(o.tools.map((t) => [t.name, t])), until = Date.now() + 60_000, used = new Set<string>();
  let input = 0, output = 0, tools = o.tools;
  try { for (let round = 0; ; round++) {
    const mayCall = round < 5 && Date.now() < until;
    let s: Step;
    try { s = await talk.step(tools, mayCall); } catch (e) {
      // One badly described tool must not silence the AI, so answer without tools.
      if (!(e instanceof AiError && e.kind === "request") || !tools.length || round) throw e;
      console.error("[ai] retrying without tools:", e.message);
      tools = []; s = await talk.step(tools, false);
    }
    input += s.input; output += s.output;
    if (s.calls.length && mayCall) {
      talk.answer(await Promise.all(s.calls.map(async (call, i) => {
        const t = byName.get(call.name);
        if (t) used.add(t.name);
        const r = !t ? { ok: false, text: "No such tool." } : i >= 5 ? { ok: false, text: "Too many lookups at once." } : !call.args ? { ok: false, text: "The details could not be read. Send them again as one JSON object." } : await t.run(call.args);
        return { call, ...r };
      })));
      continue;
    }
    let value: T | null = null;
    if (s.ok && s.text) try { value = o.schema.parse(JSON.parse(s.text)); } catch { /* Treated as no answer. */ }
    return { value, stop: s.stop, model: b.model, input, output, used: [...used], tooled: tools === o.tools };
  } } catch (e) { throw Object.assign(e as Error, { spent: { input, output } }); }
}

/** Accepts what people paste, and catches a key from the wrong place before it is sent to anyone. */
export function readKey(p: Provider, raw: string): string {
  const key = raw.trim(), c = PROVIDERS[p];
  if (!key) throw new UserError(`Paste your ${c.keyName}.`);
  if (key.startsWith("{") && p === "vertex") {
    try {
      const a = JSON.parse(key) as Account;
      createPrivateKey(a.private_key);
      if (!/^[^\s@]+@[a-z0-9.-]+\.gserviceaccount\.com$/.test(a.client_email) || !/^[a-z0-9][a-z0-9.:-]{3,80}$/.test(a.project_id)) throw 0;
      return JSON.stringify({ client_email: a.client_email, private_key: a.private_key, project_id: a.project_id });
    } catch { throw new UserError("That isn't a complete service account key. Paste everything in the JSON file you downloaded from Google Cloud."); }
  }
  const from: Provider | null = key.startsWith("sk-ant-") ? "claude" : key.startsWith("sk-or-") ? "openrouter" : key.startsWith("sk-") ? "openai" : null;
  if (from && from !== p) throw new UserError(`That looks like a key for ${PROVIDERS[from].name}, not ${c.name}.`);
  if (!/^[\x21-\x7e]{20,400}$/.test(key) || (!from && ["claude", "openai", "openrouter"].includes(p))) throw new UserError(`That doesn't look like a ${c.keyName}. ${p === "google" || p === "vertex" ? "Copy it again in full." : `They start with ${c.keyHint.replace("…", "")}.`}`);
  return key;
}
/** Asks for one made-up look-up and a fixed-format answer: the two things customer replies depend on. */
export async function tryBrain(b: Brain) {
  const code = String(1000 + Math.floor(Math.random() * 9000));
  const r = await think(b, { system: "This is a connection test. Call the tool to get the code, then answer with that code.", messages: [{ role: "user", content: "What is the code?" }], schema: z.object({ code: z.string() }),
    tools: [{ name: "get_code", description: "Returns the current code.", schema: { type: "object", properties: {}, required: [] }, run: async () => ({ ok: true, text: JSON.stringify({ code }) }) }] });
  return { ok: !!r.value?.code.includes(code) && r.tooled, input: r.input, output: r.output };
}
