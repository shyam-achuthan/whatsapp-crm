/** Reads a request from outside, and stops as soon as it is too large. Without this anyone could fill the memory before their signature is even checked. */
export async function readBody(req: Request, max = 4 * 1024 * 1024): Promise<Buffer | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return null;
  if (!req.body) return Buffer.alloc(0);
  const parts: Uint8Array[] = [], from = req.body.getReader();
  for (let size = 0; ;) {
    const { value, done } = await from.read();
    if (done) return Buffer.concat(parts);
    if ((size += value.length) > max) { void from.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
}
export const tooLarge = () => new Response("Too large", { status: 413 });
