import { endSession, touchSession } from "@/lib/auth";
export async function POST() { return new Response(null, { status: (await touchSession()) ? 204 : 401 }); }
export async function DELETE() { await endSession(); return new Response(null, { status: 204 }); }
