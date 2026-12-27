import { setAvailable } from "@/app/actions/desk";
import { appRoute, readJson, said } from "@/lib/app-api";

/** Switches this person between Available and Away. */
export const POST = appRoute(async (_, req) => said(await setAvailable((await readJson(req)).on === true)));
