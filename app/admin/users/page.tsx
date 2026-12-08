import type { Metadata } from "next";
import { loadAdminUsers, type AdminUsers } from "../../../lib/admin-panel";
import { AdminShell, requireAdminPage } from "../admin-shell";
import UsersTable from "./users-table";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Panel: użytkownicy" };

export default async function AdminUsersPage() {
  // Najpierw zalogowana osoba i ADMIN_EMAILS, dopiero potem odczyt kont i użycia.
  const { user, denied } = await requireAdminPage("/admin/users");
  if (!user) return denied;

  let data: AdminUsers | null = null;
  try { data = await loadAdminUsers(user); } catch { data = null; }

  return <AdminShell user={user} active="/admin/users" title="Użytkownicy"
    intro={data && <p className="status">
      Konta z Supabase Auth. Tokeny: api_usage, 7 dni ({data.from} – {data.today}) i dziś (czas polski).
      Zablokowane próby: security_events tej osoby (odrzucone wejścia, limity, brak dostępu), od początku.
      Blokada działa od razu dla wywołań modelu; reszta aplikacji najpóźniej po wygaśnięciu sesji (domyślnie do 1 godziny).
    </p>}>
    {!data ? <p role="alert" className="error">Nie udało się wczytać listy kont. Sprawdź SUPABASE_SECRET_KEY i odśwież stronę.</p> :
      <UsersTable rows={data.rows} conversationsAvailable={data.conversationsAvailable} />}
  </AdminShell>;
}
