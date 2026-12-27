import { startChat } from "@/app/actions/inbox";
import { appRoute, said } from "@/lib/app-api";

/** Opens the chat with this customer, or starts one. Answers with its ID in data. */
export const POST = appRoute(async (_, __, { id }) => said(await startChat(id)));
