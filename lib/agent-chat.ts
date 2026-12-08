import "server-only";
import { createHash } from "node:crypto";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { z } from "zod";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
  type UIMessageChunk,
} from "ai";
import { chatMessageMetadataSchema, type ChatMessage } from "./chat-message";
import { AGENT_CHAT_INSTRUCTIONS } from "./studio-nova";
import { CHAT_ERRORS } from "./chat-errors";
import { needsCurrentDate } from "./chat-tools";
import { webSearchTool } from "./model";
import { validPhotoPart } from "./image-validation";
import { IMAGE_MESSAGES } from "./image-input";
import { imageToolInputSchema } from "./image-tool-schema";
import { createAgentTools } from "./agent-tools";
import { AGENT_STEP_LIMIT } from "./tool-catalog";
import { IMAGE_LIMIT_MESSAGES, IMAGES_PER_TURN, reserveImageGeneration } from "./image-quota";
import type { SignedInUser } from "./supabase-server";
import { claimConversation, discardEmptyConversation, saveChatTurn } from "./chat-history";
import { loadUserProfile, PROFILE_INSTRUCTIONS, profileFollowUp } from "./user-profile";
import { checkChatText } from "./input-guard";
import { BLOCKED_OUTPUT_MESSAGE, containsForbidden, forbiddenReason, forbiddenReasonIn } from "./output-guard";
import { checkRateLimit, recordUsage, type UsageGrant } from "./rate-limit";
import { logSecurityEvent, SECURITY_EVENT_KINDS } from "./security-events";
import { addUsage, emptyUsage, runWithUsage } from "./usage-meter";
import { IMAGE_MODEL_ID } from "./image-generation";

const turnIdSchema = z.uuid();

const messageText = (message: ChatMessage) =>
  message.parts.filter((part) => part.type === "text").map((part) => part.text).join(" ");
const userMessageCheck = (message: ChatMessage) =>
  checkChatText(messageText(message), message.parts.some((part) => part.type === "file"));

// Narzędzia, którymi agent coś zapisuje. Ich wejście przechodzi przez filtr wyjścia przed zapisem.
const SAVING_TOOLS = new Set(["notatki", "zapiszProfil"]);
const SAVE_BLOCKED = "Nie zapisano: tekst zawiera fragment, którego nie mogę zapisać ani pokazać.";

// Wyniki częściowe w metadanych (fragmenty wyników narzędzi) też przechodzą przez filtr wyjścia.
function safeMetadata<T>(metadata: T): T {
  if (!metadata || typeof metadata !== "object" || !("partialResults" in metadata) || !Array.isArray(metadata.partialResults)) return metadata;
  return { ...metadata, partialResults: metadata.partialResults.filter((entry: unknown) => !containsForbidden(entry)) };
}

// Odpowiedź jest niedozwolona, gdy jej tekst, wejścia lub wyniki narzędzi albo źródła zawierają
// znacznik lub fragment instrukcji agenta (lib/output-guard.ts).
function forbiddenParts(parts: ChatMessage["parts"]) {
  const text = parts.filter((part) => part.type === "text").map((part) => part.text).join("");
  return forbiddenReason(text) ?? forbiddenReasonIn(parts.filter((part) => part.type !== "text"));
}

// Wersja odpowiedzi zapisywana w historii: niedozwolona treść zastąpiona komunikatem, źródła zostają.
function safeResponseMessage(message: ChatMessage): ChatMessage {
  const metadata = safeMetadata(message.metadata);
  if (!forbiddenParts(message.parts)) return { ...message, metadata };
  return { ...message, metadata, parts: [
    ...message.parts.filter((part) => part.type === "source-url"),
    { type: "text", text: BLOCKED_OUTPUT_MESSAGE },
  ] };
}

