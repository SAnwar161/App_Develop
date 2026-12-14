import type { AppBuildType } from "@/lib/app-types";

export interface FollowUpChip {
  label: string;
  prompt: string;
}

export const FOLLOW_UP_CHIPS_BY_TYPE: Record<AppBuildType, FollowUpChip[]> = {
  "web-app": [
    {
      label: "+ User Login",
      prompt:
        "Add working email/password sign-up, sign-in, and sign-out using the built-in src/lib/auth.ts cookie auth helper, with a Demo Account 1-click fill button.",
    },
    {
      label: "+ CSV Export",
      prompt:
        "Add a 1-click Export CSV button on the main view that downloads all current records cleanly.",
    },
    {
      label: "+ Analytics Charts",
      prompt:
        "Add an interactive Recharts analytics panel showing trends, category breakdowns, and summary KPIs.",
    },
    {
      label: "+ Dark/Light Toggle",
      prompt:
        "Add a crisp dark/light theme toggle in the header persisted in localStorage with clean contrast in both modes.",
    },
  ],
  "mobile-app": [
    {
      label: "+ Smooth Bottom Sheet",
      prompt:
        "Upgrade the create/edit forms into animated mobile bottom sheets with haptic-style button feedback and swipe-friendly spacing.",
    },
    {
      label: "+ Offline-Feel Toast & Undo",
      prompt:
        "Add instant optimistic updates with undoable snackbar toasts whenever the user completes or deletes an item.",
    },
    {
      label: "+ Streaks & Progress Ring",
      prompt:
        "Add a prominent animated SVG daily progress ring, streak counter, and weekly activity heatmap on the home tab.",
    },
    {
      label: "+ Profile & Settings Tab",
      prompt:
        "Add a complete Profile & Settings bottom tab with goal customization, dark/light toggle, and demo account login.",
    },
  ],
  "ai-agent": [
    {
      label: "+ Prompt Templates",
      prompt:
        "Add 4 clickable starter prompt presets and a persona selector so users can test the AI agent in 1 click.",
    },
    {
      label: "+ Save & History Sidebar",
      prompt:
        "Persist every AI agent run and conversation thread in Prisma SQLite with a searchable history sidebar and delete button.",
    },
    {
      label: "+ Copy & Export Markdown",
      prompt:
        "Add 1-click Copy Response and Download Markdown Report buttons to every AI agent output.",
    },
    {
      label: "+ Structured Tool Cards",
      prompt:
        "Render AI outputs as rich structured cards with confidence badges, action checklists, and expandable details.",
    },
  ],
  "saas-app": [
    {
      label: "+ Team Auth & Roles",
      prompt:
        "Add email/password authentication using src/lib/auth.ts with a Demo Login button, workspace switcher, and member role badges.",
    },
    {
      label: "+ Billing & Plan Page",
      prompt:
        "Add a sleek Billing & Usage tab with monthly/annual pricing toggle, feature comparison, and usage meter.",
    },
    {
      label: "+ CSV Import / Export",
      prompt:
        "Add 1-click Export CSV and quick search + multi-filter toolbar to the primary workspace table.",
    },
    {
      label: "+ Revenue & KPI Charts",
      prompt:
        "Add an executive Recharts dashboard view with MRR/activity area charts, conversion funnels, and KPI delta pills.",
    },
  ],
  dashboard: [
    {
      label: "+ Date Range Filter",
      prompt:
        "Add an interactive date range selector (7D / 30D / 90D / All) that dynamically recalculates all KPI cards and charts.",
    },
    {
      label: "+ Export CSV Report",
      prompt:
        "Add a 1-click Export CSV report button and printable summary view in the top toolbar.",
    },
    {
      label: "+ Drill-Down Drawer",
      prompt:
        "Clicking any table row or chart item should open a slide-over detail drawer with edit and status controls.",
    },
    {
      label: "+ Live Goal Targets",
      prompt:
        "Add editable target goals with visual progress bars and automated alert badges when metrics fall behind target.",
    },
  ],
  "landing-page": [
    {
      label: "+ Interactive ROI Calculator",
      prompt:
        "Add an interactive pricing or ROI calculator widget with live sliders so visitors can estimate their value.",
    },
    {
      label: "+ Waitlist & Lead Capture",
      prompt:
        "Wire the CTA and waitlist forms to a real Prisma SQLite API route with instant confirmation toast and live signup counter.",
    },
    {
      label: "+ Testimonials & FAQ",
      prompt:
        "Add a customer testimonials carousel with avatars and an animated expandable FAQ accordion section.",
    },
    {
      label: "+ Pricing Toggle",
      prompt:
        "Add a 3-tier pricing section with Monthly / Annual (Save 20%) toggle and highlighted recommended tier.",
    },
  ],
  "game-2d-3d": [
    {
      label: "+ Sound Effects (WebAudio)",
      prompt:
        "Add synthesized Web Audio API sound effects (jump/hit/score/game-over) with a Mute/Unmute toggle button (zero external audio files needed).",
    },
    {
      label: "+ High Score Leaderboard",
      prompt:
        "Persist top 10 player high scores in Prisma SQLite via /api/scores and display a sleek leaderboard modal on Game Over.",
    },
    {
      label: "+ Power-Ups & Combos",
      prompt:
        "Add collectible power-ups, combo score multipliers, particle burst effects, and progressive difficulty levels.",
    },
    {
      label: "+ Mobile Touch Controls",
      prompt:
        "Add responsive on-screen touch / swipe controls so the game plays smoothly on phones and tablets as well as desktop.",
    },
  ],
};
