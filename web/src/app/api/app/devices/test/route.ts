import { testPush } from "@/app/actions/push";
import { appRoute, said } from "@/lib/app-api";

export const POST = appRoute(async () => said(await testPush()));
