import { redirect } from "next/navigation";
import { brandVars, Logo } from "@/components/bits";
import { currentDesk, getUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { deskPeople } from "@/lib/desks";
import type { Workspace } from "@/lib/types";
import { WhoIsIt } from "./view";
export default async function DeskPage() {
  const desk = await currentDesk();
  if (!desk) redirect("/login");
  if (await getUser()) redirect("/dashboard");
  const [ws] = await sql<Workspace[]>`select id, brand_name, brand_color, logo_file from workspaces where id = ${desk.workspace_id}`, people = await deskPeople(desk.workspace_id);
  return <main className="grid min-h-dvh place-items-center p-6" style={brandVars(ws.brand_color)}><div className="w-full max-w-lg">
    <div className="mb-10 flex items-center gap-3"><Logo ws={ws} size={44} /><div><p className="font-semibold">{ws.brand_name}</p><p className="hint">{desk.name}</p></div></div>
    <WhoIsIt people={people} />
  </div></main>;
}
