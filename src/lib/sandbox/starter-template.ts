export interface StarterFile {
  path: string;
  content: string;
}

export const APPFORGE_BRIDGE_SCRIPT_PATH = "public/__appforge-bridge.js";

export const APPFORGE_BRIDGE_SCRIPT_CONTENT = `(function () {
  if (typeof window === "undefined" || window.parent === window) return;
  if (window.__appforgeBridgeActive) return;
  window.__appforgeBridgeActive = true;

  var lastKey = "";
  var lastSentAt = 0;

  function sendError(kind, summary, details, status) {
    try {
      var cleanSummary = String(summary || "Client runtime error").slice(0, 160);
      var key = kind + ":" + cleanSummary.slice(0, 80);
      var now = Date.now();
      if (key === lastKey && now - lastSentAt < 3000) return;
      lastKey = key;
      lastSentAt = now;

      window.parent.postMessage(
        {
          source: "appforge-preview-error",
          kind: kind,
          summary: cleanSummary,
          details: String(details || cleanSummary).slice(0, 2000),
          httpStatus: typeof status === "number" ? status : 0,
          fingerprint: "client:" + key,
          href: window.location.href,
        },
        "*"
      );
    } catch (_) {}
  }

  window.addEventListener("error", function (event) {
    var err = event.error;
    var msg = (err && err.message) || event.message || "Uncaught browser error";
    var stack =
      (err && err.stack) ||
      (event.filename ? event.filename + ":" + event.lineno + ":" + event.colno : msg);
    sendError("runtime", msg, stack, 0);
  });

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    var msg =
      (reason && reason.message) ||
      (typeof reason === "string" ? reason : "Unhandled Promise rejection");
    var stack = (reason && reason.stack) || msg;
    sendError("promise", msg, stack, 0);
  });

  var origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function () {
      var args = arguments;
      var reqUrl = typeof args[0] === "string" ? args[0] : (args[0] && args[0].url) || "";
      return origFetch.apply(this, args).then(function (res) {
        if (res && res.status >= 500 && reqUrl.indexOf("/api/") !== -1) {
          res
            .clone()
            .text()
            .then(function (bodyText) {
              sendError(
                "api",
                "API " + reqUrl + " failed with HTTP " + res.status,
                "Request: " + reqUrl + "\\nStatus: " + res.status + "\\nResponse: " + bodyText.slice(0, 1200),
                res.status
              );
            })
            .catch(function () {
              sendError("api", "API " + reqUrl + " failed with HTTP " + res.status, reqUrl, res.status);
            });
        }
        return res;
      });
    };
  }
})();
`;

export const APPFORGE_ERROR_BOUNDARY_FILE: StarterFile = {
  path: "src/app/error.tsx",
  content: `"use client";

import { useEffect } from "react";

export default function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (typeof window !== "undefined" && window.parent !== window) {
      window.parent.postMessage(
        {
          source: "appforge-preview-error",
          kind: "react-render",
          summary: error.message || "React render error",
          details: error.stack || error.message || "Unhandled React error boundary",
          httpStatus: 0,
          fingerprint: "react:" + (error.message || "").slice(0, 80),
        },
        "*"
      );
    }
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-center text-slate-100">
      <div className="max-w-md rounded-2xl border border-rose-500/30 bg-slate-900 p-6 shadow-xl">
        <p className="text-xs font-semibold uppercase tracking-wider text-rose-400">
          Application Runtime Error
        </p>
        <h2 className="mt-2 text-lg font-semibold text-white">
          Something went wrong while rendering
        </h2>
        <p className="mt-2 break-words font-mono text-xs text-rose-200">
          {error.message || "Unexpected client exception"}
        </p>
        <button
          type="button"
          onClick={() => reset()}
          className="mt-5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
        >
          Try Again
        </button>
      </div>
    </div>
  );
}
`,
};

