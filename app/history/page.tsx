import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { loginPath } from "../../lib/redirect-target";
import { currentUser } from "../../lib/supabase-server";
import { listChats } from "../../lib/chat-history";
import { isAdmin } from "../../lib/admin";
import AppHeader, { EmptyState } from "../app-header";
import DeleteChatButton from "./delete-chat-button";

export const metadata: Metadata = { title: "Historia rozmów" };

// „1 wiadomość”, ale „2 wiadomości”, „5 wiadomości”.
const messagesWord = (count: number) => (count === 1 ? "wiadomość" : "wiadomości");

export default async function HistoryPage() {
  const user = await currentUser();
  if (!user) redirect(loginPath("/history"));
  const header = <AppHeader account={user.account} isAdmin={isAdmin(user)} active="/history" title="Historia rozmów"
    lead="Twoje zapisane rozmowy, od najnowszej. Widzisz je tylko Ty."
    actions={<Link className="button" href="/?new=1">Nowa rozmowa</Link>} />;
  let chats;
  try {
    chats = await listChats(user);
  } catch {
    return <main className="chat">{header}
      <p role="alert" className="error">Nie udało się wczytać historii. Sprawdź połączenie z internetem i odśwież stronę.</p>
    </main>;
  }
  const format = new Intl.DateTimeFormat("pl-PL", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw",
  });
  return (
    <main className="chat">
      {header}
      {chats.length === 0 ? <EmptyState title="Nie masz jeszcze zapisanych rozmów"
        action={<Link className="button" href="/?new=1">Zacznij pierwszą rozmowę</Link>}>
        Rozmowa zapisze się tutaj sama, gdy agent odpowie na Twoje pierwsze pytanie.
      </EmptyState> : (
        <ul className="history-list">
          {chats.map(chat => {
            const count = chat.messages[0]?.count ?? 0;
            return <li key={chat.chat_id}>
              <a href={`/?chat=${chat.chat_id}`}>
                <strong>{chat.title || "Rozmowa bez tytułu"}</strong>
                <span><time dateTime={chat.created_at}>{format.format(new Date(chat.created_at))}</time> · {count} {messagesWord(count)}</span>
              </a>
              <DeleteChatButton chatId={chat.chat_id} title={chat.title || "Rozmowa bez tytułu"} />
            </li>;
          })}
        </ul>
      )}
    </main>
  );
}
