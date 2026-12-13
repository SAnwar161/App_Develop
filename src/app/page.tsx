import { TopNav } from "@/components/TopNav";
import { HomeStudio } from "@/components/HomeStudio";
import { getProviderStatus } from "@/lib/ai/models";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export default function HomePage() {
  const ai = getProviderStatus();
  const hasSupabase = isSupabaseConfigured();
  const hasE2B = Boolean(process.env.E2B_API_KEY);
  const hasVercel = Boolean(process.env.VERCEL_API_TOKEN);

  const stackBadges = [
    { label: "Gemini", active: ai.hasGemini },
    {
      label: ai.secondaryKind === "groq" ? "Groq" : "Grok",
      active: ai.hasGrok,
    },
    { label: "Supabase", active: hasSupabase },
    { label: "E2B Sandbox", active: hasE2B },
    { label: "Vercel Deploy", active: hasVercel },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <TopNav />
      <HomeStudio stackBadges={stackBadges} />
    </div>
  );
}
