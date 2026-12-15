import type { AppBuildType } from "@/lib/app-types";

/**
 * Rich, diverse pool of starter prompt ideas per build type (16+ per category).
 * PromptLauncher draws 4 fresh, non-repeating ideas on every visit and shuffle.
 */
export const DYNAMIC_IDEA_POOL: Record<AppBuildType, string[]> = {
  "web-app": [
    "Build a habit tracker with categories, daily streaks, and weekly analytics",
    "Create a freelance invoice & client manager with payment status tracking",
    "Build a team issue tracker with Kanban columns, priorities, and comments",
    "Create a recipe organizer with ingredients, tags, and weekly meal planner",
    "Build a salon & spa appointment booking portal with time slots and service catalog",
    "Create a personal book & reading tracker with progress bars, quotes, and yearly goals",
    "Build a home inventory & warranty manager with room filters and receipt reminders",
    "Create a property & rental maintenance tracker with tenant tickets and status logs",
    "Build a wedding or event RSVP planner with guest seating, meal choices, and budget",
    "Create a pet care & vet schedule app with vaccine logs, weight trends, and reminders",
    "Build a job application tracker with interview stages, salary notes, and follow-up dates",
    "Create a podcast & video bookmark library with timestamp notes and topic collections",
    "Build a neighborhood tool-lending library with availability calendar and borrow history",
    "Create a classroom homework & quiz portal with due dates, grades, and student feedback",
    "Build a travel itinerary planner with day-by-day stops, packing checklists, and expenses",
    "Create a gym class & personal trainer booking web app with waitlists and member passes",
    "Build a coffee tasting & bean journal with brew timers, flavor notes, and ratings",
    "Create a volunteer shift scheduler with open slots, check-ins, and hours leaderboard",
  ],
  "mobile-app": [
    "Build a mobile workout & gym set logger with rest timer and exercise history",
    "Create a mobile daily expense splitter & pocket budget tracker",
    "Build a mobile water & nutrition check-in app with daily goal rings",
    "Create a mobile flashcard study app with spaced repetition decks",
    "Build a mobile mood & gratitude journal with emoji check-ins and weekly insights",
    "Create a mobile Pomodoro focus timer with task streaks and ambient stats",
    "Build a mobile intermittent fasting tracker with live countdown ring and history",
    "Create a mobile grocery & pantry checklist app sorted by supermarket aisle",
    "Build a mobile running & walk pace logger with weekly distance rings and milestones",
    "Create a mobile plant watering & care reminder app with photo notes and schedules",
    "Build a mobile daily vocabulary & language quiz app with XP streaks and review decks",
    "Create a mobile sleep & bedtime routine tracker with quality scores and 7-day trends",
    "Build a mobile subscription & bill reminder wallet with monthly total breakdown",
    "Create a mobile baby feeding, nap, and diaper quick-logger with timeline view",
    "Build a mobile parking spot saver & quick voice/text errand list with tags",
    "Create a mobile guitar & music practice log with BPM metronome and song progress",
  ],
  "ai-agent": [
    "Build an AI customer support copilot that drafts replies and tags ticket urgency",
    "Create an AI meeting notes agent that extracts action items, owners, and deadlines",
    "Build an AI resume reviewer & tailored cover-letter coach with ATS score cards",
    "Create an AI social media content repurposer for LinkedIn, X, and newsletter posts",
    "Build an AI SQL & data analyst agent that explains business metrics in plain English",
    "Create an AI sales cold-email personalizer with tone controls and follow-up sequences",
    "Build an AI legal contract & lease clause explainer that flags risky terms",
    "Create an AI study tutor that turns pasted notes into quizzes and flashcards",
    "Build an AI startup pitch deck critic that scores slides and suggests sharper copy",
    "Create an AI travel concierge that builds custom day-by-day city itineraries",
    "Build an AI product spec & user story generator with acceptance criteria",
    "Create an AI recipe chef that suggests meals from leftover fridge ingredients",
    "Build an AI code review & bug-triage assistant with severity badges and fix plans",
    "Create an AI SEO blog outline & meta-tag optimizer with keyword checklists",
    "Build an AI interview prep coach with role-specific questions and instant feedback",
    "Create an AI personal finance advisor that categorizes spending and spots savings",
  ],
  "saas-app": [
    "Build a multi-tenant client portal SaaS with project milestones, files, and approvals",
    "Create a feedback board & public product roadmap SaaS with user upvoting",
    "Build a B2B sales CRM SaaS with visual deal pipeline, forecast, and activity feed",
    "Create an employee onboarding checklist SaaS with role templates and completion progress",
    "Build a subscription & recurring billing manager SaaS with MRR and churn alerts",
    "Create a helpdesk & ticketing SaaS with SLA timers, canned replies, and agent queues",
    "Build a form builder & lead capture SaaS with submission inbox and CSV export",
    "Create a digital asset & brand kit manager SaaS with approval workflows and tags",
    "Build a time-tracking & agency retainer SaaS with billable hours and client reports",
    "Create a webhook & uptime monitoring SaaS with incident status page and latency charts",
    "Build a team OKR & quarterly goal alignment SaaS with check-in progress rings",
    "Create a changelog & release notes SaaS with categorized updates and subscriber list",
    "Build a course creator & cohort LMS SaaS with modules, lessons, and student progress",
    "Create an affiliate & referral partner portal SaaS with commission tiers and payouts",
    "Build a social post scheduler SaaS with content calendar, drafts, and approval status",
    "Create a vendor & procurement request SaaS with budget approvals and audit trail",
  ],
  dashboard: [
    "Build an e-commerce revenue & cohort analytics dashboard with live KPI cards",
    "Create a SaaS MRR, churn, and subscription funnel executive dashboard",
    "Build a personal net worth & investment portfolio allocation dashboard",
    "Create a marketing campaign attribution & ad spend ROAS dashboard",
    "Build a warehouse inventory & low-stock alert operations dashboard",
    "Create a DevOps server health, latency, and error-rate monitoring dashboard",
    "Build a healthcare clinic patient flow, appointments, and utilization dashboard",
    "Create a logistics fleet delivery tracker and on-time performance dashboard",
    "Build a creator studio dashboard tracking subscribers, sponsorships, and revenue",
    "Create a restaurant daily sales, table turnover, and top-menu items dashboard",
    "Build a solar & home energy consumption dashboard with peak-hour cost charts",
    "Create a support team CSAT, response time, and ticket resolution dashboard",
    "Build a real estate rental portfolio cashflow, occupancy, and ROI dashboard",
    "Create a university admissions funnel and scholarship budget analytics dashboard",
    "Build a nonprofit fundraising campaign, donor retention, and grant tracker dashboard",
    "Create a crypto & multi-currency treasury balance and P&L dashboard",
  ],
  "landing-page": [
    "Create a high-converting AI SaaS product landing page with interactive pricing and waitlist",
    "Build a modern boutique fitness studio landing page with class schedule and free trial signup",
    "Create a mobile fintech app launch page with ROI calculator, features, and FAQ",
    "Build a creative design agency portfolio landing page with case studies and booking form",
    "Create a specialty coffee subscription landing page with roast selector and reviews",
    "Build an online coding bootcamp landing page with syllabus tabs and cohort application",
    "Create a developer API platform landing page with interactive code tabs and tier comparison",
    "Build a luxury eco-resort & retreat landing page with gallery, packages, and inquiry form",
    "Create an indie podcast & newsletter landing page with episode previews and subscribe box",
    "Build a SaaS cybersecurity startup landing page with trust badges, demo request, and FAQ",
    "Create a smart home hardware pre-order landing page with specs, countdown, and reserve CTA",
    "Build a remote coworking & coliving community landing page with destinations and membership",
    "Create a telehealth & wellness clinic landing page with doctor profiles and appointment CTA",
    "Build a B2B logistics & supply-chain platform landing page with savings calculator",
    "Create a conference & summit event landing page with speaker lineup, agenda, and tickets",
    "Build a minimalist personal founder portfolio & newsletter landing page with projects",
  ],
  "game-2d-3d": [
    "Build a neon 2D arcade space shooter with waves, boss fights, power-ups, and leaderboard",
    "Create a 3D Three.js endless runner dodging obstacles with speed boosts and combo score",
    "Build a retro 2D brick-breaker with multi-ball power-ups, lasers, and progressive levels",
    "Create a physics-based 2D slingshot target smasher with destructible blocks and star ratings",
    "Build a 3D Three.js isometric maze & gem collector with smooth camera and timer",
    "Create a cozy 2D tower defense game with upgradeable turrets, waves, and gold economy",
    "Build a fast-paced 2D endless platformer with double-jump, coins, and particle trails",
    "Create a sleek 2D falling-blocks puzzle game with hold piece, combos, and high scores",
    "Build a 3D Three.js orbit & asteroid survival pilot game with shield pickups and HUD",
    "Create a top-down 2D dungeon crawler with enemies, loot chests, health potions, and boss",
    "Build a neon 2D snake arena with turbo boost, shrinking walls, and persistent leaderboard",
    "Create a 2D rhythm & beat-tap arcade game with synthesized WebAudio notes and streaks",
    "Build a 3D Three.js mini-golf course with aim arrow, power meter, and par scorecard",
    "Create a 2D match-3 gem puzzle game with cascading combos, bombs, and level targets",
    "Build a retro 2D asteroid & gravity lander game with fuel gauge and landing pads",
    "Create a 2D memory & speed-reaction cyber arena with escalating rounds and badges",
  ],
};

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Picks `count` fresh ideas for the given build type while avoiding recently shown ideas
 * stored in sessionStorage so every visit or shuffle feels genuinely new.
 */
export function pickDynamicIdeas(
  appType: AppBuildType,
  count = 4,
  exclude: string[] = []
): string[] {
  const pool = DYNAMIC_IDEA_POOL[appType] ?? DYNAMIC_IDEA_POOL["web-app"];
  const storageKey = `appforge:seen-ideas:${appType}`;

  let seen: string[] = [];
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          seen = parsed.filter((x): x is string => typeof x === "string");
        }
      }
    } catch {
      // Ignore storage restrictions
    }
  }

  const excludeSet = new Set([...exclude, ...seen]);
  let candidates = pool.filter((idea) => !excludeSet.has(idea));

  // If we've cycled through almost the whole pool, reset history (still avoiding current visible ones)
  if (candidates.length < count) {
    const currentSet = new Set(exclude);
    candidates = pool.filter((idea) => !currentSet.has(idea));
    seen = [];
  }

  const chosen = shuffleArray(candidates).slice(0, count);

  if (typeof window !== "undefined") {
    try {
      const nextSeen = [...seen, ...chosen].slice(-Math.max(pool.length - count, count));
      window.localStorage.setItem(storageKey, JSON.stringify(nextSeen));
    } catch {
      // Ignore storage restrictions
    }
  }

  return chosen;
}
