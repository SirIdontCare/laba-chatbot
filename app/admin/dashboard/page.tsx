import { loadAdminDashboard, type AdminDashboard } from "../../../lib/admin-panel";
import { AdminShell, requireAdminPage } from "../admin-shell";
import DashboardView from "./dashboard-view";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  // Najpierw zalogowana osoba i ADMIN_EMAILS, dopiero potem jakikolwiek odczyt danych.
  const { user, denied } = await requireAdminPage("/admin/dashboard");
  if (!user) return denied;

  let data: AdminDashboard | null = null;
  try { data = await loadAdminDashboard(user); } catch { data = null; }

  return <AdminShell user={user} active="/admin/dashboard" title="Przegląd">
    {data ? <DashboardView data={data} />
      : <p role="alert" className="error">Nie udało się wczytać danych. Sprawdź SUPABASE_SECRET_KEY i odśwież stronę.</p>}
  </AdminShell>;
}
