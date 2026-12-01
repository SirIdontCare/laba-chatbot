<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Zasady dostępu do danych

- Tożsamość ustala tylko serwer: `requestUser` / `currentUser` z `lib/supabase-server.ts` (zweryfikowany token Supabase). Endpoint dla człowieka najpierw sprawdza zalogowaną osobę i odmawia kodem 401, zanim wywoła model.
- Dane osób (rozmowy, wiadomości, profile, baza wiedzy, misje) czytamy i zapisujemy tylko przez `user.db`: klucz publishable + token tej osoby + RLS. Nigdy kluczem secret.
- `proxy.ts` nie przekierowuje ścieżek `/api/` na stronę logowania: endpoint sam zwraca 401.

Dwa świadome wyjątki:

1. Tabela `briefings` (wspólny poranny briefing) korzysta z klucza secret (`SUPABASE_SECRET_KEY`) przez `lib/supabase-admin.ts`, bo harmonogram nie ma zalogowanej osoby. Ten plik udostępnia wyłącznie tabelę `briefings`; nie używaj go do innych tabel. Zapisują do niej endpointy dla automatu (`/api/cron/morning`, `/api/webhook`), a strona `/briefings` czyta ją dopiero po sprawdzeniu zalogowanej osoby (`listRecentBriefings(user)`).
2. Endpointy dla automatu (`/api/cron/morning` z `CRON_SECRET`, `/api/webhook` z `WEBHOOK_SECRET`) nie sprawdzają zalogowanej osoby, tylko sekret z nagłówka `Authorization: Bearer <sekret>` (`CRON_SECRET`, `WEBHOOK_SECRET`). Brak zmiennej albo zły nagłówek = 401, zanim cokolwiek się uruchomi. Sekretu nie przekazujemy w adresie URL.
