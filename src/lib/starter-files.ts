import type { WorkspaceFile } from "@/lib/types";

export const STARTER_WORKSPACE_FILES: WorkspaceFile[] = [
  {
    path: "prisma/schema.prisma",
    language: "prisma",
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
    path: "src/app/page.tsx",
    language: "tsx",
    content: `import { prisma } from "@/lib/prisma";

export default async function HomePage() {
  const items = await prisma.item.findMany({
    orderBy: { createdAt: "desc" },
  });

  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">
        Generated Full-Stack App
      </h1>
      <p className="mt-2 text-sm text-zinc-500">
        Powered by Next.js, Tailwind CSS &amp; Prisma inside an E2B Cloud Sandbox.
      </p>
      <ul className="mt-6 space-y-3">
        {items.map((item) => (
          <li
            key={item.id}
            className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm"
          >
            {item.title}
          </li>
        ))}
      </ul>
    </main>
  );
}
`,
  },
  {
    path: "src/app/api/items/route.ts",
    language: "ts",
    content: `import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const items = await prisma.item.findMany({
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ items });
}

export async function POST(request: Request) {
  const { title } = await request.json();
  const item = await prisma.item.create({
    data: { title: String(title || "Untitled") },
  });
  return NextResponse.json({ item }, { status: 201 });
}
`,
  },
  {
    path: "src/lib/prisma.ts",
    language: "ts",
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
];
