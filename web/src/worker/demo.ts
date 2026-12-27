import { hashPassword, token } from "../lib/crypto";
import { sql } from "../lib/db";
import { DEMO_ANSWERS } from "../lib/golive";
import { applyKit } from "../lib/verticals";

/** A working store built from the examples in the source reel. */
export async function seedDemo(userId: string, password: string) {
  // Without DEMO_PASSWORD the demo people exist but can't sign in.
  const hash = await hashPassword(password.length >= 10 ? password : token(24));
  await sql.begin(async (tx) => {
    const [ws] = await tx`insert into workspaces (name, slug, brand_name, brand_color, currency) values ('Demo store', 'demo', 'Your Brand', '#d9480f', 'USD') returning id`;
    await applyKit(tx, ws.id, "store");
    await tx`insert into memberships values (${ws.id}, ${userId}, 'owner')`;
    await tx`update faqs set answer = ${DEMO_ANSWERS.deliver} where workspace_id = ${ws.id} and question like 'Do you deliver%'`;
    await tx`update faqs set answer = ${DEMO_ANSWERS.returns} where workspace_id = ${ws.id} and question like 'What is your return%'`;
    await tx`update faqs set answer = ${DEMO_ANSWERS.pay} where workspace_id = ${ws.id} and question like 'Which payment%'`;
    await tx`insert into templates (workspace_id, name, language, category, status, body, variable_count) values
      (${ws.id}, 'weekend_sale', 'en', 'MARKETING', 'APPROVED', 'Hi {{1}}, our weekend sale is live: {{2}}. Reply STOP to opt out.', 2),
      (${ws.id}, 'order_update', 'en', 'UTILITY', 'APPROVED', 'Hi {{1}}, your order has been updated. Reply here if you need help.', 1)`;
    const people: [string, string, number, number, string[], string][] = [
      ["Yuki", "15550100001", 0, 640, ["retail"], "Is the blue one in stock?"], ["Luca", "15550100002", 0, 980, ["wholesale"], "Can you share the bulk price list?"],
      ["Aisha", "15550100003", 1, 420, ["retail"], "I like the second option"], ["Mina", "15550100004", 2, 2100, ["wholesale", "vip"], "Payment done, thank you!"],
      ["Diego", "15550100005", 2, 1200, ["retail", "vip"], "Perfect, order it"], ["Riya Sharma", "919800000001", 0, 0, ["retail"], "Address change karna hai"],
    ];
    const [main] = await tx`select n.id, n.team_id from numbers n where workspace_id = ${ws.id}`;
    const who: Record<string, string> = {};
    for (const name of ["Priya Nair", "Rahul Verma", "Neha Shah"]) {
      const email = `${name.split(" ")[0].toLowerCase()}@example.com`;
      const [u] = await tx`insert into users (email, name, password_hash) values (${email}, ${name}, ${hash}) on conflict (email) do update set email = excluded.email returning id`;
      await tx`insert into memberships (workspace_id, user_id, role) values (${ws.id}, ${u.id}, 'agent')`;
      who[name.split(" ")[0]] = u.id;
    }
    await tx`update teams set name = 'Support' where id = ${main.team_id}`;
    const [sales] = await tx`insert into teams (workspace_id, name, first_reply_mins, next_reply_mins, cover_mins, clock, sign_replies, overflow_team_id, holding_message)
      values (${ws.id}, 'Sales', 2, 2, 2, 'always', true, ${main.team_id}, 'Sorry for the wait. We have your message and someone will reply soon.') returning id`;
    await tx`insert into team_members (team_id, workspace_id, user_id) values (${sales.id}, ${ws.id}, ${who.Priya}), (${sales.id}, ${ws.id}, ${who.Rahul}), (${main.team_id}, ${ws.id}, ${who.Neha})`;
    await tx`update numbers set label = 'Support line' where id = ${main.id}`;
    await tx`insert into numbers (workspace_id, label, display_phone, team_id, owner_id) values (${ws.id}, 'Priya, Sales', '+1 555 010 0101', ${sales.id}, ${who.Priya}), (${ws.id}, 'Rahul, Sales', '+1 555 010 0102', ${sales.id}, ${who.Rahul})`;
    const stages = await tx`select id from stages where workspace_id = ${ws.id} order by position`;
    let i = 0;
    for (const [name, phone, stage, value, tags, text] of people) {
      const ago = ++i * 37;
      const [c] = await tx`insert into contacts (workspace_id, name, wa_id, tags, opt_in, opt_in_at, opt_in_source, source) values (${ws.id}, ${name}, ${phone}, ${tags}, 'opted_in', now(), 'Demo data', 'demo') returning id`;
      const [v] = await tx`insert into conversations (workspace_id, contact_id, number_id, team_id, unread, preview, last_message_at, last_inbound_at)
        values (${ws.id}, ${c.id}, ${main.id}, ${main.team_id}, 1, ${text}, now() - ${ago} * interval '1 minute', now() - ${ago} * interval '1 minute') returning id`;
      await tx`insert into messages (workspace_id, conversation_id, direction, sender, body, status, created_at) values (${ws.id}, ${v.id}, 'in', 'customer', ${text}, 'received', now() - ${ago} * interval '1 minute')`;
      await tx`insert into deals (workspace_id, contact_id, stage_id, title, value) values (${ws.id}, ${c.id}, ${stages[stage].id}, ${name}, ${value})`;
    }
  });
}
