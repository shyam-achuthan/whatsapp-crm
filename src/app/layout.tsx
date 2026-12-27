import "./globals.css";
import type { Metadata } from "next";
import { ToastProvider } from "@/components/ui";
export const metadata: Metadata = { title: "CRM", robots: { index: false } };
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><ToastProvider>{children}</ToastProvider></body></html>;
}
