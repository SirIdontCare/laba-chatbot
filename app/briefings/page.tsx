import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { loginPath } from "../../lib/redirect-target";
import { currentUser } from "../../lib/supabase-server";
import { BRIEFINGS_PAGE_LIMIT, listRecentBriefings, type BriefingRow } from "../../lib/briefing";
import { isAdmin } from "../../lib/admin";
import AppHeader, { EmptyState } from "../app-header";

export const metadata: Metadata = { title: "Poranne briefingi" };

// Treść jest zwykłym tekstem. Adresy http(s) zamieniamy na linki, wszystko inne zostaje tekstem.
function ContentWithLinks({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return <>{parts.map((part, index) => /^https?:\/\//.test(part)
    ? <a key={index} href={part} target="_blank" rel="noopener noreferrer">{part}</a>
    : part)}</>;
}

const dateLabel = new Intl.DateTimeFormat("pl-PL", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Warsaw" });

const TRIGGERS: Record<string, string> = { cron: "codziennie rano", "ręcznie": "uruchomiony ręcznie", webhook: "po zdarzeniu" };
// Stan briefingu po ludzku: „ok” = wszystkie źródła odpowiedziały, „częściowy” = części brakuje.
const STATUSES: Record<string, { label: string; tone?: "is-warning" | "is-error" }> = {
  ok: { label: "kompletny" }, "częściowy": { label: "niepełny: część źródeł nie odpowiedziała", tone: "is-warning" },
  "błąd": { label: "nie udało się przygotować", tone: "is-error" },
};

export default async function BriefingsPage() {
  // Najpierw zweryfikowana osoba; dopiero potem serwer czyta wspólne raporty kluczem secret.
  const user = await currentUser();
  if (!user) redirect(loginPath("/briefings"));

  let briefings: BriefingRow[] | null = null;
  try {
    briefings = await listRecentBriefings(user);
  } catch {
    briefings = null;
  }

  return (
    <main className="chat">
      <AppHeader account={user.account} isAdmin={isAdmin(user)} active="/briefings" eyebrow="CO NOWEGO RANO" title="Poranne briefingi"
        lead={<>Krótkie podsumowanie dnia, które agent przygotowuje codziennie rano, oraz reakcje na zdarzenia. Wspólne dla wszystkich
          zalogowanych. Najwyżej {BRIEFINGS_PAGE_LIMIT} ostatnich, od najnowszych; godziny w czasie polskim.</>} />
      {briefings === null ? (
        <p role="alert" className="error">Nie udało się wczytać briefingów. Sprawdź połączenie z internetem i odśwież stronę.</p>
      ) : briefings.length === 0 ? (
        <EmptyState title="Nie ma jeszcze żadnego briefingu">
          Pierwszy briefing pojawi się tutaj jutro rano, gdy agent przygotuje go automatycznie. Nic nie musisz robić.
        </EmptyState>
      ) : (
        <ul className="briefing-list">
          {briefings.map((item) => (
            <li key={item.id}>
              <article>
                <header className="briefing-meta">
                  <time dateTime={new Date(item.created_at).toISOString()}>{dateLabel.format(new Date(item.created_at))}</time>
                  <span className="card-status">{TRIGGERS[item.trigger_type] ?? item.trigger_type}</span>
                  <span className={`card-status ${STATUSES[item.status]?.tone ?? ""}`}>{STATUSES[item.status]?.label ?? item.status}</span>
                </header>
                <div className="briefing-content"><ContentWithLinks text={item.content} /></div>
              </article>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
