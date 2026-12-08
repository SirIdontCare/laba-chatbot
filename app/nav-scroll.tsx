"use client";

import { useEffect } from "react";

// Na wąskim ekranie nawigacja przewija się w bok: po wejściu na stronę przesuwamy ją tak,
// żeby aktywna pozycja była widoczna (bez przewijania całej strony w pionie).
export default function NavScroll() {
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>(".app-nav");
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active) return;
    const offset = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
    nav.scrollLeft = Math.max(0, offset);
  }, []);
  return null;
}
