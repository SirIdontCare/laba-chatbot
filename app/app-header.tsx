import Link from "next/link";
import type { ReactNode } from "react";
import type { AccountSummary } from "../lib/account";
import ThemeToggle from "./theme-toggle";
import UserMenu from "./user-menu";
import NavScroll from "./nav-scroll";

// Wspólny nagłówek wszystkich stron aplikacji: znak i nazwa produktu (link do czatu), przełącznik
// motywu, konto z wylogowaniem, jedna nawigacja i tytuł strony. Działa w komponentach serwerowych
// i przeglądarkowych (nie czyta danych). Linki „Baza wiedzy” i „Panel” tylko dla administratora;
// o samym dostępie i tak decyduje serwer na każdej z tych stron.

export type AppSection = "/" | "/history" | "/misje" | "/email-triage" | "/dashboard" | "/briefings" | "/profile" | "/upload" | "/admin";

const LINKS: { href: string; section: AppSection; label: string; admin?: boolean }[] = [
  { href: "/", section: "/", label: "Czat" },
  { href: "/history", section: "/history", label: "Historia" },
  { href: "/misje", section: "/misje", label: "Misje" },
  { href: "/email-triage", section: "/email-triage", label: "Triage maili" },
  { href: "/dashboard", section: "/dashboard", label: "Podróże" },
  { href: "/briefings", section: "/briefings", label: "Briefingi" },
  { href: "/profile", section: "/profile", label: "Profil" },
  { href: "/upload", section: "/upload", label: "Baza wiedzy", admin: true },
  { href: "/admin/dashboard", section: "/admin", label: "Panel", admin: true },
];

export default function AppHeader({ account, isAdmin = false, active, eyebrow, title, lead, hideTitle = false,
  actions, onBeforeLogout, onLeavingChange }: {
  // Bez konta (np. strona 404 dla niezalogowanej osoby): sam znak, motyw i link do strony głównej.
  account?: AccountSummary;
  isAdmin?: boolean;
  active?: AppSection;
  eyebrow?: string;
  title: string;
  lead?: ReactNode;
  // Czat potrzebuje miejsca na rozmowę: tytuł zostaje tylko dla czytników ekranu.
  hideTitle?: boolean;
  actions?: ReactNode;
  onBeforeLogout?: () => Promise<void> | void;
  onLeavingChange?: (leaving: boolean) => void;
}) {
  return <header className="app-header">
    <div className="app-header-bar">
      <Link href="/" className="app-brand" aria-label="LABA Super Agent: czat">
        <span className="app-brand-mark" aria-hidden="true">✳</span>
        <span className="app-brand-name">LABA Super Agent</span>
      </Link>
      <div className="app-header-tools">
        <ThemeToggle />
        {account ? <UserMenu account={account} onBeforeLogout={onBeforeLogout} onLeavingChange={onLeavingChange} />
          : <Link href="/" className="button button--secondary button--small">Strona główna</Link>}
      </div>
    </div>
    {account && <nav className="app-nav" aria-label="Główne">
      {LINKS.filter((link) => !link.admin || isAdmin).map((link) =>
        <Link key={link.href} href={link.href} aria-current={link.section === active ? "page" : undefined}>{link.label}</Link>)}
      <NavScroll />
    </nav>}
    <div className={hideTitle ? "page-title sr-only" : "page-title"}>
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {lead && <p className="page-lead">{lead}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  </header>;
}

// Pusty stan: co tu będzie i co zrobić, żeby się pojawiło.
export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <div className="empty-state">
    <p className="empty-state-title">{title}</p>
    <p className="empty-state-hint">{children}</p>
    {action && <div className="empty-state-action">{action}</div>}
  </div>;
}
