import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function getAdminAccess(): Promise<{
  isAdmin: boolean;
  userEmail: string | null;
  userId: string | null;
}> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { isAdmin: false, userEmail: null, userId: null };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user || !user.email) {
    return { isAdmin: false, userEmail: null, userId: null };
  }

  const email = user.email.toLowerCase();
  const configured = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (configured.length > 0) {
    return {
      isAdmin: configured.includes(email),
      userEmail: user.email,
      userId: user.id,
    };
  }

  // Default fallback when ADMIN_EMAILS isn't explicitly set:
  // grant admin access to the platform owner (first created profile in Supabase).
  const admin = createAdminSupabaseClient();
  if (!admin) {
    return { isAdmin: false, userEmail: user.email, userId: user.id };
  }

  const { data: firstProfile } = await admin
    .from("profiles")
    .select("id")
    .order("created_at", { ascending: true })
    .limit(1)
    .single();

  return {
    isAdmin: firstProfile?.id === user.id,
    userEmail: user.email,
    userId: user.id,
  };
}
