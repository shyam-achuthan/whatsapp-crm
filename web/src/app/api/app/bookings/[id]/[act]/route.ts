import { cancelBooking, markBooking, onMyWay } from "@/app/actions/bookings";
import type { Result } from "@/lib/action";
import { appRoute, fail, readJson, said, toForm } from "@/lib/app-api";

const mark = (status: string) => (id: string) => markBooking(id, status);
const DO: Record<string, (id: string, b: Record<string, unknown>) => Promise<Result>> = {
  "on-way": (id) => onMyWay(id),
  confirmed: mark("confirmed"),
  done: mark("done"),
  "no-show": mark("no_show"),
  cancel: (id, b) => cancelBooking(null, toForm({ id, ...(b.tell === true && { tell: "on" }) })),
};
export const POST = appRoute(async (_, req, { id, act }) => {
  const run = Object.hasOwn(DO, act) ? DO[act] : null;
  return run ? said(await run(id, await readJson(req))) : fail("This server doesn't know that yet. Ask your admin to upgrade it.", 404);
});
