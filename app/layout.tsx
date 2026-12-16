import type { Metadata } from "next";
import "./globals.css";
import { SessionManager } from "@/components/session-manager";

export const metadata: Metadata = {
  title: "Guardrail — Safe AI-powered storage cleanup",
  description:
    "Review Gmail and Google Drive content and choose what to move to Trash.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body><SessionManager />{children}</body>
    </html>
  );
}
