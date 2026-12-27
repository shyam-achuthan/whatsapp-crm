import { readdir, readFile } from "node:fs/promises";
import { sql } from "../lib/db";
import { hashPassword } from "../lib/crypto";
import { seedDemo } from "./demo";

const log = (m: string) => console.log(`[migrate] ${m}`);
await sql`create table if not exists schema_migrations (name text primary key, at timestamptz not null default now())`;
const done = new Set((await sql`select name from schema_migrations`).map((r) => r.name));
for (const f of (await readdir("migrations")).filter((f) => f.endsWith(".sql")).sort()) {
  if (done.has(f)) continue;
  await sql.begin(async (tx) => {
    await tx.unsafe(await readFile(`migrations/${f}`, "utf8"));
    await tx`insert into schema_migrations (name) values (${f})`;
  });
  log(`applied ${f}`);
}
const [{ n }] = await sql`select count(*)::int as n from users`;
if (!n) {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase(), pw = process.env.ADMIN_PASSWORD ?? "";
  if (!email || pw.length < 10) throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD (10+ characters) in .env for the first start.");
  const [u] = await sql`insert into users (email, name, password_hash, is_agency_admin) values (${email}, 'Company admin', ${await hashPassword(pw)}, true) returning id`;
  log(`created company admin ${email}`);
  if (process.env.SEED_DEMO === "true") { await seedDemo(u.id, process.env.DEMO_PASSWORD ?? ""); log("added demo workspace"); }
}
await sql.end();
