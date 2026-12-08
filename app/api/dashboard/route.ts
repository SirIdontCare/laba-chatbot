import { requestUser } from '../../../lib/supabase-server';
import { sameOrigin } from '../../../lib/request-origin';
import { AUTH_MESSAGES } from '../../../lib/auth-messages';
import { travelDashboard, travelInput, compareDestinations } from '../../../lib/travel-dashboard';
import { checkRateLimit, rateLimitHeaders, runMetered } from '../../../lib/rate-limit';
export const maxDuration = 65;
export async function POST(request: Request) {
  // Weryfikacja użytkownika przed odczytem danych i zapytaniami do zewnętrznych usług.
  const user = await requestUser(request);
  if (!user) return Response.json({ error: AUTH_MESSAGES.unauthorized }, { status: 401 });
  if (!sameOrigin(request)) return Response.json({ error: 'Niedozwolone źródło żądania.' }, { status: 403 });
  // Wspólny limit zapytań (podsumowanie agenta wywołuje model), przed walidacją danych.
  const limit = await checkRateLimit(user, '/api/dashboard', process.env.OPENROUTER_MODEL?.trim() || null);
  if (!limit.ok) return Response.json({ error: limit.message, code: limit.code }, { status: limit.status, headers: rateLimitHeaders(limit) });
  try {
    const input = travelInput.extend({ secondCity: travelInput.shape.city.optional() }).safeParse(await request.json());
    if (!input.success) return Response.json({ error: 'Podaj miasto i poprawną datę.' }, { status: 400 });
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]);
    if (input.data.secondCity && input.data.city.toLocaleLowerCase() === input.data.secondCity.toLocaleLowerCase()) {
      return Response.json({ error: 'Wpisz dwa różne miasta.' }, { status: 400 });
    }
    const { city, secondCity, date } = input.data;
    return Response.json(await runMetered<unknown>(user, limit, () => secondCity
      ? compareDestinations(city, secondCity, date, signal)
      : travelDashboard({ city, date }, signal)), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error && /miast|region|wyszukać/.test(error.message) ? error.message : 'Nie udało się pobrać danych podróży. Spróbuj ponownie.';
    return Response.json({ error: message }, { status: 502 });
  }
}
