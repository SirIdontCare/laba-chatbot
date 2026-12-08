import { z } from "zod";
import { requestUser } from "../../../lib/supabase-server";
import { sameOrigin } from "../../../lib/request-origin";
import { AUTH_MESSAGES } from "../../../lib/auth-messages";
import {
  deleteDocument, findDocumentsByTitle, KB_MESSAGES, KnowledgeBaseError, saveDocument, uploadSchema,
  type ImportStage,
} from "../../../lib/knowledge-base";
import type { UploadStreamEvent } from "../../../lib/upload-stream";
import { isAdmin, NO_ACCESS_MESSAGE } from "../../../lib/admin";
import { checkDocument } from "../../../lib/input-guard";
import { checkRateLimit, rateLimitHeaders, runMetered } from "../../../lib/rate-limit";
import { logSecurityEvent, SECURITY_EVENT_KINDS } from "../../../lib/security-events";

// Weryfikacja użytkownika przed odczytem danych i przed bazą. Zwraca zalogowaną osobę albo odpowiedź z błędem.
// Bazę wiedzy zmienia tylko administrator (ADMIN_EMAILS); pozostali dostają „Brak dostępu”.
async function authorize(request: Request) {
  const user = await requestUser(request);
  if (!user) return { denied: new Response(AUTH_MESSAGES.unauthorized, { status: 401 }) };
  if (!sameOrigin(request)) return { denied: new Response(AUTH_MESSAGES.origin, { status: 403 }) };
  if (!isAdmin(user)) {
    await logSecurityEvent(user, SECURITY_EVENT_KINDS.access, `${request.method} /api/upload`);
    return { denied: new Response(`${NO_ACCESS_MESSAGE}.`, { status: 403 }) };
  }
  return { user };
}

export async function POST(request: Request) {
  const { user, denied } = await authorize(request);
  if (!user) return denied;
  // Limit zapytań przed walidacją: odrzucony potem dokument też zużywa limit (embeddingi są płatne).
  const limit = await checkRateLimit(user, "/api/upload", process.env.OPENROUTER_EMBEDDING_MODEL?.trim() || null);
  if (!limit.ok) return new Response(limit.message, { status: limit.status, headers: rateLimitHeaders(limit) });
  let input;
  try { input = uploadSchema.safeParse(await request.json()); }
  catch { return new Response("Nieprawidłowe dane formularza.", { status: 400 }); }
  if (!input.success) {
    return new Response("Uzupełnij tytuł (do 200 znaków) i treść (do 20 000 znaków).", { status: 400 });
  }
  // Dokument z próbą manipulacji albo poleceniem dla asystenta AI nie jest zapisywany.
  const check = checkDocument(input.data.title, input.data.content);
  if (!check.ok) {
    await logSecurityEvent(user, SECURITY_EVENT_KINDS.document, check.reason);
    return new Response(check.message, { status: 400 });
  }
  let existing;
  try { existing = await findDocumentsByTitle(user, input.data.title); }
  catch { return new Response("Nie udało się sprawdzić, czy dokument już istnieje. Nic nie zostało zapisane. Spróbuj ponownie za chwilę.", { status: 503 }); }
  // Dokument o tym tytule już jest: zastępujemy go tylko po potwierdzeniu użytkownika.
  if (existing.length && !input.data.replace) return Response.json({ existing }, { status: 409 });

  const encoder = new TextEncoder();
  const data = input.data;
  let stage: ImportStage = "split";
  const stream = new ReadableStream({
    async start(controller) {
      // Strumień NDJSON: zdarzenia "stage" po kolei, na końcu "done" albo "error" z etapem i komunikatem.
      const send = (event: UploadStreamEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      try {
        // Tokeny embeddingów zapisujemy w wierszu api_usage tego wywołania.
        const document = await runMetered(user, limit, () => saveDocument(user, data, {
          replaceIds: existing.map(doc => doc.id),
          onStage: next => { stage = next; send({ type: "stage", stage: next }); },
        }));
        send({ type: "done", document });
      } catch (error) {
        send(error instanceof KnowledgeBaseError
          ? { type: "error", stage: error.stage, message: error.message }
          : { type: "error", stage, message: KB_MESSAGES.document });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff", "X-Accel-Buffering": "no" },
  });
}

export async function DELETE(request: Request) {
  const { user, denied } = await authorize(request);
  if (!user) return denied;
  const input = z.coerce.number().int().positive().safeParse(new URL(request.url).searchParams.get("document"));
  if (!input.success) return new Response("Nieprawidłowy dokument.", { status: 400 });
  try {
    // Brak dokumentu albo dokument innej osoby: ten sam wynik, bez żadnych danych.
    if (!await deleteDocument(user, input.data)) return new Response("Nie znaleziono dokumentu. Mógł zostać już usunięty.", { status: 404 });
    return new Response(null, { status: 204 });
  } catch {
    return new Response("Nie udało się usunąć dokumentu. Spróbuj ponownie.", { status: 503 });
  }
}
