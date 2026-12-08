"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminUserRow } from "../../../lib/admin-panel";

// Tabela kont w przeglądarce: wyszukiwanie po e-mailu, sortowanie i przyciski blokady.
// Dane przychodzą z serwera po sprawdzeniu ADMIN_EMAILS. Przycisk wysyła tylko identyfikator
// konta i rodzaj akcji; serwer (/api/admin/users) sam sprawdza administratora, konto i ADMIN_EMAILS.

type SortKey = "tokens7d" | "tokensToday" | "blockedAttempts" | "conversations" | "createdAt" | "lastSignInAt" | "email";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "tokens7d", label: "Tokeny 7 dni (najwięcej)" },
  { key: "tokensToday", label: "Tokeny dziś (najwięcej)" },
  { key: "blockedAttempts", label: "Zablokowane próby (najwięcej)" },
  { key: "conversations", label: "Rozmowy (najwięcej)" },
  { key: "lastSignInAt", label: "Ostatnie logowanie (najnowsze)" },
  { key: "createdAt", label: "Data założenia (najnowsze)" },
  { key: "email", label: "E-mail (A–Z)" },
];

const format = new Intl.DateTimeFormat("pl-PL", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Warsaw" });
const time = (iso: string | null) => iso ? <time dateTime={iso}>{format.format(new Date(iso))}</time> : <span className="admin-muted">nigdy</span>;
const number = (value: number) => value.toLocaleString("pl-PL");

function compare(key: SortKey, a: AdminUserRow, b: AdminUserRow) {
  if (key === "email") return (a.email ?? "").localeCompare(b.email ?? "", "pl");
  if (key === "createdAt" || key === "lastSignInAt") return (Date.parse(b[key] ?? "") || 0) - (Date.parse(a[key] ?? "") || 0);
  return (b[key] ?? -1) - (a[key] ?? -1);
}

export default function UsersTable({ rows, conversationsAvailable }: { rows: AdminUserRow[]; conversationsAvailable: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("tokens7d");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => !needle || (row.email ?? "").toLowerCase().includes(needle))
      .sort((a, b) => compare(sort, a, b) || (a.email ?? "").localeCompare(b.email ?? "", "pl"));
  }, [rows, query, sort]);

  async function change(row: AdminUserRow) {
    const block = !row.blocked;
    const who = row.email ?? row.id;
    const question = block
      ? `Zablokować konto ${who}? Ta osoba nie zaloguje się ponownie, a zapytania do modelu zostaną odrzucone od razu.`
      : `Odblokować konto ${who}?`;
    if (!window.confirm(question)) return;
    setBusy(row.id);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: row.id, action: block ? "block" : "unblock" }),
      });
      if (response.status === 401) { window.location.replace("/login?next=%2Fadmin%2Fusers"); return; }
      const body = await response.json().catch(() => null);
      const text = typeof body?.message === "string" ? body.message : typeof body?.error === "string" ? body.error : "";
      if (!response.ok) { setNotice({ error: true, text: text || "Nie udało się zmienić stanu konta." }); return; }
      setNotice({ error: body?.logged === false, text: text || (block ? "Konto zablokowane." : "Konto odblokowane.") });
      router.refresh();
    } catch {
      setNotice({ error: true, text: "Nie udało się połączyć z serwerem. Spróbuj ponownie." });
    } finally {
      setBusy(null);
    }
  }

  return <section aria-labelledby="accounts">
    <h2 id="accounts" className="admin-sr-only">Konta</h2>
    <div className="admin-filters">
      <label>Szukaj po e-mailu
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="np. jan@" autoComplete="off" />
      </label>
      <label>Sortuj
        <select value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>
          {SORTS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
        </select>
      </label>
      <p className="status" aria-live="polite">{visible.length} z {rows.length} kont</p>
    </div>
    {notice && <p role={notice.error ? "alert" : "status"} className={notice.error ? "error" : "admin-notice"}>{notice.text}</p>}
    <div className="comparison-scroll"><table className="comparison-table admin-users-table">
      <thead><tr>
        <th>E-mail</th><th>Założone</th><th>Ostatnie logowanie</th><th>Rozmowy</th>
        <th>Tokeny 7 dni</th><th>Tokeny dziś</th><th>Zablokowane próby</th><th>Stan</th><th>Akcja</th>
      </tr></thead>
      <tbody>{visible.length === 0 ? <tr><td colSpan={9}>Brak kont pasujących do wyszukiwania.</td></tr> :
        visible.map((row) => <tr key={row.id}>
          <th scope="row">{row.email ?? <span className="admin-muted">bez e-maila</span>}
            {row.protectedAccount && <span className="cell-source">administrator lub Twoje konto</span>}</th>
          <td>{time(row.createdAt)}</td>
          <td>{time(row.lastSignInAt)}</td>
          <td>{row.conversations === null ? <span className="admin-muted">brak danych</span> : number(row.conversations)}</td>
          <td>{number(row.tokens7d)}</td>
          <td>{number(row.tokensToday)}</td>
          <td>{number(row.blockedAttempts)}</td>
          <td><span className={row.blocked ? "admin-state blocked" : "admin-state active"}>{row.blocked ? "zablokowane" : "aktywne"}</span></td>
          <td>{row.blocked || !row.protectedAccount
            ? <button type="button" className="secondary-button" onClick={() => change(row)} disabled={busy !== null}
              aria-label={`${row.blocked ? "Odblokuj" : "Zablokuj"} konto ${row.email ?? row.id}`}>
              {busy === row.id ? "Zapisuję…" : row.blocked ? "Odblokuj" : "Zablokuj"}</button>
            : <span className="admin-muted">—</span>}</td>
        </tr>)}</tbody>
    </table></div>
    {!conversationsAvailable && <p className="status">Liczba rozmów: brak danych, dopóki w Supabase nie ma funkcji SQL z supabase/baza.sql (admin_conversations_per_user).</p>}
  </section>;
}
