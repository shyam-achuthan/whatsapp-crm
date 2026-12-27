import { z } from "zod";
import { answer, readJson } from "@/lib/app-api";
import { cameFrom, knownHere, note, sealHalf, startApp } from "@/lib/auth";
import { sql } from "@/lib/db";
import { authenticate } from "@/lib/reset";

const Body = z.object({ email: z.string().max(200), password: z.string().max(200), device: z.string().max(60).default("Phone app"), /** From an earlier sign-in on this phone, so strangers guessing can't lock it out. */ known: z.string().max(400).default("") });
/** Email and password. Answers with a token, or with "step" when this person also uses sign-in codes. */
export const POST = (req: Request) => answer(async () => {
  const b = Body.parse(await readJson(req)), email = b.email.trim().toLowerCase();
  const id = await authenticate(email, b.password, await cameFrom(), await knownHere(email, b.known));
  await sql`update memberships set pin_fails = 0 where user_id = ${id}`;
  const [u] = await sql`select totp_at from users where id = ${id}`;
  if (u.totp_at) return { step: await sealHalf(id, null, "app") };
  const s = await startApp(id, null, b.device);
  await note(id, "signed_in", "Phone app");
  return s;
});
