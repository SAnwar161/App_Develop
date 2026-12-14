import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AppForge — Prompt-to-App Studio",
  description:
    "Build, preview, and deploy full-stack web apps, mobile apps, AI agents, and 2D/3D games from natural language with Auto (RouteLLM), E2B & Vercel.",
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
