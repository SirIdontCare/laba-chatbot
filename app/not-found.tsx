import Link from "next/link";
import AppHeader, { EmptyState } from "./app-header";

// Wspólna strona 404: nieistniejący adres albo rozmowa innej osoby. Bez żadnych danych.
export default function NotFound() {
  return (
    <main className="chat">
      <AppHeader title="Nie znaleziono strony" />
      <EmptyState title="Tej strony albo rozmowy tu nie ma"
        action={<span className="page-actions"><Link className="button" href="/?new=1">Zacznij nową rozmowę</Link>
          <Link className="button button--secondary" href="/history">Historia rozmów</Link></span>}>
        Adres mógł się zmienić, rozmowa mogła zostać usunięta albo należy do innego konta.
      </EmptyState>
    </main>
  );
}