export async function agentChat(
  request: Request,
  { messages: inputMessages, intent, chatId }: { messages: unknown; intent?: "image"; chatId?: string },
  user: SignedInUser,
  // Wiersz w api_usage dla tej rozmowy: po zakończeniu dopisujemy model i tokeny.
  grant: UsageGrant,
) {
  const startedAt = Date.now();
  // Zużycie z AI SDK: łącznie ze wszystkich kroków rozmowy, wyszukiwania w bazie wiedzy i tytułu rozmowy.
  const usage = emptyUsage();
  let toolCalls = 0;
  let imageCalls = 0;
  let stoppedReason = "";
  const taskTimeout = AbortSignal.timeout(60_000);
  const taskSignal = AbortSignal.any([request.signal, taskTimeout]);
  let messages: ChatMessage[];
  // Przestrzeń notatek wynika ze zweryfikowanej sesji logowania; model jej nie wybiera.
  const scope = createHash("sha256").update(`${user.id}:${user.sessionId ?? ""}`).digest("hex");
  const localTools = createAgentTools(scope, user, () => messages?.at(-1)?.parts
    .filter(part => part.type === "text").map(part => part.text).join(" ") ?? "",
    () => messages?.at(-2)?.role === "assistant" ? messages.at(-2)!.parts
      .filter(part => part.type === "text").map(part => part.text).join(" ") : "");
  const isLocalToolPart = (type: string) => type.startsWith("tool-") && Object.hasOwn(localTools, type.slice(5));

  try {
    messages = await validateUIMessages<ChatMessage>({
      messages: inputMessages,
      metadataSchema: chatMessageMetadataSchema.optional(),
      tools: localTools,
    });

    const lastMessage = messages.at(-1);
    // Walidacja ostatniej wiadomości użytkownika, zanim cokolwiek trafi do modelu lub bazy.
    if (lastMessage?.role === "user") {
      const check = userMessageCheck(lastMessage);
      if (!check.ok) {
        await logSecurityEvent(user, SECURITY_EVENT_KINDS.input, `rozmowa: ${check.reason}`);
        return new Response(check.message, { status: 400 });
      }
    }
    for (const message of messages) {
      const photos = message.parts.filter((part) => part.type === "file");
      if (photos.length > 1 || photos.some((part) => message.role !== "user" || !validPhotoPart(part))) {
        return new Response(IMAGE_MESSAGES.invalidPhoto, { status: 400 });
      }
    }
    if (
      !messages.every(
        (message) =>
          (message.role === "user" || message.role === "assistant") &&
          message.parts.every(
            (part) => part.type === "text" || part.type === "step-start" ||
              (message.role === "user" && part.type === "file") ||
              (message.role === "assistant" &&
                (part.type === "source-url" || isLocalToolPart(part.type))),
          ),
      ) ||
      lastMessage?.role !== "user" ||
      (chatId && !turnIdSchema.safeParse(lastMessage.id).success) ||
      !lastMessage.parts.some(
        (part) => (part.type === "text" && part.text.trim().length > 0) || part.type === "file",
      )
    ) {
      return new Response(CHAT_ERRORS.invalid, { status: 400 });
    }
    if (intent === "image") {
      const prompt = lastMessage.parts.filter((part) => part.type === "text").map((part) => part.text).join(" ");
      if (!imageToolInputSchema.safeParse({ prompt }).success || lastMessage.parts.some((part) => part.type === "file")) {
        return new Response(IMAGE_MESSAGES.invalidPrompt, { status: 400 });
      }
    }
  } catch {
    return new Response(CHAT_ERRORS.invalid, { status: 400 });
  }

  // Te zmienne są odczytywane wyłącznie w serwerowym endpointcie.
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.OPENROUTER_MODEL?.trim();

  if (!apiKey || !model) {
    return new Response(CHAT_ERRORS.configuration, { status: 503 });
  }

  // Rozmowa musi należeć do zalogowanej osoby. Cudzy identyfikator kończy się 404
  // zanim cokolwiek zostanie odczytane, zapisane albo wysłane do modelu.
  let claimedNew = false;
  if (chatId) {
    let claim;
    try { claim = await claimConversation(user, chatId, messages.at(-1)!); }
    catch { return new Response(CHAT_ERRORS.save, { status: 503 }); }
    if (claim === "taken") return new Response(CHAT_ERRORS.notFound, { status: 404 });
    claimedNew = claim === "created";
  }
  const discardClaim = async () => {
    if (claimedNew && chatId) try { await discardEmptyConversation(user, chatId); } catch {}
  };
  const hasPhoto = messages.some((message) => message.parts.some((part) => part.type === "file"));
  const unavailableMessage = hasPhoto ? CHAT_ERRORS.visionUnavailable : CHAT_ERRORS.unavailable;

  try {
    // Profil zalogowanej osoby (RLS), nigdy wspólny ani wskazany przez model.
    const profile = await loadUserProfile(user);
    const openrouter = createOpenRouter({ apiKey });
    const question = messages.at(-1)!;
    const lastQuestion = question.parts
      .filter((part) => part.type === "text").map((part) => part.text).join(" ");
    const checkDateFirst = needsCurrentDate(lastQuestion);
    const tools = {
      web_search: webSearchTool(openrouter),
      ...localTools,
    };
    for (const [name, entry] of Object.entries(tools)) {
      if (!entry.execute) continue;
      const execute = entry.execute as (input: unknown, options: { abortSignal?: AbortSignal; toolCallId: string; messages: import("ai").ModelMessage[] }) => unknown;
      const wrapped = { ...entry };
      Object.assign(wrapped, { execute: async (input: unknown, options: Parameters<typeof execute>[1]) => {
        if (stoppedReason || toolCalls >= 16 || taskSignal.aborted) {
          stoppedReason ||= toolCalls >= 16 ? "Osiągnięto limit 16 wywołań narzędzi." : "Upłynął limit czasu zadania.";
          return { ok: false, komunikat: stoppedReason, pobranoAt: new Date().toISOString() };
        }
        toolCalls++;
        // Filtr wyjścia na zapisie: notatka ani profil nie zapiszą znacznika ani fragmentu instrukcji.
        const saveBlocked = SAVING_TOOLS.has(name) ? forbiddenReasonIn(input) : null;
        if (saveBlocked) {
          await logSecurityEvent(user, SECURITY_EVENT_KINDS.output, `zapis narzędziem ${name}: ${saveBlocked}`);
          return { ok: false, komunikat: SAVE_BLOCKED, pobranoAt: new Date().toISOString() };
        }
        // Płatne obrazy: limit na odpowiedź i dzienny limit konta, sprawdzane przed modelem obrazu.
        // Odmowa nie kończy zadania: model dostaje komunikat i przekazuje go użytkownikowi.
        if (name === "generujObraz") {
          if (imageCalls >= IMAGES_PER_TURN) return { ok: false, komunikat: IMAGE_LIMIT_MESSAGES.turn };
          imageCalls++;
          // Wspólny limit zapytań: każdy obraz z narzędzia to osobne wywołanie płatnej usługi.
          // Pierwszy obraz z przycisku generowania policzył już endpoint (/api/agent:image).
          if (!(intent === "image" && imageCalls === 1)) {
            const limit = await checkRateLimit(user, "/api/agent:generujObraz", IMAGE_MODEL_ID);
            if (!limit.ok) return { ok: false, komunikat: limit.message };
          }
          const quota = await reserveImageGeneration(user);
          if (!quota.ok) return { ok: false, komunikat: quota.komunikat };
        }
        const timeout = AbortSignal.timeout(10_000);
        const signal = AbortSignal.any([taskSignal, timeout]);
        let onAbort: () => void = () => {};
        try {
          const output = await Promise.race([
            runWithUsage(usage, async () => execute(input, { ...options, abortSignal: signal })),
            new Promise((_, reject) => {
              onAbort = () => reject(new Error("timeout"));
              signal.addEventListener("abort", onAbort, { once: true });
              if (signal.aborted) onAbort();
            }),
          ]);
          if (output && typeof output === "object" && "ok" in output && output.ok === false) {
            stoppedReason = `Nie udało się sprawdzić wyniku narzędzia ${name}. Kończę z wynikiem częściowym.`;
          }
          return output;
        } catch {
          stoppedReason = `Nie udało się sprawdzić wyniku narzędzia ${name}: źródło nie odpowiada. Kończę z wynikiem częściowym.`;
          return { ok: false, komunikat: stoppedReason, pobranoAt: new Date().toISOString() };
        } finally { signal.removeEventListener("abort", onAbort); }
      } });
      Object.assign(tools, { [name]: wrapped });
    }
    // Pomijamy puste odpowiedzi pozostałe po przerwanym lub błędnym strumieniu oraz wcześniejsze
    // wiadomości użytkownika, które nie przechodzą walidacji (zostają w oknie rozmowy przeglądarki).
    const history = messages.filter((message, index) =>
      message.parts.some((part) => (part.type === "text" && part.text.trim()) ||
        isLocalToolPart(part.type) || part.type === "file") &&
      (message.role !== "user" || index === messages.length - 1 || userMessageCheck(message).ok),
    );
    let actualModelId: string | null = null;
    let modelSteps = 0;
    const executionSteps: { number: number; tool: string }[] = [];
    const partialResults: { tool: string; text: string }[] = [];
    let inspectedImage = messages.some((message) => message.parts.some((part) => part.type === "tool-obejrzyjObraz" && part.state === "output-available"));
    const stepUsage = emptyUsage();
    const result = streamText({
      model: openrouter(model, { parallelToolCalls: false }),
      instructions: AGENT_CHAT_INSTRUCTIONS + PROFILE_INSTRUCTIONS + profileFollowUp(profile.preferences,
        messages.filter((message) => message.role === "assistant").map((message) => message.parts
          .filter((part) => part.type === "text").map((part) => part.text).join(" "))) +
        "\nDane profilu użytkownika (JSON):\n" + JSON.stringify(profile) + (intent === "image"
        ? "\nUżytkownik użył przycisku generowania. Wywołaj generujObraz dokładnie raz, używając ostatniej wiadomości jako prompt bez zmiany opisu." : ""),
      messages: await convertToModelMessages(history, {
        tools: localTools,
        ignoreIncompleteToolCalls: true,
      }),
      tools,
      includeRawChunks: true,
      prepareStep: ({ stepNumber }) => {
        if (intent === "image" && stepNumber === 0) {
          return { activeTools: ["generujObraz"], toolChoice: { type: "tool", toolName: "generujObraz" } };
        }
        if (checkDateFirst && stepNumber === 0) {
          return {
            activeTools: ["aktualnyCzas"],
            toolChoice: { type: "tool", toolName: "aktualnyCzas" },
          };
        }
      },
      stopWhen: [isStepCount(AGENT_STEP_LIMIT), () => !!stoppedReason || toolCalls >= 16],
      abortSignal: taskSignal,
      maxRetries: 0,
      onError: () => {}, // Nie zapisujemy sekretów ani treści rozmowy w logach.
      // Zapasowa suma kroków, gdy łączne użycie (result.usage) nie dotrze, np. po przerwaniu.
      onStepEnd: ({ usage: step }) => addUsage(stepUsage, step),
    });

    let saveFailed = false;
    const uiStream = toUIMessageStream({
      stream: result.stream,
      tools,
      originalMessages: messages,
      sendReasoning: false,
      sendSources: true,
      messageMetadata: ({ part }) => {
        if (part.type === "start-step") { actualModelId = null; modelSteps++; }
        if (part.type === "tool-call") {
          executionSteps.push({ number: modelSteps, tool: part.toolName });
          return { steps: [...executionSteps] };
        }
        // Wyszukiwanie natywne może raportować wyłącznie źródła, bez tool-call.
        if (part.type === "source" && part.sourceType === "url") {
          if (!executionSteps.some((step) => step.number === modelSteps && step.tool === "web_search")) {
            executionSteps.push({ number: modelSteps, tool: "web_search" });
          }
          if (partialResults.length < 24) partialResults.push({ tool: "web_search", text: `${part.title ?? "Źródło"}: ${part.url}` });
          return { steps: [...executionSteps] };
        }
        if (part.type === "tool-result" && partialResults.length < 24) {
          // Wyniki narzędzi, bez rozumowania modelu i bez danych plików obrazowych.
          const text = part.toolName === "generujObraz" || part.toolName === "obejrzyjObraz"
            ? "Wynik obsługi obrazu jest widoczny w rozmowie."
            : JSON.stringify(part.output)?.slice(0, 2000) ?? "Narzędzie nie zwróciło danych.";
          partialResults.push({ tool: part.toolName, text });
        }
        if (part.type === "tool-result" && part.toolName === "obejrzyjObraz") inspectedImage = true;
        if (part.type === "raw") {
          const raw = part.rawValue;
          if (raw && typeof raw === "object" && "model" in raw && typeof raw.model === "string" && raw.model.trim()) {
            actualModelId = raw.model;
          }
        }
        if (part.type === "finish" || part.type === "abort") return {
          stats: { steps: modelSteps, toolCalls, elapsedMs: Date.now() - startedAt },
          stoppedReason: stoppedReason || (taskTimeout.aborted ? "Upłynął limit 60 sekund. Kończę z wynikiem częściowym." : toolCalls >= 16 ? "Osiągnięto limit 16 wywołań narzędzi." : ""),
          retrievedAt: new Date().toISOString(), modelId: actualModelId, vision: hasPhoto || inspectedImage,
          steps: [...executionSteps], limitReached: modelSteps >= AGENT_STEP_LIMIT,
          partialResults,
        };
      },
      onError: () => unavailableMessage,
      onEnd: async ({ isAborted, isCancelled, outcome, finishReason, responseMessage }) => {
        if (chatId) {
          if (isAborted || isCancelled || outcome.status !== "completed" || finishReason === "error") await discardClaim();
          else try {
            if (!await user.stillSignedIn()) throw new Error("Session expired.");
            // Do historii trafia odpowiedź po filtrze wyjścia. Tytuł rozmowy też liczy się do zużycia.
            await runWithUsage(usage, () => saveChatTurn(user, chatId, question, safeResponseMessage(responseMessage), user.stillSignedIn));
          } catch {
            saveFailed = true;
            await discardClaim();
          }
        }
        // Tokeny rozmowy: result.usage z AI SDK (suma wszystkich kroków); gdy go brak, suma z onStepEnd.
        const total = await Promise.race([
          result.usage, new Promise<null>((resolve) => setTimeout(() => resolve(null), 2_000)),
        ]).catch(() => null);
        addUsage(usage, total ?? stepUsage, actualModelId ?? model);
        await recordUsage(user, grant, usage);
      },
    });

    // Filtr wyjścia: zbieramy całą odpowiedź, sprawdzamy ją i dopiero wtedy wysyłamy do przeglądarki
    // (bez pisania na żywo, świadomie). Niedozwolona odpowiedź: zamiast tekstu i narzędzi
    // komunikat BLOCKED_OUTPUT_MESSAGE; źródła, numer rozmowy i metadane zostają.
    // Potwierdzenie zakończenia dociera do klienta dopiero po powrocie z Supabase.
    const buffered: UIMessageChunk[] = [];
    const stream = uiStream.pipeThrough(new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk) {
        buffered.push(chunk);
      },
      async flush(controller) {
        const texts = new Map<string, string>();
        const checked: UIMessageChunk[] = [];
        for (const chunk of buffered) {
          if (chunk.type === "text-delta") texts.set(chunk.id, (texts.get(chunk.id) ?? "") + chunk.delta);
          else if (chunk.type.startsWith("tool-") || chunk.type.startsWith("source-") || chunk.type.startsWith("data-")) checked.push(chunk);
        }
        const blocked = [...texts.values()].map(forbiddenReason).find(Boolean) ??
          forbiddenReason([...texts.values()].join("")) ?? forbiddenReasonIn(checked);
        if (blocked) await logSecurityEvent(user, SECURITY_EVENT_KINDS.output, `rozmowa: ${blocked}`);
        const hidden = (type: string) => blocked && (type.startsWith("text-") || type.startsWith("reasoning-") ||
          type.startsWith("tool-") || type.startsWith("data-") || type === "file");
        const out: UIMessageChunk[] = [];
        let finishChunk: UIMessageChunk | undefined;
        for (const chunk of buffered) {
          if (hidden(chunk.type)) continue;
          const safe = "messageMetadata" in chunk && chunk.messageMetadata !== undefined
            ? { ...chunk, messageMetadata: safeMetadata(chunk.messageMetadata) } as UIMessageChunk : chunk;
          if (chatId && safe.type === "finish") finishChunk = safe;
          else out.push(safe);
        }
        if (blocked) {
          const id = crypto.randomUUID();
          const end = out.findIndex((chunk) => chunk.type === "error" || chunk.type === "finish" || chunk.type === "abort");
          out.splice(end === -1 ? out.length : end, 0,
            { type: "text-start", id }, { type: "text-delta", id, delta: BLOCKED_OUTPUT_MESSAGE }, { type: "text-end", id });
        }
        for (const chunk of out) controller.enqueue(chunk);
        if (chatId) {
          if (saveFailed) controller.enqueue({ type: "error", errorText: CHAT_ERRORS.save });
          else if (finishChunk) controller.enqueue(finishChunk);
        }
      },
    }));
    return createUIMessageStreamResponse({ stream });
  } catch {
    await discardClaim();
    return new Response(unavailableMessage, { status: 502 });
  }
}
