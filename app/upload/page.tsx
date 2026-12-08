import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { loginPath } from "../../lib/redirect-target";
import { currentUser } from "../../lib/supabase-server";
import { listDocuments } from "../../lib/knowledge-base";
import { isAdmin, NO_ACCESS_MESSAGE } from "../../lib/admin";
import { logSecurityEvent, SECURITY_EVENT_KINDS } from "../../lib/security-events";
import AppHeader, { EmptyState } from "../app-header";
import UploadForm from "./upload-form";
import DeleteDocumentButton from "./delete-document-button";

export const metadata: Metadata = { title: "Baza wiedzy" };

function fragmentWord(count: number) {
  if (count === 1) return "fragment";
  const last = count % 10, lastTwo = count % 100;
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? "fragmenty" : "fragmentów";
}

export default async function UploadPage() {
  // Lista dokumentów dopiero po weryfikacji użytkownika.
  const user = await currentUser();
  if (!user) redirect(loginPath("/upload"));
  // Dokumenty dodaje tylko administrator (ADMIN_EMAILS). Pozostali nie widzą formularza ani listy.
  if (!isAdmin(user)) await logSecurityEvent(user, SECURITY_EVENT_KINDS.access, "/upload");
  if (!isAdmin(user)) return <main className="chat">
    <AppHeader account={user.account} title={NO_ACCESS_MESSAGE} />
    <EmptyState title="Ta strona jest tylko dla administratora" action={<a className="button" href="/">Wróć do czatu</a>}>
      Dokumenty do bazy wiedzy może dodawać tylko administrator. Jeśli potrzebujesz dostępu, napisz do osoby, która prowadzi aplikację.
    </EmptyState>
  </main>;
  let documents;
  try { documents = await listDocuments(user); } catch { documents = null; }
  const format = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" });
  return <main className="chat">
    <AppHeader account={user.account} isAdmin active="/upload" title="Baza wiedzy"
      lead={<>Wklej dokument, a agent zacznie z niego korzystać w czacie. Każdy akapit (tekst oddzielony pustą linią) zapisze się
        jako osobny fragment, który agent potrafi przeszukać. Dokument o tytule, który już jest w bazie, zastąpi poprzednią wersję
        (zapytam o potwierdzenie).</>} />
    <section aria-labelledby="add-document"><h2 id="add-document">Dodaj dokument</h2><UploadForm /></section>
    <h2>Dokumenty w bazie</h2>
    {documents === null ? <p role="alert" className="error">Nie udało się wczytać listy dokumentów. Sprawdź połączenie z internetem i odśwież stronę.</p>
      : documents.length === 0 ? <EmptyState title="Baza wiedzy jest pusta">
        Dodaj pierwszy dokument w formularzu powyżej, np. cennik, regulamin albo opis oferty. Agent zacytuje go w odpowiedziach.
      </EmptyState>
      : <ul className="history-list document-list">
        {documents.map(doc => <li key={doc.id}>
          <div>
            <strong>{doc.title}</strong>
            <span>Wersja z <time dateTime={doc.created_at}>{format.format(new Date(doc.created_at))}</time> · {doc.chunks} {fragmentWord(doc.chunks)}</span>
          </div>
          <DeleteDocumentButton documentId={doc.id} title={doc.title} />
        </li>)}
      </ul>}
  </main>;
}
