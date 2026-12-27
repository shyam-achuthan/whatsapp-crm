import { z } from "zod";
import { appRoute, fail, readJson } from "@/lib/app-api";
import { switchWorkspace, workspacesFor } from "@/lib/auth";

/** Opens another brand, for people who work in more than one. */
export const POST = appRoute(async ({ user }, req) => {
  const { id } = z.object({ id: z.uuid() }).parse(await readJson(req));
  if (!(await workspacesFor(user)).some((w) => w.id === id)) return fail("You aren't in that brand.", 404);
  await switchWorkspace(id);
  return { ok: "" };
});
