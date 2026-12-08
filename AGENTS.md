<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Zasady dostępu do danych

- Tożsamość ustala tylko serwer: `requestUser` / `currentUser` z `lib/supabase-server.ts` (zweryfikowany token Supabase). Endpoint dla człowieka najpierw sprawdza zalogowaną osobę i odmawia kodem 401, zanim wywoła model.
- Dane osób (rozmowy, wiadomości, profile, baza wiedzy, misje) czytamy i zapisujemy tylko przez `user.db`: klucz publishable + token tej osoby + RLS. Nigdy kluczem secret.
- `proxy.ts` nie przekierowuje ścieżek `/api/` na stronę logowania: endpoint sam zwraca 401.

Pięć świadomych wyjątków:

1. Tabela `briefings` (wspólny poranny briefing) korzysta z klucza secret (`SUPABASE_SECRET_KEY`) przez `lib/supabase-admin.ts`, bo harmonogram nie ma zalogowanej osoby. Ten plik udostępnia wyłącznie tabele `briefings`, `api_usage` (wyjątek 3) i `security_events` (wyjątek 4); nie używaj go do innych tabel. Zapisują do niej endpointy dla automatu (`/api/cron/morning`, `/api/webhook`), a strona `/briefings` czyta ją dopiero po sprawdzeniu zalogowanej osoby (`listRecentBriefings(user)`).
2. Endpointy dla automatu (`/api/cron/morning` z `CRON_SECRET`, `/api/webhook` z `WEBHOOK_SECRET`) nie sprawdzają zalogowanej osoby, tylko sekret z nagłówka `Authorization: Bearer <sekret>` (`CRON_SECRET`, `WEBHOOK_SECRET`). Brak zmiennej albo zły nagłówek = 401, zanim cokolwiek się uruchomi. Sekretu nie przekazujemy w adresie URL.
3. Tabela `api_usage` (rejestr użycia i oba limity) ma RLS bez polityk, więc czytamy ją i zapisujemy kluczem secret przez `apiUsageTable()` z `lib/supabase-admin.ts`, wyłącznie w `lib/rate-limit.ts` (i w panelu z wyjątku 5). `checkRateLimit` wywołujemy dopiero po sprawdzeniu zalogowanej osoby (`requestUser`), zawsze tylko dla jej `user_id`, przed walidacją danych i przed modelem; sprawdza w jednej funkcji dwa niezależne limity: `RATE_LIMIT_PER_HOUR` (domyślnie 50 wywołań na godzinę) i `DAILY_TOKEN_LIMIT` (domyślnie 10 000 tokenów od północy w Europe/Warsaw). Każde wywołanie modelu przez użytkownika to jeden wiersz; po zakończeniu pracy `runMetered` / `recordUsage` dopisuje w nim model oraz `input_tokens` i `output_tokens` wyłącznie z informacji o użyciu z AI SDK (`result.usage` z `generateText`/`streamText`, łącznie ze wszystkich kroków; `usage.tokens` z `embed`/`embedMany`), zebranej przez `meterUsage` z `lib/usage-meter.ts`. Nowe wywołanie modelu = `meterUsage(result.usage, result.response.modelId)` zaraz po nim. Niczego nie szacujemy. Gdy licznika nie da się odczytać, odmawiamy (bez wywołania modelu). Endpointy dla automatu (cron, webhook) nie korzystają z tych limitów.
4. Tabela `security_events` ma RLS bez polityk; zapisujemy do niej kluczem secret przez `logSecurityEvent` z `lib/security-events.ts`: odrzucone wejście, odrzucony dokument, zatrzymaną odpowiedź, limit godzinowy, limit dzienny i brak dostępu do stron administratora. Tylko rodzaj i krótki powód (np. zwrot z naszej listy), nigdy treść rozmowy ani odrzuconej wiadomości. Przekroczenia limitów zapisujemy najwyżej raz na 10 minut dla jednej osoby i rodzaju limitu. Błąd zapisu logu nie zmienia odpowiedzi.
5. Panel `/admin/security` (logi, alerty limitów, top użytkowników według dzisiejszych tokenów) czyta `api_usage` i `security_events` wszystkich osób kluczem secret (`lib/security-dashboard.ts`), ale dopiero po sprawdzeniu na serwerze zalogowanej osoby i `isAdmin(user)` (`ADMIN_EMAILS`). Pozostali widzą „Brak dostępu”. To samo dotyczy `/upload` i `/api/upload`. Linki „Baza wiedzy” i „Bezpieczeństwo” na stronie czatu widzi tylko administrator.
