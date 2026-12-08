import "server-only";
import { ANALYSIS_ERRORS, type AnalysisErrorCode } from "./analysis-errors";
import { AnalysisError, analyzeMessage } from "./analyze-message";
import { analysisRequestSchema } from "./analysis-schema";
import { checkAnalysisText } from "./input-guard";
import { forbiddenReasonIn } from "./output-guard";
import { logSecurityEvent, SECURITY_EVENT_KINDS } from "./security-events";
import type { SignedInUser } from "./supabase-server";

export function analysisFailure(code: AnalysisErrorCode, status: number, message: string = ANALYSIS_ERRORS[code]) {
  return Response.json({ error: { code, message } }, {
    status, headers: { "Cache-Control": "no-store" },
  });
}

export async function agentAnalyze(request: Request, body: unknown, user: Pick<SignedInUser, "id" | "email">) {
  let message: string;
  let rejected: { message: string; reason: string } | null = null;
  try {
    const input = analysisRequestSchema.safeParse(body);
    if (!input.success) return analysisFailure("input", 400);
    message = input.data.message;
    // Typowa próba manipulacji: model nie jest wywoływany.
    const check = checkAnalysisText(message);
    if (!check.ok) rejected = check;
  } catch {
    return analysisFailure(request.signal.aborted ? "interrupted" : "input", 400);
  }
  if (rejected) {
    await logSecurityEvent(user, SECURITY_EVENT_KINDS.input, `analiza: ${rejected.reason}`);
    return analysisFailure("rejected", 400, rejected.message);
  }

  // Konfiguracja i klucz pozostają wyłącznie na serwerze.
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.OPENROUTER_MODEL?.trim();
  if (!apiKey || !model) return analysisFailure("configuration", 503);

  try {
    const result = await analyzeMessage({ message, apiKey, model, signal: request.signal });
    // Filtr wyjścia: znacznik albo fragment instrukcji agenta nie trafia do przeglądarki.
    const blocked = forbiddenReasonIn(result);
    if (blocked) {
      await logSecurityEvent(user, SECURITY_EVENT_KINDS.output, `analiza: ${blocked}`);
      return analysisFailure("blocked", 422);
    }
    return Response.json({ result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const code = request.signal.aborted ? "interrupted"
      : error instanceof AnalysisError ? error.code : "provider";
    return analysisFailure(code, code === "unsupported" || code === "capability" ? 503 : 502);
  }
}
