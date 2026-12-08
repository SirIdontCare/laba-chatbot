import Link from "next/link";
import { Fragment } from "react";
import { EXAMPLE_QUESTION } from "../lib/example-question";
import styles from "./landing.module.css";
import ThemeToggle from "./theme-toggle";

// Strona powitalna dla osób niezalogowanych (adres /). Zwykły tekst i CSS: nie wywołuje
// modelu, nie czyta bazy i nie ma kodu po stronie przeglądarki. Każde zdanie o agencie
// opisuje to, co naprawdę jest w aplikacji (lib/agent-tools.ts, lib/rate-limit.ts, RLS).

const SIGNUP_PATH = "/login?mode=signup";

const ANSWER_INTRO = "Zacznijmy od planu w czterech krokach:";
const ANSWER_STEPS = [
  "Opisz, co ma robić pierwsza wersja.",
  "Wybierz narzędzia. Sprawdzę aktualne opcje w internecie i podam źródła.",
  "Zbuduj logowanie i kalendarz wizyt.",
  "Gdy coś nie działa, wyślij mi zrzut ekranu.",
];

const SKILLS = [
  { icon: "plan", title: "Rozpisuje plan", text: "Dzieli duży projekt na małe kroki, od pierwszej wersji do gotowego produktu." },
  { icon: "search", title: "Sprawdza w internecie", text: "Gdy liczy się aktualna wiedza, agent szuka w sieci i pokazuje linki do źródeł." },
  { icon: "screen", title: "Czyta zrzuty ekranu", text: "Dodaj zdjęcie błędu albo ekranu, a agent powie, co na nim widzi." },
] as const;

const STEPS = [
  { title: "Załóż konto", text: "E-mailem albo kontem Google." },
  { title: "Kliknij przykład", text: "W czacie czeka gotowe pytanie. Zobacz, jak agent odpowiada." },
  { title: "Zadaj własne pytanie", text: "Napisz, co chcesz zbudować, i dopytuj o kolejne kroki." },
];

const AUDIENCE = [
  { title: "Pierwszy projekt", text: "Chcesz zbudować aplikację, choć jeszcze nie umiesz programować." },
  { title: "Własna firma", text: "Potrzebujesz prostego narzędzia z AI dla swojej firmy." },
  { title: "Nauka z AI", text: "Budujesz z pomocą AI, coś nie działa i nie wiesz dlaczego." },
];

const FAQ = [
  { q: "Czy muszę coś instalować?", a: "Nie. Agent działa w przeglądarce, na komputerze i na telefonie." },
  { q: "Co dzieje się z moimi danymi?", a: "Rozmowy zapisują się na Twoim koncie i w aplikacji widzisz je tylko Ty. Każdą możesz usunąć w Historii, a to, co agent o Tobie zapamiętał, zmienisz w Profilu. Treść pytań trafia do modelu AI, który przygotowuje odpowiedź." },
  { q: "Czy są limity?", a: "Tak: limit pytań na godzinę i limit dzienny, który odnawia się o północy czasu polskiego. Gdy się skończy, zobaczysz, kiedy możesz wrócić." },
  { q: "Czy agent może się mylić?", a: "Tak, jak każde AI. Dlatego przy informacjach z internetu podaje źródła, które możesz sprawdzić." },
];

