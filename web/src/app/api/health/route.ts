import { sql } from "@/lib/db";
export const dynamic = "force-dynamic";
/** For uptime monitors: 503 when messages have stopped, even if pages still open. ?web only checks this container, for Docker. */
export async function GET(req: Request) {
  try {
    const [r] = await sql`select extract(epoch from now() - at)::int as age from worker_heartbeat`;
    const worker = r !== undefined && r.age < 60;
    return Response.json({ database: true, worker }, { status: worker || new URL(req.url).searchParams.has("web") ? 200 : 503 });
  } catch { return Response.json({ database: false }, { status: 503 }); }
}
