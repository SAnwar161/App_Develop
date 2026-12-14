export interface StarterFile {
  path: string;
  content: string;
}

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
          "lucide-react": "0.468.0",
          next: "14.2.28",
          react: "18.3.1",
          "react-dom": "18.3.1",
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
        Next.js App Router + Tailwind CSS + Prisma SQLite ready for AI generation.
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
