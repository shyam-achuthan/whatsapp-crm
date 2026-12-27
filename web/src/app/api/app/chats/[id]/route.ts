import { appRoute, fail } from "@/lib/app-api";
import { loadChat } from "@/lib/inbox";
import { windowOpen } from "@/lib/util";

/** One chat. ?keep= sets how many of the newest messages come along. Asking for more again is how older ones are read. */
export const GET = appRoute(async (ctx, req, { id }) => {
  const keep = Math.min(1000, Math.max(20, Math.floor(Number(new URL(req.url).searchParams.get("keep"))) || 50));
  const o = await loadChat(ctx, id, null, keep);
  if (!o) return fail("This chat isn't available to you.", 404);
  const { conv: v, contact: c } = o;
  // Named one by one, so a new column never reaches phones by accident.
  return {
    chat: { id: v.id, status: v.status, assignee_id: v.assignee_id, owner_id: v.owner_id, team_id: v.team_id, number_id: v.number_id, ai_on: v.ai_on, needs_human: v.needs_human, handoff_reason: v.handoff_reason, unread: v.unread, waiting_since: v.waiting_since, target_at: v.target_at, escalated_at: v.escalated_at, promised: v.promised, last_inbound_at: v.last_inbound_at, can_type: windowOpen(v.last_inbound_at), reason: o.reason },
    contact: { id: c.id, name: c.name, username: c.username, phone: c.reach ?? c.wa_id, email: c.email, company: c.company, notes: c.notes, tags: c.tags, opt_in: c.opt_in, source: c.lead_source },
    messages: o.messages.map((m) => ({ id: m.id, seq: m.seq, direction: m.direction, sender: m.sender, author: m.author, behalf: m.behalf, kind: m.kind, body: m.body, buttons: m.payload?.buttons ?? [], file: !!m.media_file, mime: m.media_mime, file_name: m.media_name, transcript: m.transcript, status: m.status, error: m.error, at: m.created_at })),
    more: o.more, events: o.events, others: o.others, kin: o.kin, deals: o.deals, bookings: o.bookings, later: o.later,
  };
});
