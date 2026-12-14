/**
 * Builds a pre-warmed 2 GB RAM E2B template with Next.js + Tailwind + Prisma + SQLite
 * pre-installed in /home/user/app so every new workspace boots in ~3 seconds with 2048 MB RAM.
 *
 * Usage:
 *   npm run build:e2b-template
 */
import fs from "node:fs";
import path from "node:path";
import { Template } from "e2b";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].trim();
    }
  }
}

loadEnvLocal();

if (!process.env.E2B_API_KEY) {
  console.error("Missing E2B_API_KEY in .env.local");
  process.exit(1);
}

const packageJson = JSON.stringify(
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
      next: "14.2.35",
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
);

const schemaPrisma = `generator client {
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
`;

const pkgB64 = Buffer.from(packageJson, "utf8").toString("base64");
const envB64 = Buffer.from('DATABASE_URL="file:./dev.db"\n', "utf8").toString("base64");
const schemaB64 = Buffer.from(schemaPrisma, "utf8").toString("base64");

const template = Template()
  .fromNodeImage("22")
  .aptInstall(["git", "curl", "sqlite3", "python3"])
  .makeDir("/home/user/app/prisma")
  .setWorkdir("/home/user/app")
  .setEnvs({ DATABASE_URL: "file:./dev.db", NEXT_TELEMETRY_DISABLED: "1" })
  .runCmd(`echo "${pkgB64}" | base64 -d > /home/user/app/package.json`)
  .runCmd(`echo "${envB64}" | base64 -d > /home/user/app/.env`)
  .runCmd(`echo "${schemaB64}" | base64 -d > /home/user/app/prisma/schema.prisma`)
  .runCmd("npm install --no-audit --no-fund && npx prisma generate && npx prisma db push");

console.log("Building 2 GB RAM pre-warmed E2B template (appforge-next-prisma)...");
const info = await Template.build(template, "appforge-next-prisma", {
  apiKey: process.env.E2B_API_KEY,
  cpuCount: 2,
  memoryMB: 2048,
  onBuildLogs: (entry) => {
    if (entry?.message) console.log(entry.message);
  },
});

console.log("\nTemplate built successfully!");
console.log("Add this line to your .env.local:");
console.log(`E2B_TEMPLATE_ID=${info.templateId}`);
