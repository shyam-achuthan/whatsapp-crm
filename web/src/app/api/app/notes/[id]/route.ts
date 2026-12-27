import { seenCoaching } from "@/app/actions/review";
import { appRoute, said } from "@/lib/app-api";

/** Marks a note from the team lead as read. */
export const POST = appRoute(async (_, __, { id }) => said(await seenCoaching(id)));
