# Phase 2 Pre-Warmed E2B Sandbox Template
# Build with: e2b template build --name prompt-to-app-next-prisma
FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y git curl sqlite3 && rm -rf /var/lib/apt/lists/*

WORKDIR /home/user/app

# Pre-scaffold Next.js + Tailwind + Prisma + SQLite starter in Phase 2
# COPY starter-app/ /home/user/app/
# RUN npm ci && npx prisma generate && git init && git add -A && git commit -m "init"

EXPOSE 3000
CMD ["npm", "run", "dev"]