export const SANDBOX_UI_KIT_FILES: StarterFile[] = [
  {
    path: "src/lib/utils.ts",
    content: `import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
`,
  },
  {
    path: "src/components/ui/button.tsx",
    content: `"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "lg" | "icon";
}

const VARIANT_CLASSES: Record<NonNullable<ButtonProps["variant"]>, string> = {
  primary:
    "bg-indigo-600 text-white shadow-sm hover:bg-indigo-500 active:scale-[0.98]",
  secondary:
    "bg-slate-100 text-slate-900 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700",
  outline:
    "border border-slate-300 bg-transparent text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800",
  ghost:
    "bg-transparent text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800",
  danger:
    "bg-rose-600 text-white shadow-sm hover:bg-rose-500 active:scale-[0.98]",
};

const SIZE_CLASSES: Record<NonNullable<ButtonProps["size"]>, string> = {
  sm: "h-8 rounded-lg px-3 text-xs",
  md: "h-10 rounded-xl px-4 text-sm",
  lg: "h-12 rounded-xl px-5 text-sm",
  icon: "h-10 w-10 rounded-xl p-0",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-2 font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:pointer-events-none disabled:opacity-50",
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className
      )}
      {...props}
    />
  )
);
Button.displayName = "Button";
`,
  },
  {
    path: "src/components/ui/card.tsx",
    content: `import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900",
        className
      )}
      {...props}
    />
  );
}

export function CardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col gap-1 p-5", className)} {...props} />;
}

export function CardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={cn(
        "text-base font-semibold tracking-tight text-slate-900 dark:text-white",
        className
      )}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={cn("text-xs text-slate-500 dark:text-slate-400", className)}
      {...props}
    />
  );
}

export function CardContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-5 pb-5", className)} {...props} />;
}
`,
  },
  {
    path: "src/components/ui/badge.tsx",
    content: `import * as React from "react";
import { cn } from "@/lib/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "success" | "warning" | "danger" | "info";
}

const BADGE_VARIANTS: Record<NonNullable<BadgeProps["variant"]>, string> = {
  default:
    "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
  success:
    "bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300",
  warning:
    "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  danger:
    "bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300",
  info: "bg-indigo-500/15 text-indigo-700 border-indigo-500/30 dark:text-indigo-300",
};

export function Badge({
  className,
  variant = "default",
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
        BADGE_VARIANTS[variant],
        className
      )}
      {...props}
    />
  );
}
`,
  },
  {
    path: "src/components/ui/dialog.tsx",
    content: `"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  sheet?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  sheet = false,
  className,
  children,
}: DialogProps) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex bg-black/60 backdrop-blur-sm",
        sheet
          ? "items-end justify-center sm:items-center sm:p-4"
          : "items-center justify-center p-4"
      )}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          "max-h-[90vh] w-full overflow-y-auto border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100",
          sheet
            ? "max-w-md rounded-t-3xl p-5 sm:rounded-2xl"
            : "max-w-lg rounded-2xl p-6",
          className
        )}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{title}</h2>
            {description && (
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
`,
  },
  {
    path: "src/components/ui/tabs.tsx",
    content: `"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface TabOption<T extends string> {
  value: T;
  label: string;
  count?: number;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  className,
}: {
  items: TabOption<T>[];
  value: T;
  onChange: (next: T) => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80",
        className
      )}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            onClick={() => onChange(item.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all",
              active
                ? "bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            )}
          >
            <span>{item.label}</span>
            {typeof item.count === "number" && (
              <span className="rounded-full bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-300">
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
`,
  },
];

