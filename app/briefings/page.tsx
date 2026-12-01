import Link from "next/link";
import { redirect } from "next/navigation";
import { loginPath } from "../../lib/redirect-target";
import { currentUser } from "../../lib/supabase-server";
import { BRIEFINGS_PAGE_LIMIT, listRecentBriefings, warsawLabel, type BriefingRow } from "../../lib/briefing";
import UserMenu from "../user-menu";

// Treść jest zwykłym tekstem. Adresy http(s) zamieniamy na linki, wszystko inne zostaje tekstem.
function ContentWithLinks({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return <>{parts.map((part, index) => /^https?:\/\//.test(part)
    ? <a key={index} href={part} target="_blank" rel="noopener noreferrer">{part}</a>
    : part)}</>;
}

const TRIGGERS: Record<string, string> = { cron: "harmonogram", "ręcznie": "ręcznie", webhook: "webhook" };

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
      <header className="chat-header">
        <h1>Briefingi</h1>
        <div className="header-actions"><UserMenu account={user.account} /></div>
      </header>
      <Link href="/">Wróć do czatu</Link>
      <p className="briefing-note">
        Poranne briefingi i reakcje na zdarzenia, wspólne dla wszystkich zalogowanych.
        Najwyżej {BRIEFINGS_PAGE_LIMIT} ostatnich, od najnowszych. Godziny w czasie polskim.
      </p>
      {briefings === null ? (
        <p role="alert">Nie udało się wczytać briefingów. Odśwież stronę.</p>
      ) : briefings.length === 0 ? (
        <p>Nie ma jeszcze żadnych briefingów.</p>
      ) : (
        <ul className="briefing-list">
          {briefings.map((item) => (
            <li key={item.id}>
              <article>
                <header className="briefing-meta">
                  <time dateTime={new Date(item.created_at).toISOString()}>{warsawLabel(item.created_at)}</time>
                  <span className="card-status">{TRIGGERS[item.trigger_type] ?? item.trigger_type}</span>
                  <span className="card-status">{item.status}</span>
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
