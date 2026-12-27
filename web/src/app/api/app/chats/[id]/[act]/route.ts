import { makeBooking } from "@/app/actions/bookings";
import { remindMe } from "@/app/actions/deals";
import { catchUp, passOn, switchNumber } from "@/app/actions/desk";
import { dropLater, markRead, needsNoReply, needsReplyAfterAll, recordCall, sendTemplate, setAi, setReason, setStatus } from "@/app/actions/inbox";
import type { Result } from "@/lib/action";
import { appRoute, fail, readJson, said, toForm } from "@/lib/app-api";

type Body = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : ""), seq = (b: Body) => s(b.last_read) || undefined;
/** The website's own buttons. Each one checks for itself who is asking and whether they may open this chat. */
const DO: Record<string, (id: string, b: Body) => Promise<Result>> = {
  read: (id) => markRead(id),
  close: (id, b) => setStatus(id, "closed", seq(b)),
  reopen: (id) => setStatus(id, "open"),
  "no-reply": (id, b) => needsNoReply(id, seq(b)),
  "needs-reply": (id) => needsReplyAfterAll(id),
  handover: (id, b) => passOn(null, toForm({ to: s(b.to), note: s(b.note), mode: s(b.mode), conversation: id })),
  template: (id, b) => sendTemplate(null, toForm({ template: s(b.template), var: Array.isArray(b.vars) ? b.vars : [], seen: s(b.seen), heard: s(b.heard), _once: s(b.key), conversation: id })),
  ai: (id, b) => setAi(id, b.on === true),
  call: (id, b) => recordCall(id, s(b.result)),
  reason: (id, b) => setReason(id, s(b.reason)),
  "other-number": (id) => switchNumber(id),
  "catch-up": (id) => catchUp(id),
  /** Answers with data.has when another day was already chosen. The app asks, and sends it again with replace. */
  remind: (id, b) => remindMe(id, s(b.on), s(b.note), b.replace === true),
  visit: (id, b) => makeBooking(null, toForm({ kind: "visit", title: s(b.title), detail: s(b.detail), at: s(b.at), user: s(b.user), ...(b.tell === true && { tell: "on" }), _once: s(b.key), conversation: id })),
  "drop-later": (_, b) => dropLater(s(b.later)),
};
export const POST = appRoute(async (_, req, { id, act }) => {
  const run = Object.hasOwn(DO, act) ? DO[act] : null;
  return run ? said(await run(id, await readJson(req))) : fail("This server doesn't know that yet. Ask your admin to upgrade it.", 404);
});
