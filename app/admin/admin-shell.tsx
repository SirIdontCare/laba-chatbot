import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { loginPath } from "../../lib/redirect-target";
import { currentUser, type SignedInUser } from "../../lib/supabase-server";
import { isAdmin, NO_ACCESS_MESSAGE } from "../../lib/admin";
import { logSecurityEvent, SECURITY_EVENT_KINDS } from "../../lib/security-events";
import UserMenu from "../user-menu";
import ThemeToggle from "../theme-toggle";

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
        <header className="chat-header"><h1>{NO_ACCESS_MESSAGE}</h1><UserMenu account={user.account} /></header>
        <p>Panel administratora jest dostępny tylko dla administratora.</p>
        <Link href="/">Wróć do czatu</Link>
      </main>,
    };
  }
  return { user };
}

export function AdminShell({ user, active, title, intro, children }: {
  user: SignedInUser; active: AdminPath; title: string; intro?: ReactNode; children: ReactNode;
}) {
  return <main className="chat admin-panel">
    <header className="chat-header">
      <Link href="/" className="admin-brand">
        <span className="admin-brand-mark" aria-hidden="true">✳</span>
        <span>LABA Super Agent <span className="admin-brand-label">Panel</span></span>
      </Link>
      <div className="header-actions"><ThemeToggle /><UserMenu account={user.account} /></div>
    </header>
    <nav className="admin-nav" aria-label="Panel administratora">
      {ADMIN_PAGES.map((page) => <Link key={page.href} href={page.href} aria-current={page.href === active ? "page" : undefined}>{page.label}</Link>)}
      <Link href="/" className="admin-nav-back">Czat</Link>
    </nav>
    <h1 className="admin-title">{title}</h1>
    {intro}
    {children}
  </main>;
}
