import Link from "next/link";
import { DASHBOARD_PERIODS, type AdminDashboard } from "../../../lib/admin-panel";
import { PRICE_CURRENCY, PRICES_CHECKED_AT } from "../../../lib/model-prices";
import DashboardCharts, { type ChartDay } from "./charts";

// Widok przeglądu: przełącznik okresu, kafelki, wykresy i tabela dzień po dniu z gotowych liczb
// (bez odczytu danych). Dane i sprawdzenie administratora zostają w page.tsx.
// Przełącznik to zwykłe linki (?okres=7 / ?okres=30): kafelki i wykresy liczy ten sam odczyt
// na serwerze, więc zawsze pokazują ten sam okres.

const number = (value: number) => value.toLocaleString("pl-PL");
const dayLabel = (day: string) => new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "short", timeZone: "UTC" })
  .format(new Date(`${day}T12:00:00Z`));
const usd = (value: number) => `${value.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: value < 1 ? 4 : 2 })} ${PRICE_CURRENCY === "USD" ? "$" : PRICE_CURRENCY}`;
// Dopełniacz po „z”: „z 1 wywołania”, „z 13 wywołań”.
const callsGenitive = (count: number) => `${number(count)} ${count === 1 ? "wywołania" : "wywołań"}`;

function Tile({ label, value, children, source }: { label: string; value: string; children?: React.ReactNode; source: string }) {
  return <div className="admin-tile">
    <p className="admin-tile-label">{label}</p>
    <p className="admin-tile-value">{value}</p>
    {children}
    <p className="admin-tile-source">{source}</p>
  </div>;
}

export default function DashboardView({ data }: { data: AdminDashboard }) {
  const period = `${dayLabel(data.from)} – ${dayLabel(data.to)} (${data.period} dni, czas polski)`;
  const { totals } = data;
  const chartDays: ChartDay[] = data.days.map((day) => ({ ...day, label: dayLabel(day.day) }));
  const unknownCost = totals.costUnpriced > 0
    ? `Koszt nieznany dla ${number(totals.costUnpriced)} z ${callsGenitive(totals.calls)} (model bez ceny w lib/model-prices.ts).`
    : null;

  return <>
    <nav className="admin-period" aria-label="Okres">
      {DASHBOARD_PERIODS.map((days) => <Link key={days} href={`/admin/dashboard?okres=${days}`}
        aria-current={days === data.period ? "page" : undefined}>{days} dni</Link>)}
    </nav>
    <p className="status">Ostatnie {data.period} dni: {period}. Dzień bez danych liczymy jako zero.</p>

    <section className="admin-tiles" aria-label="Najważniejsze liczby">
      <Tile label="Aktywni użytkownicy" value={number(totals.users)}
        source={`api_usage: różne user_id, ${period}. Nowe konta: Supabase Auth.`}>
        <p className="admin-tile-note">{data.newAccounts === null ? "nowe konta: brak danych" : `nowe konta w tym okresie: ${number(data.newAccounts)}`}</p>
      </Tile>
      <Tile label="Rozmowy" value={totals.conversations === null ? "brak danych" : number(totals.conversations)}
        source={`conversations: wiersze wg created_at, ${period}.`}>
        <p className="admin-tile-note">{totals.conversations === null ? "brak funkcji SQL admin_conversations_per_day w bazie" : "nowe rozmowy (bez treści)"}</p>
      </Tile>
      <Tile label="Tokeny" value={number(totals.tokens)}
        source={`api_usage: input_tokens i output_tokens, ${period}.`}>
        <dl className="admin-tile-split">
          <div><dt><span className="admin-swatch input" aria-hidden="true" />Wejściowe</dt><dd>{number(totals.inputTokens)}</dd></div>
          <div><dt><span className="admin-swatch output" aria-hidden="true" />Wyjściowe</dt><dd>{number(totals.outputTokens)}</dd></div>
        </dl>
        <p className="admin-tile-note">{number(totals.calls)} wywołań modelu</p>
      </Tile>
      <Tile label="Koszty (szacunek)" value={totals.cost === null ? "brak danych" : usd(totals.cost)}
        source={`szacunek: api_usage (tokeny × cena modelu z lib/model-prices.ts, OpenRouter ${PRICES_CHECKED_AT}), bez opłat za wyszukiwanie i obrazy, ${period}.`}>
        {unknownCost && <p className="admin-tile-warning">{unknownCost}{totals.cost !== null && " Kwota obejmuje tylko pozostałe."}</p>}
      </Tile>
    </section>

    <DashboardCharts days={chartDays} currency={PRICE_CURRENCY} />

    <details className="admin-table-view">
      <summary>Tabela dzień po dniu</summary>
      <div className="comparison-scroll"><table className="comparison-table admin-days-table">
        <thead><tr><th>Dzień</th><th>Aktywni użytkownicy</th><th>Rozmowy</th><th>Tokeny wejściowe</th><th>Tokeny wyjściowe</th><th>Wywołania</th><th>Koszt (szacunek)</th></tr></thead>
        <tbody>{data.days.map((day) => <tr key={day.day}>
          <th scope="row">{day.day}</th>
          <td>{number(day.users)}</td>
          <td>{day.conversations === null ? "brak danych" : number(day.conversations)}</td>
          <td>{number(day.inputTokens)}</td>
          <td>{number(day.outputTokens)}</td>
          <td>{number(day.calls)}</td>
          <td>{day.cost === null ? "brak danych" : usd(day.cost)}{day.costUnpriced > 0 &&
            <span className="cell-source">koszt nieznany dla {number(day.costUnpriced)} z {callsGenitive(day.calls)}</span>}</td>
        </tr>)}</tbody>
      </table></div>
    </details>
  </>;
}
