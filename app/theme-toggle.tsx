"use client";

import { useEffect } from "react";

// Przełącznik motywu jasny/ciemny. Wybór zostaje w localStorage („chat-theme”) i wraca po odświeżeniu;
// skrypt w app/layout.tsx ustawia go przed pierwszym malowaniem, więc strona nie miga złym motywem.
// Bez wyboru obowiązuje motyw systemu. Ikonę i opis przycisku pokazuje CSS (.theme-toggle w globals.css)
// na podstawie tego samego atrybutu, więc serwer i przeglądarka renderują to samo.
type Theme = "light" | "dark";

function currentTheme(): Theme {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === "light" || chosen === "dark") return chosen;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export default function ThemeToggle() {
  useEffect(() => {
    // Zmiana motywu w innej karcie tej samej aplikacji.
    const sync = (event: StorageEvent) => {
      if (event.key !== "chat-theme" && event.key !== null) return;
      if (event.newValue === "light" || event.newValue === "dark") document.documentElement.dataset.theme = event.newValue;
      else delete document.documentElement.dataset.theme;
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  return (
    <button type="button" className="theme-toggle" onClick={() => {
      const next: Theme = currentTheme() === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("chat-theme", next); } catch { /* Motyw działa też bez dostępu do pamięci. */ }
    }}>
      <span className="theme-when-light">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></svg>
        <span className="theme-label">Ciemny motyw</span>
      </span>
      <span className="theme-when-dark">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
        <span className="theme-label">Jasny motyw</span>
      </span>
    </button>
  );
}
