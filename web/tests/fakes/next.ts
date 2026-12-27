/** Stand-ins for the parts of Next.js that server actions touch, so the actions run in a plain test. */
export const jar = new Map<string, string>(), head = new Map<string, string>([["host", "localhost:3200"], ["user-agent", "test"]]);
export const cookies = async () => ({ get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined), set: (k: string, v: string) => void jar.set(k, v), delete: (k: string) => void jar.delete(k) });
export const headers = async () => ({ get: (k: string) => head.get(k.toLowerCase()) ?? null });
export const revalidatePath = () => {};
export class Gone extends Error { digest = "NEXT_REDIRECT"; constructor(public to: string) { super(`redirect ${to}`); } }
export const redirect = (to: string): never => { throw new Gone(to); };
export const notFound = (): never => { throw new Gone("404"); };
