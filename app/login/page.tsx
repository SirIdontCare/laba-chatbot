import { redirect } from "next/navigation";
import { currentUser } from "../../lib/supabase-server";
import { supabaseAuthConfig } from "../../lib/supabase-config";
import { safeNextPath } from "../../lib/redirect-target";
import { loginErrorMessage } from "../../lib/auth-messages";
import AuthForm from "./auth-form";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Logowanie" };

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ error?: string; next?: string | string[]; mode?: string | string[] }>;
}) {
  const params = await searchParams;
  // Tylko ścieżki wewnątrz aplikacji; wszystko inne kończy się powrotem na czat.
  const next = safeNextPath(params.next);
  if (await currentUser()) redirect(next ?? "/");
  // ?mode=signup (przycisk „Zacznij za darmo” na stronie powitalnej) otwiera od razu zakładkę rejestracji.
  return <AuthForm configured={Boolean(supabaseAuthConfig())} initialError={loginErrorMessage(params.error)} next={next}
    initialMode={params.mode === "signup" ? "signup" : "login"} />;
}
