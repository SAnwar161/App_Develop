# AppForge Studio (`App_Develop`)

An **Abacus.AI-inspired** Prompt-to-App full-stack web application builder powered by:
- **Next.js 15 (App Router) + TypeScript + Tailwind CSS**
- **Google Gemini + Groq / xAI Grok** with RouteLLM-style Auto-Routing & cross-provider failover (`Vercel AI SDK v6`)
- **E2B Cloud Sandboxes** (pre-warmed 2 GB RAM Next.js + Tailwind + Prisma + SQLite VMs)
- **Supabase** (Auth, Postgres project & message history, private `project-snapshots` Storage bucket)
- **Vercel API** (**1 Vercel Project per User ID** hosting multiple independent app deployments + 1-API-call automated trial cleanup)

---

## Local Development

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure `.env.local`**
   Copy `.env.example` to `.env.local` and fill in your API keys.

3. **Run Supabase SQL migrations** (in Supabase Dashboard → SQL Editor):
   - `supabase/migrations/001_init.sql`
   - `supabase/migrations/002_vercel_user_projects.sql`

4. **(Optional, Recommended) Build the 2 GB RAM pre-warmed E2B template**
   ```bash
   npm run build:e2b-template
   ```
   Paste the printed `E2B_TEMPLATE_ID` into `.env.local`.

5. **Run the dev server**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000` (health check at `http://localhost:3000/api/health`).

---

## Deploying AppForge Studio (`App_Develop`) to Vercel

1. Create a GitHub repository named **`App_Develop`** and push this folder:
   ```bash
   git remote add origin https://github.com/<your-username>/App_Develop.git
   git branch -M main
   git push -u origin main
   ```
2. In Vercel → **Add New Project → Import Git Repository**, select **`App_Develop`**.
3. Add these **Environment Variables** in Vercel Project Settings:
   - `GOOGLE_GENERATIVE_AI_API_KEY`
   - `XAI_API_KEY` *(or `GROQ_API_KEY`)*
   - `GEMINI_FAST_MODEL`, `GEMINI_PRO_MODEL`
   - `NEXT_PUBLIC_SUPABASE_URL` *(base URL, e.g. `https://<ref>.supabase.co`)*
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `E2B_API_KEY`
   - `E2B_TEMPLATE_ID`
   - `VERCEL_API_TOKEN` *(and `VERCEL_TEAM_ID` if using a Vercel Team)*
   - `CRON_SECRET` *(any random 32-char string — secures the nightly trial-cleanup cron in `vercel.json`)*
   - `NEXT_PUBLIC_APP_URL` *(your live Vercel URL, e.g. `https://app-develop.vercel.app`)*
4. In Supabase → **Authentication → URL Configuration**, add your live Vercel URL to **Site URL** and **Redirect URLs**.
5. Click **Deploy**! `vercel.json` automatically configures function timeouts and the nightly `03:00 UTC` trial-cleanup cron (`/api/admin/cleanup-trials`).