export const SANDBOX_STARTER_FILES: StarterFile[] = [
  {
    path: "package.json",
    content: JSON.stringify(
      {
        name: "appforge-generated-app",
        version: "0.1.0",
        private: true,
        scripts: {
          dev: "next dev -H 0.0.0.0 -p 3000",
          build: "next build",
          start: "next start -H 0.0.0.0 -p 3000",
          typecheck: "tsc --noEmit",
        },
        dependencies: {
          "@prisma/client": "5.22.0",
          clsx: "2.1.1",
          "date-fns": "4.1.0",
          "framer-motion": "11.15.0",
          "lucide-react": "0.468.0",
          next: "14.2.28",
          react: "18.3.1",
          "react-dom": "18.3.1",
          recharts: "2.15.0",
          "tailwind-merge": "2.6.0",
          three: "0.170.0",
          zod: "3.24.2",
        },
        devDependencies: {
          "@types/node": "20.17.19",
          "@types/react": "18.3.18",
          "@types/react-dom": "18.3.5",
          "@types/three": "0.170.0",
          autoprefixer: "10.4.20",
          postcss: "8.4.49",
          prisma: "5.22.0",
          tailwindcss: "3.4.17",
          typescript: "5.7.3",
        },
      },
      null,
      2
    ),
  },
  {
    path: ".gitignore",
    content: `node_modules/
.next/
.env
.env*.local
prisma/*.db-journal
.DS_Store
`,
  },
  {
    path: ".env",
    content: 'DATABASE_URL="file:/home/user/app/prisma/dev.db"\n',
  },
  {
    path: "next.config.mjs",
    content: `/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
};

export default nextConfig;
`,
  },
  {
    path: "tsconfig.json",
    content: JSON.stringify(
      {
        compilerOptions: {
          lib: ["dom", "dom.iterable", "esnext"],
          allowJs: true,
          skipLibCheck: true,
          strict: true,
          noEmit: true,
          esModuleInterop: true,
          module: "esnext",
          moduleResolution: "bundler",
          resolveJsonModule: true,
          isolatedModules: true,
          jsx: "preserve",
          incremental: true,
          plugins: [{ name: "next" }],
          paths: { "@/*": ["./src/*"] },
        },
        include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
        exclude: ["node_modules"],
      },
      null,
      2
    ),
  },
  {
    path: "tailwind.config.js",
    content: `/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};
`,
  },
  {
    path: "postcss.config.js",
    content: `module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
`,
  },
  {
    path: "prisma/schema.prisma",
    content: `generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "sqlite"
  url      = env("DATABASE_URL")
}

model Item {
  id        String   @id @default(cuid())
  title     String
  status    String   @default("active")
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}
`,
  },
  {
    path: "src/lib/prisma.ts",
    content: `import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
`,
  },
  ...SANDBOX_UI_KIT_FILES,
  {
    path: APPFORGE_BRIDGE_SCRIPT_PATH,
    content: APPFORGE_BRIDGE_SCRIPT_CONTENT,
  },
  APPFORGE_ERROR_BOUNDARY_FILE,
  {
    path: "src/app/globals.css",
    content: `@tailwind base;
@tailwind components;
@tailwind utilities;

body {
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
`,
  },
  {
    path: "src/app/layout.tsx",
    content: `import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AppForge Live App",
  description: "Generated inside an E2B Cloud Sandbox",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {children}
        <script src="/__appforge-bridge.js" async />
      </body>
    </html>
  );
}
`,
  },
  {
    path: "src/app/page.tsx",
    content: `export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-950 px-6 py-16 text-center text-slate-100">
      <div className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
        E2B Cloud Sandbox Online
      </div>
      <h1 className="mt-4 text-3xl font-bold tracking-tight text-white">
        Your Full-Stack Sandbox Is Live
      </h1>
      <p className="mt-2 text-sm text-slate-400">
        Next.js App Router + Tailwind CSS + Recharts + Framer Motion + Prisma SQLite ready for AI generation.
      </p>
    </main>
  );
}
`,
  },
  {
    path: "src/app/api/items/route.ts",
    content: `import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const items = await prisma.item.findMany({
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ items });
}

export async function POST(request: Request) {
  const body = await request.json();
  const item = await prisma.item.create({
    data: { title: String(body.title || "Untitled") },
  });
  return NextResponse.json({ item }, { status: 201 });
}
`,
  },
];
