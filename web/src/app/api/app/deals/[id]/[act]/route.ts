import { closeDeal, followedUp, moveDeal } from "@/app/actions/deals";
import type { Result } from "@/lib/action";
import { appRoute, fail, readJson, said, toForm } from "@/lib/app-api";

type Body = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
const DO: Record<string, (id: string, b: Body) => Promise<Result>> = {
  move: (id, b) => moveDeal(id, s(b.stage)),
  /** Won needs a value, lost needs a reason. */
  close: (id, b) => closeDeal(null, toForm({ id, stage: s(b.stage), value: s(b.value), won_by: s(b.won_by), reason: s(b.reason), note: s(b.note) })),
  "followed-up": (id) => followedUp(id),
};
export const POST = appRoute(async (_, req, { id, act }) => {
  const run = Object.hasOwn(DO, act) ? DO[act] : null;
  return run ? said(await run(id, await readJson(req))) : fail("This server doesn't know that yet. Ask your admin to upgrade it.", 404);
});
