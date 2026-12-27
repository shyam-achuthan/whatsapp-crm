/** Runs once when the web server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.DATABASE_URL) return;
  const { watchWorker } = await import("./lib/agency");
  const check = () => void watchWorker().catch((e) => console.error("[watch]", (e as Error).message));
  // The first look waits, because the worker starts at the same time as this.
  setInterval(check, 60_000).unref();
}
