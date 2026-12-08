import { redirect } from "next/navigation";

// /admin → przegląd. Dostęp sprawdza strona docelowa (requireAdminPage).
export default function AdminIndex() {
  redirect("/admin/dashboard");
}
