import { z } from "zod";
import { requestUser } from "../../../lib/supabase-server";
import { sameOrigin } from "../../../lib/request-origin";
import { AUTH_MESSAGES } from "../../../lib/auth-messages";
import { agentChat } from "../../../lib/agent-chat";
import { agentAnalyze, analysisFailure } from "../../../lib/agent-analyze";
import { checkRateLimit, rateLimitHeaders, runMetered } from "../../../lib/rate-limit";
import { IMAGE_MODEL_ID } from "../../../lib/image-generation";

export const maxDuration = 120;
const chatSchema = z.strictObject({
  mode: z.literal("chat"), messages: z.unknown(), intent: z.literal("image").optional(), chatId: z.uuid().optional(),
});

export async function POST(request: Request) {
  // Wspólna bramka: weryfikacja użytkownika przed odczytem JSON, bazą i każdym modelem/narzędziem.
  const user = await requestUser(request);
  if (!user) return new Response(AUTH_MESSAGES.unauthorized, { status: 401 });
  if (!sameOrigin(request)) return new Response(AUTH_MESSAGES.origin, { status: 403 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return analysisFailure(request.signal.aborted ? "interrupted" : "input", 400);
  }
  if (!body || typeof body !== "object" || !("mode" in body)) {
    return new Response("Wybierz tryb chat lub analyze.", { status: 400 });
  }
  if (body.mode === "analyze") {
    // Limit zapytań przed walidacją: odrzucona potem wiadomość też zużywa limit.
    const limit = await checkRateLimit(user, "/api/agent:analyze", process.env.OPENROUTER_MODEL?.trim() || null);
    if (!limit.ok) {
      return Response.json({ error: { code: limit.code, message: limit.message } }, { status: limit.status, headers: rateLimitHeaders(limit) });
    }
    const { mode: _mode, ...input } = body;
    // Po zakończeniu analizy w wierszu api_usage zapisujemy model i tokeny.
    return runMetered(user, limit, () => agentAnalyze(request, input, user));
  }
  if (body.mode === "chat") {
    const image = "intent" in body && body.intent === "image";
    const limit = image ? await checkRateLimit(user, "/api/agent:image", IMAGE_MODEL_ID)
      : await checkRateLimit(user, "/api/agent:chat", process.env.OPENROUTER_MODEL?.trim() || null);
    if (!limit.ok) return new Response(limit.message, { status: limit.status, headers: rateLimitHeaders(limit) });
    const input = chatSchema.safeParse(body);
    if (!input.success) return new Response("Nieprawidłowe dane rozmowy.", { status: 400 });
    return agentChat(request, input.data, user, limit);
  }
  return new Response("Wybierz tryb chat lub analyze.", { status: 400 });
}
