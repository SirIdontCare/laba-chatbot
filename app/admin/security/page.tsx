import Link from "next/link";
import { redirect } from "next/navigation";
import { loginPath } from "../../../lib/redirect-target";
import { currentUser } from "../../../lib/supabase-server";
import { isAdmin, NO_ACCESS_MESSAGE } from "../../../lib/admin";
import { logSecurityEvent, SECURITY_EVENT_KINDS } from "../../../lib/security-events";
import { loadSecurityDashboard, type SecurityDashboard } from "../../../lib/security-dashboard";
import UserMenu from "../../user-menu";

export const dynamic = "force-dynamic";

const format = new Intl.DateTimeFormat("pl-PL", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Warsaw" });
const number = (value: number) => value.toLocaleString("pl-PL");
const time = (iso: string) => <time dateTime={iso}>{format.format(new Date(iso))}</time>;

export default async function SecurityPage() {
  // Najpierw zalogowana osoba i ADMIN_EMAILS, dopiero potem odczyt danych kluczem secret.
  const user = await currentUser();
  if (!user) redirect(loginPath("/admin/security"));
  if (!isAdmin(user)) {
    await logSecurityEvent(user, SECURITY_EVENT_KINDS.access, "/admin/security");
    return <main className="chat">
      <header className="chat-header"><h1>{NO_ACCESS_MESSAGE}</h1><UserMenu account={user.account} /></header>
      <p>Panel bezpieczeństwa jest dostępny tylko dla administratora.</p>
      <Link href="/">Wróć do czatu</Link>
    </main>;
  }

  let data: SecurityDashboard | null = null;
  try { data = await loadSecurityDashboard(user); } catch { data = null; }

  return <main className="chat security-panel">
    <header className="chat-header"><h1>Bezpieczeństwo</h1><UserMenu account={user.account} /></header>
    <Link href="/">Wróć do czatu</Link>
    {!data ? <p role="alert" className="error">Nie udało się wczytać danych bezpieczeństwa. Sprawdź SUPABASE_SECRET_KEY i odśwież stronę.</p> : <>
      <p className="status">Dzień {data.day} (czas polski) · dzienny limit {number(data.dailyLimit)} tokenów na osobę.</p>

      <section aria-labelledby="alerts">
        <h2 id="alerts">Alerty: przekroczone limity dziś</h2>
        {data.alerts.length === 0 ? <p>Dziś nikt nie przekroczył limitu.</p> :
          <div className="comparison-scroll"><table className="comparison-table">
            <thead><tr><th>Osoba</th><th>Limit</th><th>Zdarzenia*</th><th>Ostatnio</th></tr></thead>
            <tbody>{data.alerts.map((alert) => <tr key={`${alert.email}-${alert.kind}`}>
              <td>{alert.email}</td><td>{alert.kind}</td><td>{alert.events}</td><td>{time(alert.lastAt)}</td>
            </tr>)}</tbody>
          </table></div>}
        <p className="status">* Przekroczenie limitu zapisujemy najwyżej raz na 10 minut dla jednej osoby i jednego rodzaju limitu.</p>
      </section>

      <section aria-labelledby="top">
        <h2 id="top">Top użytkowników: tokeny zużyte dziś</h2>
        {data.topUsers.length === 0 ? <p>Dziś nie było wywołań modelu.</p> :
          <div className="comparison-scroll"><table className="comparison-table">
            <thead><tr><th>Osoba</th><th>Wywołania</th><th>Tokeny wejściowe</th><th>Tokeny wyjściowe</th><th>Razem</th></tr></thead>
            <tbody>{data.topUsers.map((item) => <tr key={item.email}>
              <td>{item.email}{item.overDaily && <span className="cell-source own-data">limit dzienny wykorzystany</span>}</td>
              <td>{number(item.calls)}</td><td>{number(item.inputTokens)}</td><td>{number(item.outputTokens)}</td><td><strong>{number(item.total)}</strong></td>
            </tr>)}</tbody>
          </table></div>}
      </section>

      <section aria-labelledby="logs">
        <h2 id="logs">Logi: 50 ostatnich zdarzeń</h2>
        {data.events.length === 0 ? <p>Brak zdarzeń.</p> :
          <div className="comparison-scroll"><table className="comparison-table">
            <thead><tr><th>Czas (Warszawa)</th><th>Osoba</th><th>Rodzaj</th><th>Powód</th></tr></thead>
            <tbody>{data.events.map((event) => <tr key={event.id}>
              <td>{time(event.created_at)}</td><td>{event.user_email ?? "—"}</td><td>{event.kind}</td><td>{event.reason}</td>
            </tr>)}</tbody>
          </table></div>}
      </section>
    </>}
  </main>;
}
