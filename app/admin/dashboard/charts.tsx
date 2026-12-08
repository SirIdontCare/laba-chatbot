"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Wykresy dzień po dniu (Recharts działa w przeglądarce). Dostaje wyłącznie gotowe liczby
// policzone na serwerze; nie łączy się z bazą i nie zna żadnego klucza.
// Jeden wykres = jedna miara (bez dwóch osi). Dzień bez danych = 0; null = „brak danych”.

export type ChartDay = {
  day: string;
  label: string;
  users: number;
  conversations: number | null;
  tokens: number;
  cost: number | null;
};

type Metric = "users" | "conversations" | "tokens" | "cost";

const integer = (value: number) => value.toLocaleString("pl-PL");

function MetricChart({ title, metric, days, format }: {
  title: string; metric: Metric; days: ChartDay[]; format: (value: number) => string;
}) {
  const empty = days.every((day) => day[metric] === null);
  // Dzień bez danych to 0 (słupek zerowy); null to „brak danych” i mówimy o tym wprost pod wykresem.
  const missing = days.filter((day) => day[metric] === null).map((day) => day.label);
  return <figure className="admin-chart">
    <figcaption>{title}</figcaption>
    {empty ? <p className="admin-chart-empty">brak danych</p> :
      <div className="admin-chart-plot">
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={days} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="0" />
            <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--line)" }}
              tick={{ fill: "var(--muted)", fontSize: 12 }} interval={0} />
            <YAxis allowDecimals={metric === "cost"} tickLine={false} axisLine={false} width={metric === "cost" ? 64 : 48}
              tick={{ fill: "var(--muted)", fontSize: 12 }} tickFormatter={(value: number) => format(value)} />
            <Tooltip cursor={{ fill: "var(--accent-soft)" }}
              contentStyle={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 10, color: "var(--ink)" }}
              labelStyle={{ color: "var(--ink)", fontWeight: 600 }} itemStyle={{ color: "var(--ink)" }}
              formatter={(value) => [typeof value === "number" ? format(value) : "brak danych", title]} />
            <Bar dataKey={metric} name={title} fill="var(--chart)" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>}
    {!empty && missing.length > 0 && <p className="admin-chart-missing">Brak danych: {missing.join(", ")}</p>}
  </figure>;
}

export default function DashboardCharts({ days, currency }: { days: ChartDay[]; currency: string }) {
  const money = (value: number) => `${value.toLocaleString("pl-PL", { maximumFractionDigits: value > 0 && value < 1 ? 4 : 2 })} ${currency === "USD" ? "$" : currency}`;
  return <section className="admin-charts" aria-label="Wykresy dzień po dniu">
    <MetricChart title="Aktywni użytkownicy" metric="users" days={days} format={integer} />
    <MetricChart title="Rozmowy" metric="conversations" days={days} format={integer} />
    <MetricChart title="Tokeny" metric="tokens" days={days} format={integer} />
    <MetricChart title="Koszty (szacunek)" metric="cost" days={days} format={money} />
  </section>;
}
