import { sendReply } from "@/app/actions/inbox";
import { appRoute, fail, said } from "@/lib/app-api";
import { readBody } from "@/lib/body";

/** Sends a reply, a file or a private note, through the same rules as the website: the 24-hour window, no double sending, and a question first when a colleague has just answered. */
export const POST = appRoute(async (_, req, { id }) => {
  const type = req.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data/i.test(type)) return fail("Send this as a form.", 415);
  const raw = await readBody(req, 17 * 1024 * 1024);
  if (!raw) return fail("Files can be up to 16 MB.", 413);
  let f: FormData;
  try { f = await new Response(new Uint8Array(raw), { headers: { "content-type": type } }).formData(); } catch { return fail("The app sent something unreadable. Try again.", 400); }
  f.set("conversation", id);
  return said(await sendReply(null, f));
});
