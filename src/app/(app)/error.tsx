"use client";
export default function AppError({ reset }: { reset: () => void }) {
  return <div className="grid min-h-[70dvh] place-items-center p-6 text-center"><div><h1>This page didn&apos;t load</h1><p className="mt-2 mb-5 text-muted">Your data is safe. Try again. If it keeps happening, tell your admin.</p><button className="btn btn-brand" onClick={reset}>Try again</button></div></div>;
}
