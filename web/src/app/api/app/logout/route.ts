import { appRoute } from "@/lib/app-api";
import { endSession } from "@/lib/auth";

/** Ends this sign-in. Its alerts stop with it. */
export const POST = appRoute(async () => { await endSession(); return { ok: "" }; });