// Tekst rozbity na słowa, które pojawiają się po kolei („pisanie się” rozmowy).
// Czytnik ekranu dostaje całe zdanie jednym kawałkiem (styles.srOnly), a słowa są aria-hidden.
function Typed({ text, start, step }: { text: string; start: number; step: number }) {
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

const wordCount = (text: string) => text.split(" ").length;

// Nagłówek sekcji: słowa wchodzą po kolei przy przewijaniu (CSS, oś czasu nagłówka).
// Czytnik ekranu dostaje cały nagłówek jednym kawałkiem.
function Words({ text }: { text: string }) {
  return (
    <>
      <span className={styles.srOnly}>{text}</span>
      <span aria-hidden="true">
        {text.split(" ").map((word, index) => (
          <Fragment key={index}>
            {index > 0 && " "}
            <span className={styles.titleWord}>{word}</span>
          </Fragment>
        ))}
      </span>
    </>
  );
}

function SkillIcon({ name }: { name: (typeof SKILLS)[number]["icon"] }) {
  const common = { width: 26, height: 26, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8,
    strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (name === "plan") return <svg {...common}><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4 6h.01M4 12h.01M4 18h.01" strokeWidth={3} /></svg>;
  if (name === "search") return <svg {...common}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>;
  return <svg {...common}><rect x="3" y="4.5" width="18" height="13" rx="2.5" /><path d="M8.5 21h7M12 17.5V21" /></svg>;
}

export default function Landing() {
  // Kolejność w animacji rozmowy: pytanie, potem odpowiedź słowo po słowie.
  const questionStart = 0.9;
  const questionStep = 0.07;
  const answerStart = questionStart + wordCount(EXAMPLE_QUESTION) * questionStep + 0.7;
  const answerStep = 0.04;
  let answerOffset = wordCount(ANSWER_INTRO);
  // Gdy odpowiedź się dopisze, strzałka przycisku lekko drga dwa razy i prowadzi wzrok do przycisku.
  const answerWords = ANSWER_STEPS.reduce((sum, line) => sum + wordCount(line), wordCount(ANSWER_INTRO));
  const answerEnd = answerStart + answerWords * answerStep + 0.6;

  return (
    <div className={styles.page}>
      <div className={styles.progress} aria-hidden="true" />
      <header className={styles.topbar}>
        <Link href="/" className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">✳</span>
          LABA Super Agent
        </Link>
        <div className={styles.topbarActions}>
          <ThemeToggle />
          <Link href="/login" className={styles.loginLink}>Zaloguj się</Link>
        </div>
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="hero-title">
          <span className={styles.heroGlow} aria-hidden="true" />
          <div className={styles.heroText}>
            <p className={styles.eyebrow}>NAUKA TWORZENIA Z AI</p>
            <h1 id="hero-title" className={styles.title}>Zbuduj własną aplikację z&nbsp;AI. Samodzielnie.</h1>
            <p className={styles.lead}>Opisz swój pomysł. Agent rozpisze plan krok po kroku i odpowie na pytania, które pojawią się po drodze.</p>
            <Link href={SIGNUP_PATH} className={styles.cta}>
              Zacznij za darmo <span aria-hidden="true" className={styles.ctaArrow} style={{ animationDelay: `${answerEnd.toFixed(2)}s` }}>→</span>
            </Link>
          </div>

          <figure className={styles.demo}>
            <figcaption className={styles.demoLabel}>Przykład</figcaption>
            <div className={`${styles.bubble} ${styles.bubbleUser}`}>
              <strong>Ty</strong>
              <p><Typed text={EXAMPLE_QUESTION} start={questionStart} step={questionStep} /></p>
            </div>
            <div className={`${styles.bubble} ${styles.bubbleAgent}`} style={{ animationDelay: `${(answerStart - 0.35).toFixed(2)}s` }}>
              <strong>LABA Super Agent</strong>
              <p><Typed text={ANSWER_INTRO} start={answerStart} step={answerStep} /></p>
              <ol>
                {ANSWER_STEPS.map((line) => {
                  const start = answerStart + answerOffset * answerStep;
                  answerOffset += wordCount(line);
                  return <li key={line}><Typed text={line} start={start} step={answerStep} /></li>;
                })}
              </ol>
            </div>
          </figure>
        </section>

        <section className={styles.section} aria-labelledby="problem-title">
          <h2 id="problem-title" className={`${styles.heading} ${styles.scrollTitle}`}><Words text="Od pomysłu do działającej aplikacji" /></h2>
          <div className={styles.compare}>
            <article className={`${styles.compareCard} ${styles.revealLeft}`}>
              <p className={styles.compareLabel}>Dziś</p>
              <p>Masz pomysł, ale nie wiesz, od czego zacząć. Poradniki zakładają wiedzę, której jeszcze nie masz, a pojedyncze odpowiedzi nie składają się w całość.</p>
            </article>
            <article className={`${styles.compareCard} ${styles.compareCardAgent} ${styles.revealRight}`}>
              <p className={styles.compareLabel}>Z agentem</p>
              <p>Opisujesz pomysł swoimi słowami i dostajesz plan. O każdy krok możesz dopytać, aż zrozumiesz, co robisz i dlaczego.</p>
            </article>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="skills-title">
          <h2 id="skills-title" className={`${styles.heading} ${styles.scrollTitle}`}><Words text="Co potrafi agent" /></h2>
          <ul className={styles.cards}>
            {SKILLS.map((skill) => (
              <li key={skill.title} className={styles.revealRise}>
                <div className={styles.card}>
                  <span className={styles.cardIcon}><SkillIcon name={skill.icon} /></span>
                  <h3>{skill.title}</h3>
                  <p>{skill.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="steps-title">
          <h2 id="steps-title" className={`${styles.heading} ${styles.scrollTitle}`}><Words text="Jak to działa" /></h2>
          <ol className={styles.steps}>
            {STEPS.map((step) => (
              <li key={step.title} className={styles.revealSlide}>
                <div className={styles.step}>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.section} aria-labelledby="audience-title">
          <h2 id="audience-title" className={`${styles.heading} ${styles.scrollTitle}`}><Words text="Dla kogo" /></h2>
          <ul className={styles.audience}>
            {AUDIENCE.map((item) => (
              <li key={item.title} className={styles.revealFade}>
                <div className={styles.audienceItem}>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="faq-title">
          <h2 id="faq-title" className={`${styles.heading} ${styles.scrollTitle}`}><Words text="Pytania i odpowiedzi" /></h2>
          <dl className={styles.faq}>
            {FAQ.map((item) => (
              <div key={item.q} className={`${styles.faqItem} ${styles.revealDrop}`}>
                <dt>{item.q}</dt>
                <dd>{item.a}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={`${styles.final} ${styles.revealUp}`} aria-labelledby="final-title">
          <h2 id="final-title" className={`${styles.finalTitle} ${styles.scrollTitle} ${styles.scrollTitleEnd}`}><Words text="Zacznij od jednego pytania" /></h2>
          <p>Załóż konto i kliknij gotowy przykład.</p>
          <Link href={SIGNUP_PATH} className={styles.cta}>Zacznij za darmo <span aria-hidden="true">→</span></Link>
        </section>
      </main>

      <footer className={styles.footer}>
        <span className={styles.brand}><span className={styles.brandMark} aria-hidden="true">✳</span>LABA Super Agent</span>
        <Link href="/login">Zaloguj się</Link>
      </footer>
    </div>
  );
}
