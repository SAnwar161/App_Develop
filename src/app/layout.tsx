import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AppForge — Prompt-to-App Studio",
  description:
    "Build, preview, and deploy full-stack Next.js + Database web apps from natural language with Gemini, Grok, E2B & Vercel.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-canvas text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
