export type AppBuildType =
  | "web-app"
  | "mobile-app"
  | "ai-agent"
  | "saas-app"
  | "dashboard"
  | "landing-page";

export interface AppTypePreset {
  id: AppBuildType;
  label: string;
  shortLabel: string;
  tagline: string;
  placeholder: string;
  defaultViewport: "desktop" | "mobile";
  examples: string[];
  interviewGuidance: string;
  builderGuidance: string;
}

export const APP_TYPE_PRESETS: AppTypePreset[] = [
  {
    id: "web-app",
    label: "Web App",
    shortLabel: "Web App",
    tagline: "Full-stack Next.js + Database app",
    placeholder:
      "Describe the full-stack web app you want to build (e.g., habit tracker, booking portal, CRM)...",
    defaultViewport: "desktop",
    examples: [
      "Build a habit tracker with categories, daily streaks, and weekly analytics",
      "Create a freelance invoice & client manager with payment status tracking",
      "Build a team issue tracker with Kanban columns, priorities, and comments",
      "Create a recipe organizer with ingredients, tags, and weekly meal planner",
    ],
    interviewGuidance:
      "Focus on core user workflow, primary data entities, and clean desktop/responsive layout.",
    builderGuidance:
      "Build a responsive full-stack web application with clean navigation, full Prisma SQLite CRUD, and rich interactive cards.",
  },
  {
    id: "mobile-app",
    label: "Mobile App",
    shortLabel: "Mobile App",
    tagline: "Mobile-first PWA with bottom tab nav",
    placeholder:
      "Describe the mobile app you want to build (e.g., fitness tracker, expense logger, daily journal)...",
    defaultViewport: "mobile",
    examples: [
      "Build a mobile workout & gym set logger with rest timer and exercise history",
      "Create a mobile daily expense splitter & pocket budget tracker",
      "Build a mobile water & nutrition check-in app with daily goal rings",
      "Create a mobile flashcard study app with spaced repetition decks",
    ],
    interviewGuidance:
      "Focus on thumb-friendly daily actions, bottom tab screens (3–4 tabs), and mobile tracking metrics.",
    builderGuidance: `Build a true MOBILE-FIRST progressive web app layout:
- Center the app inside a sleek mobile frame (\`mx-auto max-w-md min-h-screen flex flex-col\`) with a sticky compact top header and a fixed bottom tab navigation bar (3–4 tabs with Lucide icons like Home, Log/Add, Stats, Settings).
- Use large touch targets (min 44px height), rounded-2xl mobile cards, bottom-sheet style add modals, and horizontal category pills.`,
  },
  {
    id: "ai-agent",
    label: "AI Agent",
    shortLabel: "AI Agent",
    tagline: "Autonomous agent workspace & workflow runner",
    placeholder:
      "Describe the AI Agent or workflow automation you want to build (e.g., lead researcher, support triage, content pipeline)...",
    defaultViewport: "desktop",
    examples: [
      "Build a customer support triage agent with ticket routing, draft replies, and run logs",
      "Create a research & competitor monitor agent with saved briefs and scheduled tasks",
      "Build a social content repurposing agent that turns notes into posts and tracks approvals",
      "Create a resume screener & candidate scoring agent with rubric config and history",
    ],
    interviewGuidance:
      "Focus on the agent's inputs/triggers, multi-step tools or stages, and how outputs/runs are stored and reviewed.",
    builderGuidance: `Build an interactive AI AGENT WORKSPACE application:
- Store Agents/Workflows, Tool configurations, and Execution Runs (with step-by-step trace logs, status, inputs, outputs, and timestamps) in Prisma SQLite.
- Provide a clean Agent Console UI where users can configure an agent's instructions/tools, trigger a multi-step run via API route, watch step results, inspect saved run history, and toggle active/paused triggers.`,
  },
  {
    id: "saas-app",
    label: "SaaS App",
    shortLabel: "SaaS App",
    tagline: "Multi-view workspace with sidebar & settings",
    placeholder:
      "Describe the SaaS product you want to build (e.g., client portal, subscription CRM, helpdesk)...",
    defaultViewport: "desktop",
    examples: [
      "Build a B2B client onboarding portal with project milestones, tasks, and status updates",
      "Create a micro-SaaS feedback board with feature upvotes, roadmap stages, and changelog",
      "Build a booking & appointment SaaS for consultants with services and availability",
      "Create a helpdesk ticket SaaS with SLA priorities, tags, and canned responses",
    ],
    interviewGuidance:
      "Focus on workspace navigation modules, primary team workflows, and key operational metrics.",
    builderGuidance: `Build a polished multi-section SAAS WORKSPACE:
- Include a clean left sidebar navigation switching between Overview (KPIs + recent activity), Core Module (full CRUD table/cards + search & filters), and Workspace Settings (saved in SQLite).
- Include realistic pre-seeded workspace records so every tab feels alive immediately.`,
  },
  {
    id: "dashboard",
    label: "Dashboard",
    shortLabel: "Dashboard",
    tagline: "KPI metrics, visual charts & live filters",
    placeholder:
      "Describe the analytics dashboard you want to build (e.g., sales pipeline, personal finance, ops monitor)...",
    defaultViewport: "desktop",
    examples: [
      "Build a personal finance & cashflow dashboard with category breakdown and monthly charts",
      "Create a SaaS MRR, churn, and revenue metrics dashboard with cohort filters",
      "Build an e-commerce store sales & inventory alert dashboard with top products",
      "Create a social media growth & campaign ROI analytics dashboard",
    ],
    interviewGuidance:
      "Focus on the 3–4 top KPIs, chart/breakdown dimensions, and interactive filters or data entry needs.",
    builderGuidance: `Build a rich, high-contrast ANALYTICS DASHBOARD:
- Top row of 4 KPI cards with trend deltas, visual CSS/SVG bar & breakdown progress charts, interactive category/date-range filters, and a searchable data table with inline "Add Record" modal persisted in Prisma SQLite.`,
  },
  {
    id: "landing-page",
    label: "Landing Page",
    shortLabel: "Landing Page",
    tagline: "Marketing site + live waitlist & pricing",
    placeholder:
      "Describe the product or business landing page you want to build (e.g., AI startup, agency, digital course)...",
    defaultViewport: "desktop",
    examples: [
      "Build a modern AI developer tool landing page with pricing toggle, FAQ, and live waitlist",
      "Create a boutique wellness studio landing page with class schedule and trial booking form",
      "Build a SaaS product launch page with interactive ROI calculator and early-access signup",
      "Create a freelance design studio portfolio with case studies and project inquiry form",
    ],
    interviewGuidance:
      "Focus on target audience & value proposition, key sections (pricing/FAQ/testimonials), and lead-capture CTA.",
    builderGuidance: `Build a high-converting, visually stunning LANDING PAGE:
- Include sticky nav, bold hero with primary CTA, social proof strip, feature showcase grid, interactive monthly/annual pricing cards, FAQ accordion, and a real Prisma SQLite-backed Waitlist / Lead Capture form.`,
  },
];

export const VALID_APP_TYPES: AppBuildType[] = APP_TYPE_PRESETS.map(
  (p) => p.id
);

export function getAppTypePreset(type?: string | null): AppTypePreset {
  const found = APP_TYPE_PRESETS.find((p) => p.id === type);
  return found ?? APP_TYPE_PRESETS[0];
}
