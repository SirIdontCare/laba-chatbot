import { randomUUID } from "node:crypto";
import ChatClient from "./chat-client";
import { currentUser } from "../lib/supabase-server";
import { loadLatestChat } from "../lib/chat-history";
import { CHAT_ERRORS } from "../lib/chat-errors";
import { z } from "zod";
import { notFound, redirect } from "next/navigation";
import { loginPath } from "../lib/redirect-target";
import { loadUserProfile } from "../lib/user-profile";
import { isAdmin } from "../lib/admin";
import type { Metadata } from "next";
import Landing from "./landing";

export const metadata: Metadata = {
  title: "LABA Super Agent: zbuduj własną aplikację z AI",
  description: "Opisz swój pomysł, a LABA Super Agent rozpisze plan krok po kroku i odpowie na pytania, które pojawią się po drodze. Dla osób, które chcą samodzielnie zbudować aplikację z AI lub SaaS.",
};

export default async function Home({ searchParams }: {
  searchParams: Promise<{ chat?: string; new?: string }>;
}) {
  const params = await searchParams;
  const user = await currentUser();
  if (!user) {
    // Link do rozmowy prowadzi na logowanie i po nim z powrotem do tej rozmowy.
    if (params.chat) redirect(loginPath(`/?chat=${encodeURIComponent(params.chat)}`));
    // Strona powitalna: bez modelu i bez danych z bazy.
    return <Landing />;
  }

  const emptyChat = { id: randomUUID(), messages: [] };
  const admin = isAdmin(user);
  let profileName: string | null = null;
  try { profileName = (await loadUserProfile(user)).name; } catch {}
  if (params.new === "1") return <ChatClient key={emptyChat.id} initialChat={emptyChat} profileName={profileName} account={user.account} isAdmin={admin} />;
  if (params.chat && !z.uuid().safeParse(params.chat).success) notFound();
  let chat;
  try {
    chat = await loadLatestChat(user, params.chat);
  } catch {
    return <ChatClient initialChat={emptyChat} historyError={CHAT_ERRORS.history} profileName={profileName} account={user.account} isAdmin={admin} />;
  }
  // Nowa rozmowa dostaje adres /?chat=<id> od razu, a do bazy trafia dopiero z pierwszą odpowiedzią.
  // Odświeżenie lub powrót do niej przed wysłaniem wiadomości otwiera ją pustą zamiast 404.
  // Cudzy identyfikator też wygląda jak pusta rozmowa (RLS go ukrywa); zapis odrzuci /api/agent.
  if (params.chat && !chat) {
    const fresh = { id: params.chat, messages: [] };
    return <ChatClient key={fresh.id} initialChat={fresh} profileName={profileName} account={user.account} isAdmin={admin} />;
  }
  return <ChatClient key={chat?.id ?? emptyChat.id} initialChat={chat ?? emptyChat} profileName={profileName} account={user.account} isAdmin={admin} />;
}
