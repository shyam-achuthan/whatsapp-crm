import { saveContact } from "@/app/actions/crm";
import { appRoute, fail, readJson, said, toForm } from "@/lib/app-api";

const FIELDS = ["name", "email", "company", "notes", "tags", "opt_in"];
/** Saves a customer. "was" holds what the app showed when it was opened, so a colleague's newer change to another field stays. */
export const POST = appRoute(async (_, req, { id }) => {
  const b = await readJson(req), was = b.was && typeof b.was === "object" ? (b.was as Record<string, unknown>) : null;
  if (!was || [b, was].some((o) => FIELDS.some((k) => typeof o[k] !== "string"))) return fail("The app sent something unreadable. Update it and try again.", 400);
  const pick = (o: Record<string, unknown>) => ({ ...Object.fromEntries(FIELDS.map((k) => [k, o[k]])), phone: "", lead_source: "" }); // Same before and after, so both stay as they are.
  return said(await saveContact(null, toForm({ ...pick(b), id, was: JSON.stringify(pick(was)) })));
});
