import Link from "next/link";
import { redirect } from "next/navigation";
import { loginPath } from "../../lib/redirect-target";
import { currentUser } from "../../lib/supabase-server";
import { listDocuments } from "../../lib/knowledge-base";
import { isAdmin, NO_ACCESS_MESSAGE } from "../../lib/admin";
import { logSecurityEvent, SECURITY_EVENT_KINDS } from "../../lib/security-events";
import UserMenu from "../user-menu";
import UploadForm from "./upload-form";
import DeleteDocumentButton from "./delete-document-button";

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
    <header className="chat-header"><h1>{NO_ACCESS_MESSAGE}</h1><UserMenu account={user.account} /></header>
    <p>Dokumenty do bazy wiedzy może dodawać tylko administrator.</p>
    <Link href="/">Wróć do czatu</Link>
  </main>;
  let documents;
  try { documents = await listDocuments(user); } catch { documents = null; }
  const format = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" });
  return <main className="chat">
    <header className="chat-header"><h1>Baza wiedzy</h1><UserMenu account={user.account} /></header>
    <Link href="/">Wróć do czatu</Link>
    <p>Wklej dokument. Każdy akapit (tekst oddzielony pustą linią) zostanie zapisany jako osobny fragment razem z embeddingiem do wyszukiwania.
      Dokument o tytule, który już jest w bazie, zastąpi poprzednią wersję (zapytam o potwierdzenie).</p>
    <UploadForm />
    <h2>Dokumenty w bazie</h2>
    {documents === null ? <p role="alert" className="error">Nie udało się wczytać listy dokumentów. Odśwież stronę.</p>
      : documents.length === 0 ? <p>Baza wiedzy jest pusta. Dodaj pierwszy dokument powyżej.</p>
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
