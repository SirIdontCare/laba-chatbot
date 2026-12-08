import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { loginPath } from "../../lib/redirect-target";
import { currentUser, type SignedInUser } from "../../lib/supabase-server";
import { isAdmin, NO_ACCESS_MESSAGE } from "../../lib/admin";
import { logSecurityEvent, SECURITY_EVENT_KINDS } from "../../lib/security-events";
import AppHeader, { EmptyState } from "../app-header";

// Wspólna rama panelu administratora: nazwa produktu, menu i wylogowanie.
// Nazwa i znak jak na stronie powitalnej (app/landing.tsx): „✳ LABA Super Agent”.

export const ADMIN_PAGES = [
  { href: "/admin/dashboard", label: "Przegląd" },
  { href: "/admin/users", label: "Użytkownicy" },
  { href: "/admin/security", label: "Bezpieczeństwo" },
] as const;
export type AdminPath = (typeof ADMIN_PAGES)[number]["href"];

// Każda strona panelu woła to na początku. Niezalogowany → logowanie (z powrotem na tę stronę).
// Zalogowany spoza ADMIN_EMAILS → „Brak dostępu” i wpis w security_events; serwer nie czyta
// wtedy żadnych danych panelu, bo strona kończy się przed ich odczytem.
export async function requireAdminPage(path: AdminPath): Promise<{ user: SignedInUser; denied?: undefined } | { user?: undefined; denied: ReactNode }> {
  const user = await currentUser();
  if (!user) redirect(loginPath(path));
  if (!isAdmin(user)) {
    await logSecurityEvent(user, SECURITY_EVENT_KINDS.access, path);
    return {
      denied: <main className="chat">
        <AppHeader account={user.account} title={NO_ACCESS_MESSAGE} />
        <EmptyState title="Ta strona jest tylko dla administratora" action={<Link className="button" href="/">Wróć do czatu</Link>}>
          Panel administratora widzą wyłącznie osoby z listy administratorów. Jeśli potrzebujesz dostępu, napisz do osoby, która prowadzi aplikację.
        </EmptyState>
      </main>,
    };
  }
  return { user };
}

export function AdminShell({ user, active, title, intro, children }: {
  user: SignedInUser; active: AdminPath; title: string; intro?: ReactNode; children: ReactNode;
}) {
  return <main className="chat admin-panel">
    <AppHeader account={user.account} isAdmin active="/admin" eyebrow="PANEL ADMINISTRATORA" title={title} />
    <nav className="admin-nav" aria-label="Panel administratora">
      {ADMIN_PAGES.map((page) => <Link key={page.href} href={page.href} aria-current={page.href === active ? "page" : undefined}>{page.label}</Link>)}
    </nav>
    {intro}
    {children}
  </main>;
}
