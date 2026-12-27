import "./globals.css";
import type { Metadata } from "next";
import { ToastProvider } from "@/components/ui";
export const metadata: Metadata = { title: "CRM", robots: { index: false } };
/** Every page is made on request, because the script rule in proxy.ts needs a new code each time. */
export const dynamic = "force-dynamic";
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><ToastProvider>{children}</ToastProvider></body></html>;
}
