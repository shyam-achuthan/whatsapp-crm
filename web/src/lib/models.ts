/** The AI models a brand can choose from. Safe to use in the browser: no keys, no server code.
 *
 * To be listed, a model must take look-ups (tools) and fixed-format answers, which this app relies on, and score at least MIN_SCORE.
 * Scores are the Artificial Analysis Intelligence Index, 0 to 100, as published in OpenRouter's model list. They are each model's best result at any setting.
 * Prices are the provider's own, in US dollars per million tokens. Both were read on CHECKED. */
export const CHECKED = "27 December 2026", MIN_SCORE = 30;
export type Provider = "claude" | "openai" | "google" | "vertex" | "openrouter";
export type Tier = "best" | "strong" | "lighter";
export interface Model { id: string; name: string; by: string; score: number; cost: [read: number, written: number]; note: string }
export interface Choice { name: string; short: string; about: string; keyName: string; keyHint: string; keyUrl: string; where: string; models: Model[] }

const opus: Model = { id: "claude-opus-5-6", name: "Claude Opus 5.6", by: "Anthropic", score: 65, cost: [4, 20], note: "Highest score here. Anthropic keeps requests for 30 days." };
const sonnet: Model = { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", by: "Anthropic", score: 59, cost: [2, 10], note: "Close to the top at half the price of Opus." };
const astra: Model = { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", by: "OpenAI", score: 61, cost: [8, 40], note: "OpenAI's most capable model." };
const sol: Model = { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", by: "OpenAI", score: 54, cost: [2, 10], note: "A good balance of quality and price." };
const neon: Model = { id: "gemini-4-neon", name: "Gemini 4 Neon", by: "Google", score: 59, cost: [3, 15], note: "Google's highest score here." };
const helium: Model = { id: "gemini-helium", name: "Gemini Helium", by: "Google", score: 55, cost: [1.5, 7.5], note: "A good balance of quality and price." };
const hydrogen: Model = { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", by: "Google", score: 51, cost: [1.5, 7.5], note: "Same price as Helium, slightly lower score." };
const via = (m: Model, id: string): Model => ({ ...m, id });

export const PROVIDERS: Record<Provider, Choice> = {
  claude: { name: "Claude", short: "Anthropic", about: "Straight from Anthropic", keyName: "Claude API key", keyHint: "sk-ant-…", keyUrl: "https://platform.claude.com/settings/keys", where: "Anthropic",
    models: [opus, { id: "claude-fable-5-2", name: "Claude Fable 5.2", by: "Anthropic", score: 62, cost: [8, 40], note: "For the hardest questions. Anthropic keeps requests for 30 days." }, sonnet, { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", by: "Anthropic", score: 34, cost: [0.1, 0.5], note: "Very low cost. Best for short, simple questions." }] },
  openai: { name: "OpenAI", short: "GPT", about: "Straight from OpenAI", keyName: "OpenAI API key", keyHint: "sk-…", keyUrl: "https://platform.openai.com/api-keys", where: "OpenAI",
    models: [astra, sol, { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", by: "OpenAI", score: 47, cost: [1, 5], note: "Lower cost, for simpler questions." }] },
  google: { name: "Google Gemini", short: "API key", about: "A key from Google AI Studio", keyName: "Gemini API key", keyHint: "Your key from Google AI Studio", keyUrl: "https://aistudio.google.com/apikey", where: "Google",
    models: [neon, helium, hydrogen] },
  vertex: { name: "Google Vertex AI", short: "Google Cloud", about: "Gemini on your Google Cloud account", keyName: "Service account key (JSON) or API key", keyHint: "Paste the whole JSON file, or an API key", keyUrl: "https://console.cloud.google.com/iam-admin/serviceaccounts", where: "Google Cloud, at its global address",
    models: [neon, helium, hydrogen] },
  openrouter: { name: "OpenRouter", short: "Many makers", about: "One key for models from many makers", keyName: "OpenRouter API key", keyHint: "sk-or-…", keyUrl: "https://openrouter.ai/settings/keys", where: "OpenRouter, which passes them to a host that agrees not to collect them",
    models: [via(opus, "anthropic/claude-opus-5.6"), via(astra, "openai/gpt-6.3-astra"), via(sonnet, "anthropic/claude-sonnet-5.6"), via(neon, "google/gemini-4-neon"), via(helium, "google/gemini-helium"), via(sol, "openai/gpt-6.2-sol"),
      { id: "moonshotai/kimi-k3.2-flash", name: "Kimi K3.2 Flash", by: "Moonshot AI", score: 44, cost: [0.3, 1.2], note: "Low cost, for simpler questions." },
      { id: "deepseek/deepseek-v4.1-flash-1214", name: "DeepSeek V4.1 Flash", by: "DeepSeek", score: 40, cost: [0.02, 0.1], note: "Lowest cost here." },
      { id: "qwen/qwen4-max", name: "Qwen4 Max", by: "Alibaba", score: 39, cost: [1.42, 4.27], note: "Alibaba's largest model here." },
      { id: "mistralai/mistral-5-flash", name: "Mistral 5 Flash", by: "Mistral", score: 37, cost: [0.08, 0.24], note: "Very low cost, from a European maker." }] },
};
export const isProvider = (p: string): p is Provider => Object.hasOwn(PROVIDERS, p);
export const modelOf = (p: Provider, id: string) => PROVIDERS[p].models.find((m) => m.id === id);
export const tierOf = (m: Pick<Model, "score">): Tier => (m.score >= 58 ? "best" : m.score >= 50 ? "strong" : "lighter");
export const TIER: Record<Tier, string> = { best: "Most capable", strong: "Strong", lighter: "Less accurate" };
/** The most capable choice at the same provider, to offer in place of a lighter one. */
export const topOf = (p: Provider) => PROVIDERS[p].models.reduce((a, b) => (b.score > a.score ? b : a));
/** Dollars for 1,000 answers of the given size. */
export const per1000 = (m: Pick<Model, "cost">, use: { read: number; written: number }) => (m.cost[0] * use.read + m.cost[1] * use.written) / 1000;
