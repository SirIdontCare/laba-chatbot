import type { Metadata } from "next";
import { loadAdminDashboard, type AdminDashboard } from "../../../lib/admin-panel";
import { AdminShell, requireAdminPage } from "../admin-shell";
import DashboardView from "./dashboard-view";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Panel: przegląd" };

export default async function AdminDashboardPage({ searchParams }: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // Najpierw zalogowana osoba i ADMIN_EMAILS, dopiero potem jakikolwiek odczyt danych.
  // Osoba spoza listy dostaje „Brak dostępu”, zanim odczytamy parametr okresu albo bazę.
  const { user, denied } = await requireAdminPage("/admin/dashboard");
  if (!user) return denied;

  // ?okres=7 albo ?okres=30; każda inna wartość = 7 (sprawdza dashboardPeriod w lib/admin-panel.ts).
  const { okres } = await searchParams;
  let data: AdminDashboard | null = null;
  try { data = await loadAdminDashboard(user, okres); } catch { data = null; }

  return <AdminShell user={user} active="/admin/dashboard" title="Przegląd">
    {data ? <DashboardView data={data} />
      : <p role="alert" className="error">Nie udało się wczytać danych. Sprawdź SUPABASE_SECRET_KEY i odśwież stronę.</p>}
  </AdminShell>;
}
