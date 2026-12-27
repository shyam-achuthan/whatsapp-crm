/** The page's outline, so the menu answers at once even when the page behind it is slow. */
export default function Loading() {
  return <div className="wait mx-auto w-full max-w-6xl p-4 md:p-8" role="status"><span className="sr-only">Loading</span><div aria-hidden className="h-8 w-48 rounded-lg bg-sand" /><div aria-hidden className="mt-8 grid gap-6 lg:grid-cols-[2fr_1fr]"><div className="h-64 rounded-xl bg-sand" /><div className="h-40 rounded-xl bg-sand" /></div></div>;
}
