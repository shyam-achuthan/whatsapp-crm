/** Tells the people who run this install through an address that doesn't need the database, such as a Slack or Google Chat webhook. Returns false when there is none or it failed. */
export async function alarm(text: string, url = process.env.ALERT_URL): Promise<boolean> {
  if (!url) return false;
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: `WhatsApp CRM${process.env.APP_URL ? ` (${process.env.APP_URL})` : ""}: ${text}` }), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) console.error("[alarm] ALERT_URL answered", r.status);
    return r.ok;
  } catch (e) { console.error("[alarm]", (e as Error).message); return false; }
}
