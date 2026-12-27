import type { Audience } from "@/lib/broadcasts";
/** Says who an audience is, in words. */
export const describe = (a: Audience) => [a.tags?.length ? a.tags.join(" or ") : "", a.wrote ? `wrote in the last ${a.wrote} days` : a.quiet ? `quiet for ${a.quiet} days` : "", a.bought === "yes" ? "bought before" : a.bought === "no" ? "not bought yet" : "", a.source ? `from ${a.source}` : ""].filter(Boolean).join(", ") || "Everyone who opted in";
