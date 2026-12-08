import { DASHBOARD_DAYS, type AdminDashboard } from "../../../lib/admin-panel";
import { PRICE_CURRENCY, PRICES_CHECKED_AT } from "../../../lib/model-prices";
import DashboardCharts, { type ChartDay } from "./charts";

// Widok przeglądu: kafelki, wykresy i tabela dzień po dniu z gotowych liczb (bez odczytu danych).
// Dane i sprawdzenie administratora zostają w page.tsx.

const number = (value: number) => value.toLocaleString("pl-PL");
const dayLabel = (day: string) => new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", timeZone: "UTC" })
  .format(new Date(`${day}T12:00:00Z`));
const usd = (value: number) => `${value.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: value < 1 ? 4 : 2 })} ${PRICE_CURRENCY === "USD" ? "$" : PRICE_CURRENCY}`;

function Tile({ label, value, note, source }: { label: string; value: string; note?: string; source: string }) {
  return <div className="admin-tile">
    <p className="admin-tile-label">{label}</p>
    <p className="admin-tile-value">{value}</p>
    {note && <p className="admin-tile-note">{note}</p>}
    <p className="admin-tile-source">{source}</p>
  </div>;
}

export default function DashboardView({ data }: { data: AdminDashboard }) {
  const period = `${dayLabel(data.from)} – ${dayLabel(data.to)} (${DASHBOARD_DAYS} dni, czas polski)`;
  const { totals } = data;
  const chartDays: ChartDay[] = data.days.map((day) => ({ ...day, label: dayLabel(day.day) }));
  const costValue = totals.cost === null ? "brak danych" : usd(totals.cost);
  const costNote = totals.cost === null
    ? `${number(totals.costUnpriced)} wywołań z modelem bez ceny w lib/model-prices.ts`
    : totals.costUnpriced ? `bez ${number(totals.costUnpriced)} wywołań, których nie da się wycenić` : undefined;

  return <>
    <p className="status">Ostatnie 7 dni: {period}. Dzień bez danych liczymy jako zero.</p>
    <section className="admin-tiles" aria-label="Najważniejsze liczby">
      <Tile label="Aktywni użytkownicy" value={number(totals.users)}
        note={data.newAccounts === null ? "nowe konta: brak danych" : `nowe konta w tym okresie: ${number(data.newAccounts)}`}
        source={`api_usage: różne user_id, ${period}. Nowe konta: Supabase Auth.`} />
      <Tile label="Rozmowy" value={totals.conversations === null ? "brak danych" : number(totals.conversations)}
        note={totals.conversations === null ? "brak funkcji SQL admin_conversations_per_day w bazie" : "nowe rozmowy (bez treści)"}
        source={`conversations: wiersze wg created_at, ${period}.`} />
      <Tile label="Tokeny" value={number(totals.tokens)}
        note={`wejście ${number(totals.inputTokens)} · wyjście ${number(totals.outputTokens)} · ${number(totals.calls)} wywołań`}
        source={`api_usage: input_tokens + output_tokens, ${period}.`} />
      <Tile label="Koszty (szacunek)" value={costValue} note={costNote}
        source={`szacunek: api_usage (tokeny × cena modelu z lib/model-prices.ts, OpenRouter ${PRICES_CHECKED_AT}), bez opłat za wyszukiwanie i obrazy, ${period}.`} />
    </section>

    <DashboardCharts days={chartDays} currency={PRICE_CURRENCY} />

    <details className="admin-table-view">
      <summary>Tabela dzień po dniu</summary>
      <div className="comparison-scroll"><table className="comparison-table">
        <thead><tr><th>Dzień</th><th>Aktywni użytkownicy</th><th>Rozmowy</th><th>Tokeny</th><th>Koszt (szacunek)</th></tr></thead>
        <tbody>{data.days.map((day) => <tr key={day.day}>
          <th scope="row">{day.day}</th>
          <td>{number(day.users)}</td>
          <td>{day.conversations === null ? "brak danych" : number(day.conversations)}</td>
          <td>{number(day.tokens)}</td>
          <td>{day.cost === null ? "brak danych" : usd(day.cost)}{day.cost !== null && day.costUnpriced > 0 &&
            <span className="cell-source">bez {day.costUnpriced} wywołań bez ceny</span>}</td>
        </tr>)}</tbody>
      </table></div>
    </details>
  </>;
}
