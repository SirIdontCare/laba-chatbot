import type { Metadata } from "next";
import { loadSecurityDashboard, type SecurityDashboard } from "../../../lib/security-dashboard";
import { AdminShell, requireAdminPage } from "../admin-shell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Panel: bezpieczeństwo" };

const format = new Intl.DateTimeFormat("pl-PL", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Warsaw" });
const number = (value: number) => value.toLocaleString("pl-PL");
const time = (iso: string) => <time dateTime={iso}>{format.format(new Date(iso))}</time>;

export default async function SecurityPage() {
  // Najpierw zalogowana osoba i ADMIN_EMAILS, dopiero potem odczyt danych kluczem secret.
  const { user, denied } = await requireAdminPage("/admin/security");
  if (!user) return denied;

  let data: SecurityDashboard | null = null;
  try { data = await loadSecurityDashboard(user); } catch { data = null; }

  return <AdminShell user={user} active="/admin/security" title="Bezpieczeństwo">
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
  </AdminShell>;
}
