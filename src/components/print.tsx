"use client";
import { Printer } from "lucide-react";
export const PrintButton = () => <button type="button" className="btn print:hidden" onClick={() => window.print()}><Printer size={16} aria-hidden />Print or save as PDF</button>;
