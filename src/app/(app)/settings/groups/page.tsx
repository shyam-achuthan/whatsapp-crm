import { requireCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import type { Team } from "@/lib/types";
import { Groups } from "./view";
export const metadata = { title: "Groups" };
export default async function P() {
  const { ws } = await requireCtx("admin");
  const teams = await sql<(Team & { members: string[]; leads: string[]; numbers: string[] })[]>`select t.*, array(select user_id from team_members where team_id = t.id) as members, array(select user_id from team_members where team_id = t.id and lead) as leads, array(select label from numbers where team_id = t.id order by label) as numbers from teams t where workspace_id = ${ws.id} order by is_default desc, name`;
  const people = await sql<{ id: string; name: string }[]>`select u.id, u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} order by u.name`;
  return <Groups teams={teams} people={people} hours={`${ws.hours_start}:00 to ${ws.hours_end}:00`} />;
}
