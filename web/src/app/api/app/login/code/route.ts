import { z } from "zod";
import { answer, fail, readJson } from "@/lib/app-api";
import { halfway, note, startApp } from "@/lib/auth";
import { checkCode } from "@/lib/codes";

const Body = z.object({ step: z.string().min(1).max(4000), code: z.string().max(40), device: z.string().max(60).default("Phone app") });
/** The second half of signing in, for people who use sign-in codes. */
export const POST = (req: Request) => answer(async () => {
  const b = Body.parse(await readJson(req)), h = await halfway(b.step);
  if (!h) return fail("That took too long. Enter your password again.", 401);
  const left = await checkCode(h.id, b.code), s = await startApp(h.id, h.ws, b.device);
  await note(h.id, "signed_in", left === null ? "Phone app" : `Phone app, with a spare code, ${left} left`);
  return s;
});
