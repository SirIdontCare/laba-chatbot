import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import SessionGuard from "./session-guard";

export const metadata: Metadata = {
  title: "LABA Super Agent",
  description: "Agent AI, który krok po kroku pomaga zbudować własną aplikację.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem('chat-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}` }} />
      </head>
      <body>{children}<SessionGuard /></body>
    </html>
  );
}
