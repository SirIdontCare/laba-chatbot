import "server-only";
import type { SignedInUser } from "./supabase-server";

// Administratorzy bazy wiedzy: adresy e-mail w zmiennej ADMIN_EMAILS, oddzielone przecinkami.
// Brak zmiennej = nikt nie jest administratorem. E-mail pochodzi ze zweryfikowanego tokenu.
export function adminEmails() {
  return new Set((process.env.ADMIN_EMAILS ?? "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean));
}

export function isAdmin(user: Pick<SignedInUser, "email"> | null) {
  const email = user?.email?.trim().toLowerCase();
  return !!email && adminEmails().has(email);
}

export const NO_ACCESS_MESSAGE = "Brak dostępu";
