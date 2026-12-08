"use client";

import { Fragment, useEffect, useState } from "react";
import styles from "./reel.module.css";

// Rolka: trzy plansze w 15 sekund. Czas każdej planszy ustawia CSS (reel.module.css, sekcja „Ruch”),
// tutaj są tylko teksty, opóźnienia pojedynczych słów i kart oraz odtwarzanie od początku.
// Teksty pochodzą ze strony powitalnej (app/landing.tsx) i opisują to, co agent naprawdę robi.

const AGENT_NAME = "LABA Super Agent";
// Twarde spacje pilnują podziału na wiersze: „nie wiesz,” i „od czego” zostają razem,
// a „z AI” trzyma się w jednym wierszu, jak w nagłówku strony powitalnej.
const PROBLEM = "Masz pomysł, ale nie wiesz, od czego zacząć.";
const SLOGAN = "Zbuduj własną aplikację z AI. Samodzielnie.";

const SKILLS = [
  { icon: "plan", title: "Rozpisuje plan", text: "krok po kroku" },
  { icon: "search", title: "Sprawdza w internecie", text: "i podaje źródła" },
  { icon: "screen", title: "Czyta zrzuty ekranu", text: "i mówi, co widzi" },
] as const;

// Plansza 2 trwa od 3. do 10. sekundy: każda umiejętność wchodzi co 2,3 s.
const SKILLS_START = 3.1;
const SKILL_STEP = 2.3;

// Słowa pojawiają się po kolei, jak w rozmowie na stronie powitalnej.
// Czytnik ekranu dostaje całe zdanie jednym kawałkiem.
function Words({ text, start, step }: { text: string; start: number; step: number }) {
  return (
    <>
      <span className={styles.srOnly}>{text}</span>
      <span aria-hidden="true">
        {text.split(" ").map((word, index) => (
          <Fragment key={index}>
            {index > 0 && " "}
            <span className={styles.word} style={{ animationDelay: `${(start + index * step).toFixed(2)}s` }}>{word}</span>
          </Fragment>
        ))}
      </span>
    </>
  );
}

function SkillIcon({ name }: { name: (typeof SKILLS)[number]["icon"] }) {
  const common = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8,
    strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (name === "plan") return <svg {...common}><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4 6h.01M4 12h.01M4 18h.01" strokeWidth={3} /></svg>;
  if (name === "search") return <svg {...common}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>;
  return <svg {...common}><rect x="3" y="4.5" width="18" height="13" rx="2.5" /><path d="M8.5 21h7M12 17.5V21" /></svg>;
}

export default function Reel({ address }: { address: string | null }) {
  // Nowy klucz buduje planszę od nowa, więc wszystkie animacje CSS startują od zera.
  const [run, setRun] = useState(0);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Ctrl+R / Cmd+R zostaje zwykłym odświeżeniem strony.
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key.toLowerCase() === "r") setRun((value) => value + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <main className={styles.screen} onClick={() => setRun((value) => value + 1)}>
      <div key={run} className={styles.stage}>
        <div className={styles.progress} aria-hidden="true" />
        <span className={styles.glow} aria-hidden="true" />
        <span className={styles.glowWarm} aria-hidden="true" />
        <span className={styles.dots} aria-hidden="true" />

        {/* 0–3 s: problem odbiorcy */}
        <section className={`${styles.scene} ${styles.problem}`}>
          <p className={styles.eyebrow}>Dziś</p>
          <p className={styles.problemText}><Words text={PROBLEM} start={0.3} step={0.14} /></p>
        </section>

        {/* 3–10 s: trzy rzeczy, które agent potrafi */}
        <section className={`${styles.scene} ${styles.skills}`}>
          <p className={styles.eyebrow}>Co potrafi agent</p>
          <ul className={styles.skillList}>
            {SKILLS.map((skill, index) => {
              const start = SKILLS_START + index * SKILL_STEP;
              return (
                <li key={skill.title} className={styles.skill} style={{ animationDelay: `${start.toFixed(2)}s` }}>
                  <span className={styles.skillIcon} style={{ animationDelay: `${(start + 0.25).toFixed(2)}s` }}>
                    <SkillIcon name={skill.icon} />
                  </span>
                  <div>
                    <h2 className={styles.skillTitle}>{skill.title}</h2>
                    <p className={styles.skillText}>{skill.text}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {/* 10–15 s: nazwa, hasło i adres; ta plansza zostaje na ekranie */}
        <section className={`${styles.scene} ${styles.outro}`}>
          <span className={styles.mark} aria-hidden="true">✳</span>
          <h1 className={styles.name}>{AGENT_NAME}</h1>
          <p className={styles.slogan}><Words text={SLOGAN} start={10.6} step={0.13} /></p>
          {address && <p className={styles.address}>{address}</p>}
        </section>
      </div>
    </main>
  );
}
