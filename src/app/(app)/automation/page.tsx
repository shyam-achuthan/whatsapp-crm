import { requireModule } from "@/lib/auth";
import { sql } from "@/lib/db";
import type { Automation, Template } from "@/lib/types";
import { Rules } from "./view";
export const metadata = { title: "Automation" };
export default async function AutomationPage() {
  const { ws } = await requireModule("automation", "admin");
  const rules = await sql<(Automation & { runs: number })[]>`select a.*, (select count(*)::int from automation_runs r where r.automation_id = a.id and r.did and r.created_at > now() - interval '30 days') as runs from automations a where workspace_id = ${ws.id} order by created_at`;
  const templates = await sql<Template[]>`select * from templates where workspace_id = ${ws.id} and status = 'APPROVED' and supported order by name`;
  return <Rules rules={rules} templates={templates} aiOn={ws.ai_enabled} />;
}
