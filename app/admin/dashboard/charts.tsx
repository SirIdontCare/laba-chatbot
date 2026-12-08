"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Wykresy dzień po dniu (Recharts działa w przeglądarce). Dostaje wyłącznie gotowe liczby
// policzone na serwerze; nie łączy się z bazą i nie zna żadnego klucza.
// Jeden wykres = jedna miara (bez dwóch osi). Dzień bez danych = 0; null = „brak danych”.
// Tokeny: słupek dzielony na wejściowe i wyjściowe (dwie serie, legenda pod wykresem).

export type ChartDay = {
  day: string;
  label: string;
  users: number;
  conversations: number | null;
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  cost: number | null;
};

type Key = "users" | "conversations" | "inputTokens" | "outputTokens" | "cost";
type Series = { key: Key; name: string; color: string };

const integer = (value: number) => value.toLocaleString("pl-PL");

function MetricChart({ title, series, days, format }: {
  title: string; series: Series[]; days: ChartDay[]; format: (value: number) => string;
}) {
  const stacked = series.length > 1;
  const empty = days.every((day) => series.every((item) => day[item.key] === null));
  // Dzień bez danych to 0 (słupek zerowy); null to „brak danych” i mówimy o tym wprost pod wykresem.
  const missing = days.filter((day) => series.some((item) => day[item.key] === null)).map((day) => day.label);
  // Przy 30 dniach podpisujemy co kilka dni, żeby etykiety się nie nakładały.
  const interval = days.length > 10 ? Math.ceil(days.length / 8) - 1 : 0;
  return <figure className="admin-chart">
    <figcaption>{title}</figcaption>
    {empty ? <p className="admin-chart-empty">brak danych</p> :
      <div className={stacked ? "admin-chart-plot with-legend" : "admin-chart-plot"}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={days} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap={days.length > 10 ? "14%" : "22%"}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--line)" }}
              tick={{ fill: "var(--muted)", fontSize: 12 }} interval={interval} />
            <YAxis allowDecimals={series[0]!.key === "cost"} tickLine={false} axisLine={false} width={series[0]!.key === "cost" ? 64 : 52}
              tick={{ fill: "var(--muted)", fontSize: 12 }} tickFormatter={(value: number) => format(value)} />
            <Tooltip separator=": " cursor={{ fill: "var(--accent-soft)" }}
              contentStyle={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 10, color: "var(--ink)" }}
              labelStyle={{ color: "var(--ink)", fontWeight: 600 }} itemStyle={{ color: "var(--ink)" }}
              formatter={(value, name) => [typeof value === "number" ? format(value) : "brak danych", name]} />
            {stacked && <Legend verticalAlign="bottom" height={28} iconType="square" iconSize={10}
              formatter={(value) => <span style={{ color: "var(--ink)", fontSize: 13 }}>{value}</span>} />}
            {series.map((item, index) => <Bar key={item.key} dataKey={item.key} name={item.name} fill={item.color}
              stackId={stacked ? "stack" : undefined} maxBarSize={44} isAnimationActive={false}
              // Odstęp 2 px w kolorze tła między częściami słupka; zaokrąglony tylko koniec przy danych.
              stroke={stacked ? "var(--surface)" : undefined} strokeWidth={stacked ? 2 : 0}
              radius={index === series.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>}
    {!empty && missing.length > 0 && <p className="admin-chart-missing">Brak danych: {missing.join(", ")}</p>}
  </figure>;
}

export default function DashboardCharts({ days, currency }: { days: ChartDay[]; currency: string }) {
  const money = (value: number) => `${value.toLocaleString("pl-PL", { maximumFractionDigits: value > 0 && value < 1 ? 4 : 2 })} ${currency === "USD" ? "$" : currency}`;
  return <section className="admin-charts" aria-label="Wykresy dzień po dniu">
    <MetricChart title="Aktywni użytkownicy" days={days} format={integer}
      series={[{ key: "users", name: "Aktywni użytkownicy", color: "var(--chart)" }]} />
    <MetricChart title="Rozmowy" days={days} format={integer}
      series={[{ key: "conversations", name: "Rozmowy", color: "var(--chart)" }]} />
    <MetricChart title="Tokeny" days={days} format={integer} series={[
      { key: "inputTokens", name: "Wejściowe", color: "var(--chart)" },
      { key: "outputTokens", name: "Wyjściowe", color: "var(--chart-2)" },
    ]} />
    <MetricChart title="Koszty (szacunek)" days={days} format={money}
      series={[{ key: "cost", name: "Koszt (szacunek)", color: "var(--chart)" }]} />
  </section>;
}
