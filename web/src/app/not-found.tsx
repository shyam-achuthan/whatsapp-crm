import Link from "@/components/link";
export default function NotFound() {
  return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1>We couldn&apos;t find that page</h1><p className="mt-2 mb-5 text-muted">The link may be old, or it may belong to another workspace.</p><Link className="btn" href="/dashboard">Go to the dashboard</Link></div></main>;
}
