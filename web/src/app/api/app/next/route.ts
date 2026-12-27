import { nextChat } from "@/app/actions/desk";
import { appRoute, said } from "@/lib/app-api";

/** The most urgent waiting chat for this person. ?from= goes on to the one after it. */
export const GET = appRoute(async (_, req) => said(await nextChat(new URL(req.url).searchParams.get("from") ?? undefined)));
