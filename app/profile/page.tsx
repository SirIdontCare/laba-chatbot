import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { loginPath } from "../../lib/redirect-target";
import { currentUser } from "../../lib/supabase-server";
import { loadUserProfile } from "../../lib/user-profile";
import { isAdmin } from "../../lib/admin";
import AppHeader from "../app-header";
import ProfileEditor from "./profile-editor";

export const metadata: Metadata = { title: "Profil" };

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect(loginPath("/profile"));
  const header = <AppHeader account={user.account} isAdmin={isAdmin(user)} active="/profile" title="Profil"
    lead="To, co agent wie o Tobie: imię i preferencje. Agent zapamiętuje je z rozmów, a Ty możesz je tu poprawić albo usunąć." />;
  let profile;
  try { profile = await loadUserProfile(user); }
  catch {
    return <main className="chat">{header}
      <p role="alert" className="error">Nie udało się wczytać profilu. Sprawdź połączenie z internetem i odśwież stronę.</p>
    </main>;
  }
  return <main className="chat">{header}<ProfileEditor profile={profile} /></main>;
}
