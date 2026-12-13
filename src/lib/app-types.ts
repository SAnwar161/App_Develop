export type AppBuildType =
  | "web-app"
  | "mobile-app"
  | "ai-agent"
  | "saas-app"
  | "dashboard"
  | "landing-page";

export interface TemplateItem {
  id: string;
  title: string;
  summary: string;
  tags: string[];
  prompt: string;
}

export interface AppTypePreset {
  id: AppBuildType;
  label: string;
  shortLabel: string;
  tagline: string;
  placeholder: string;
  defaultViewport: "desktop" | "mobile";
  examples: string[];
  templates: TemplateItem[];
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
    templates: [
      {
        id: "web-habit-tracker",
        title: "Habit & Streak Tracker",
        summary: "Categories, daily check-ins, active streaks & 7-day analytics chart.",
        tags: ["Productivity", "Charts"],
        prompt:
          "Build a habit tracker web app with color-coded categories, one-tap daily check-ins, 7-day clickable consistency grid, active/best streak counters, and a weekly completion bar chart.",
      },
      {
        id: "web-invoice-crm",
        title: "Freelance Invoice & CRM",
        summary: "Track clients, create invoices, toggle Paid/Overdue & total revenue.",
        tags: ["Finance", "CRUD"],
        prompt:
          "Build a freelance invoice and client manager web app with client profiles, invoice creation with line totals, Draft/Sent/Paid/Overdue status toggles, filters, and monthly revenue summary cards.",
      },
      {
        id: "web-kanban-issues",
        title: "Team Kanban Issue Tracker",
        summary: "Backlog, In Progress & Done columns with priorities and comments.",
        tags: ["Kanban", "Teams"],
        prompt:
          "Build a team issue tracker web app with Backlog, In Progress, Review, and Done columns, priority badges (Low/Medium/High/Urgent), assignee tags, status movement buttons, and issue detail comments.",
      },
      {
        id: "web-meal-planner",
        title: "Recipe & Meal Planner",
        summary: "Save recipes by tag, assign to days of the week & build grocery lists.",
        tags: ["Lifestyle", "Planner"],
        prompt:
          "Build a recipe organizer and weekly meal planner web app where users save recipes with prep time, category tags, and ingredients, assign recipes to Mon-Sun slots, and auto-generate a checkable grocery list.",
      },
      {
        id: "web-event-rsvp",
        title: "Event RSVP & Check-In",
        summary: "Create events, manage capacity, register attendees & toggle check-in.",
        tags: ["Events", "Portal"],
        prompt:
          "Build an event RSVP and attendee check-in web app with event cards showing date, venue, and remaining seats, a public RSVP registration form, and an organizer attendee table with one-click check-in.",
      },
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
    templates: [
      {
        id: "mob-workout-logger",
        title: "Gym Workout & Set Logger",
        summary: "Log exercises, reps, weight & rest timer with bottom tab navigation.",
        tags: ["Fitness", "Timer"],
        prompt:
          "Build a mobile-first gym workout logger with a fixed bottom tab bar (Today, Log Set, History, Stats), quick exercise set logging (weight + reps), an interactive 60s/90s rest timer, and weekly volume progress.",
      },
      {
        id: "mob-expense-tracker",
        title: "Pocket Expense & Budget",
        summary: "Fast mobile expense logging, category pills & monthly spend gauge.",
        tags: ["Finance", "Mobile"],
        prompt:
          "Build a mobile-first daily expense tracker with bottom navigation tabs (Home, Add, Categories, Insights), quick amount keypad/form, category chips (Food, Transport, Bills, Fun), and a live monthly budget progress bar.",
      },
      {
        id: "mob-water-nutrition",
        title: "Hydration & Macro Check-In",
        summary: "One-tap +250ml water buttons, meal macros & daily goal progress.",
        tags: ["Health", "Daily"],
        prompt:
          "Build a mobile-first hydration and nutrition tracker with a daily water goal ring, one-tap +250ml / +500ml buttons, quick meal calorie & protein logging, and a 7-day goal streak tab.",
      },
      {
        id: "mob-flashcards",
        title: "Flashcard Study Decks",
        summary: "Create decks, tap to flip cards & mark Easy/Hard for spaced review.",
        tags: ["Learning", "Cards"],
        prompt:
          "Build a mobile-first flashcard study app with topic decks, a tap-to-flip study card view with Again/Good/Easy mastery buttons, deck accuracy stats, and an Add Card tab.",
      },
      {
        id: "mob-mood-journal",
        title: "Mood & Gratitude Journal",
        summary: "Emoji mood check-ins, daily gratitude notes & weekly mood strip.",
        tags: ["Wellness", "Journal"],
        prompt:
          "Build a mobile-first mood and gratitude journal with 5 emoji mood buttons, short reflection entry, activity tags (Sleep, Work, Exercise, Friends), a timeline feed, and a weekly mood summary tab.",
      },
    ],
    interviewGuidance:
      "Focus on thumb-friendly daily actions, bottom tab screens (3–4 tabs), and mobile tracking metrics.",
    builderGuidance: `Build a true MOBILE-FIRST progressive web app layout:
- Center the app inside a sleek mobile frame (\`mx-auto max-w-md min-h-screen flex flex-col\`) with a sticky compact top header and a fixed bottom tab navigation bar (3–4 tabs with Lucide icons like Home, Log/Add, Stats, Settings).
- Use large touch targets (min 44px height), rounded-2xl mobile cards, bottom-sheet style add modals, and horizontal category pills.
- Include \`public/manifest.json\` (name, short_name, display: "standalone", theme_color, background_color) and link it in \`src/app/layout.tsx\` metadata (\`manifest: "/manifest.json"\`) so users can install the app to their phone home screen.`,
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
    templates: [
      {
        id: "agent-support-triage",
        title: "Support Triage Agent",
        summary: "Classifies tickets, assigns priority, drafts responses & logs runs.",
        tags: ["Support", "Workflow"],
        prompt:
          "Build an AI Support Triage Agent workspace where users configure routing rules, submit incoming customer tickets, run an automated multi-step triage workflow (Detect Intent -> Score Priority -> Draft Reply), and inspect saved execution logs.",
      },
      {
        id: "agent-competitor-monitor",
        title: "Competitor Monitor Agent",
        summary: "Tracks rival products, runs brief pipelines & stores change alerts.",
        tags: ["Research", "Alerts"],
        prompt:
          "Build a Competitor Intelligence AI Agent studio with a watchlist of competitors, configurable monitoring frequency, a 'Run Research Scan' pipeline that logs multi-step findings, and a searchable archive of executive briefs.",
      },
      {
        id: "agent-content-repurposer",
        title: "Content Repurposing Agent",
        summary: "Turns raw notes into LinkedIn, X & newsletter drafts with approval flow.",
        tags: ["Marketing", "Pipeline"],
        prompt:
          "Build a Content Repurposing AI Agent app where users paste raw notes or URLs, select target channels (LinkedIn, X Thread, Newsletter), run the multi-step drafting workflow, edit outputs, and approve/schedule posts.",
      },
      {
        id: "agent-resume-screener",
        title: "Candidate Screener Agent",
        summary: "Rubric-based resume evaluation, match scorecards & shortlist history.",
        tags: ["Recruiting", "Scoring"],
        prompt:
          "Build a Resume Screener AI Agent workspace with configurable role rubrics (skills & weights), a candidate submission form, an automated scoring run that produces a match percentage and strengths/gaps summary, and a ranked shortlist.",
      },
      {
        id: "agent-lead-researcher",
        title: "Sales Lead Research Agent",
        summary: "Enriches prospect accounts, generates tailored outreach & tracks runs.",
        tags: ["Sales", "Outbound"],
        prompt:
          "Build a Sales Lead Research AI Agent console where users add target accounts, run an enrichment & personalized email generation workflow with step traces, copy outreach drafts, and track lead statuses.",
      },
    ],
    interviewGuidance:
      "Focus on the agent's inputs/triggers, multi-step tools or stages, and how outputs/runs are stored and reviewed.",
    builderGuidance: `Build an interactive AI AGENT WORKSPACE application:
- Store Agents/Workflows, Tool configurations, and Execution Runs (with step-by-step trace logs, status, inputs, outputs, and timestamps) in Prisma SQLite.
- Provide a clean Agent Console UI where users can configure an agent's instructions/tools, trigger a multi-step run via API route, watch step results, inspect saved run history, and toggle active/paused triggers.
- Live AI completions: Your server-side API routes have \`process.env.APPFORGE_AI_PROXY_URL\`, \`process.env.APPFORGE_AI_PROXY_TOKEN\`, and \`process.env.APPFORGE_PROJECT_ID\` pre-configured. Call \`fetch(process.env.APPFORGE_AI_PROXY_URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: \`Bearer \${process.env.APPFORGE_AI_PROXY_TOKEN}\` }, body: JSON.stringify({ projectId: process.env.APPFORGE_PROJECT_ID, system, prompt }) })\` to get real AI output (\`{ text }\`), with a clean deterministic fallback if the proxy is unreachable during offline testing.`,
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
    templates: [
      {
        id: "saas-client-portal",
        title: "B2B Client Onboarding Portal",
        summary: "Sidebar workspace with client milestones, checklists & progress bar.",
        tags: ["B2B", "Portal"],
        prompt:
          "Build a B2B client onboarding SaaS workspace with left sidebar navigation (Overview, Clients, Milestones, Settings), client progress trackers, toggleable onboarding deliverables, status filters, and workspace branding settings.",
      },
      {
        id: "saas-feedback-board",
        title: "Feature Feedback & Roadmap",
        summary: "Upvotable feature requests, Planned/Building/Shipped board & changelog.",
        tags: ["Product", "Upvotes"],
        prompt:
          "Build a micro-SaaS customer feedback and public roadmap app with sidebar tabs (Feature Board, Roadmap, Changelog, Settings), one-click upvoting persisted in SQLite, status progression, and new request submission.",
      },
      {
        id: "saas-consultant-booking",
        title: "Consultant Booking SaaS",
        summary: "Manage services, pricing, availability slots & client bookings.",
        tags: ["Scheduling", "CRM"],
        prompt:
          "Build a consultant booking SaaS app with sidebar views (Overview, Bookings, Services, Settings) where users manage bookable session types, confirm/cancel appointments, and accept new bookings via an inline booking form.",
      },
      {
        id: "saas-helpdesk",
        title: "Team Helpdesk & SLA Desk",
        summary: "Multi-view ticket queue with SLA timers, tags & canned replies.",
        tags: ["Support", "Tickets"],
        prompt:
          "Build a team helpdesk SaaS workspace with sidebar views (Inbox, Open Tickets, Resolved, Settings), priority & SLA badges, ticket detail view with reply notes, status updates, and filterable search.",
      },
      {
        id: "saas-license-manager",
        title: "SaaS Spend & License Tracker",
        summary: "Track company software subscriptions, seats, renewals & monthly spend.",
        tags: ["Ops", "Finance"],
        prompt:
          "Build a SaaS subscription and license management workspace with sidebar views (Overview, Subscriptions, Renewals, Settings) tracking vendor tools, seat counts, monthly cost, upcoming renewal alerts, and add/delete controls.",
      },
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
    templates: [
      {
        id: "dash-personal-finance",
        title: "Personal Finance & Cashflow",
        summary: "Net balance KPIs, income vs expense bar charts & transaction table.",
        tags: ["Finance", "Cashflow"],
        prompt:
          "Build a personal finance and cashflow analytics dashboard with 4 KPI cards (Income, Expenses, Net Savings, Savings Rate), a monthly visual bar chart, category spending breakdown bars, category filter pills, and an Add Transaction form.",
      },
      {
        id: "dash-saas-mrr",
        title: "SaaS MRR & Churn Metrics",
        summary: "MRR, ARR, churn rate & plan-tier revenue charts with live records.",
        tags: ["SaaS", "KPIs"],
        prompt:
          "Build a SaaS revenue analytics dashboard showing MRR, ARR, Active Customers, and Churn Rate KPIs, a 6-month MRR growth bar chart, plan-tier breakdown (Starter/Pro/Enterprise), and a live subscription events table.",
      },
      {
        id: "dash-ecommerce-ops",
        title: "E-Commerce Sales & Inventory",
        summary: "Daily revenue, low-stock alerts, category bars & product CRUD table.",
        tags: ["Retail", "Inventory"],
        prompt:
          "Build an e-commerce sales and inventory dashboard with KPI cards (Revenue, Orders, Avg Order Value, Low Stock Items), category sales bar chart, low-stock alert badges, search/filter, and inline restock/add product controls.",
      },
      {
        id: "dash-marketing-roi",
        title: "Marketing Campaign ROI",
        summary: "Ad spend, leads, ROAS & channel performance comparison charts.",
        tags: ["Marketing", "ROAS"],
        prompt:
          "Build a marketing campaign ROI analytics dashboard with KPI cards (Total Spend, Qualified Leads, Conversion Rate, Avg ROAS), channel comparison bar charts (Search, Social, Email, Referral), status filters, and Add Campaign form.",
      },
      {
        id: "dash-uptime-monitor",
        title: "Service Uptime & Incident Ops",
        summary: "99.9% uptime KPIs, latency bars, service status grid & incident log.",
        tags: ["DevOps", "Status"],
        prompt:
          "Build a DevOps uptime and incident monitoring dashboard with KPI cards (Overall Uptime %, Active Incidents, Avg Latency ms, Monitored Services), latency visual bars, service health cards, and an incident logger with Resolve toggle.",
      },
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
    templates: [
      {
        id: "land-ai-devtools",
        title: "AI Developer Tool Launch",
        summary: "Dark hero, feature grid, monthly/yearly pricing, FAQ & SQLite waitlist.",
        tags: ["Startup", "Waitlist"],
        prompt:
          "Build a sleek dark-mode AI developer platform landing page with sticky nav, bold hero + live waitlist signup saved in SQLite, interactive code feature tabs, monthly/annual pricing toggle, FAQ accordion, and live signup counter.",
      },
      {
        id: "land-wellness-studio",
        title: "Boutique Wellness Studio",
        summary: "Warm editorial hero, weekly class schedule & free trial booking form.",
        tags: ["Local", "Booking"],
        prompt:
          "Build an inviting boutique yoga and wellness studio landing page with hero section, class schedule filter (Yoga, Pilates, Breathwork), membership cards, testimonials, and a database-backed Free Trial Class booking form.",
      },
      {
        id: "land-saas-roi",
        title: "SaaS Launch + ROI Calculator",
        summary: "Interactive savings slider, feature comparison & early-access capture.",
        tags: ["SaaS", "Interactive"],
        prompt:
          "Build a B2B SaaS product launch landing page with a bold hero, an interactive ROI savings calculator slider (team size & hours saved), 3 pricing tiers, customer proof cards, and a working SQLite early-access form.",
      },
      {
        id: "land-design-agency",
        title: "Design Studio Portfolio",
        summary: "Case study showcase, services grid, process steps & project inquiry.",
        tags: ["Agency", "Portfolio"],
        prompt:
          "Build a minimalist product design studio landing page featuring a bold typography hero, filterable case study cards, retainer vs sprint pricing, FAQ, and a live Project Inquiry form saved to SQLite.",
      },
      {
        id: "land-course-cohort",
        title: "Cohort Course & Bootcamp",
        summary: "Curriculum modules accordion, instructor bio & seat reservation form.",
        tags: ["Education", "Cohort"],
        prompt:
          "Build an online AI engineering cohort course landing page with countdown/next-cohort banner, interactive week-by-week curriculum accordion, student outcome stories, pricing options, and a SQLite seat reservation form.",
      },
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
