# LABA Super Agent

Opis tożsamości produktu. Wszystko, co pokazujemy ludziom (strona powitalna, ikona, obraz
podglądu linku, manifest, ekrany aplikacji), wynika z tego pliku. Spisany 2026-12-08 na podstawie
strony powitalnej (`app/landing.tsx`), bo wcześniej taki plik nie istniał.

## Nazwa

- Pełna: **LABA Super Agent**
- Krótka (ikona na telefonie, manifest): **LABA**
- Znak: gwiazdka ✳ (osiem ramion) w zaokrąglonym kwadracie w kolorze akcentu.

## Hasło i opis

- Hasło główne: **Zbuduj własną aplikację z AI. Samodzielnie.**
- Nadtytuł: NAUKA TWORZENIA Z AI
- Opis jednym zdaniem: Opisz swój pomysł. Agent rozpisze plan krok po kroku i odpowie na pytania,
  które pojawią się po drodze.
- Dla kogo: osoby, które chcą samodzielnie zbudować aplikację lub SaaS z pomocą AI, także bez
  doświadczenia w programowaniu.

## Kolory

Zmienne w `app/globals.css` (`light-dark(jasny, ciemny)`):

| Rola | Jasny | Ciemny |
|---|---|---|
| Akcent (`--accent`) | `#0f6b5c` | `#80d8be` |
| Tło strony (`--page`) | `#f5f7f4` | `#121c17` |
| Powierzchnia (`--surface`) | `#ffffff` | `#19271f` |
| Tekst (`--ink`) | `#1c302c` | `#e4eee8` |
| Tekst pomocniczy (`--muted`) | `#596c66` | `#b1c2b8` |
| Linie (`--line`) | `#dce5e0` | `#3e5549` |

Kolor motywu przeglądarki i ikony: akcent `#0f6b5c`, tło `#f5f7f4` (jasny) / `#121c17` (ciemny).

## Charakter

- Spokojny, zielony, dużo powietrza; zaokrąglone karty (promień 12-24 px), cienkie linie.
- Język: po polsku, zwykłymi słowami, na „Ty”. Krótkie zdania, bez żargonu (nie „embedding”,
  nie „needs_review”). Mówimy, co się stało i co zrobić dalej.
- Agent jest pomocnikiem, nie maszyną: w rozmowie podpisuje się „Agent”.
- Szczerość: gdy czegoś nie wiemy, piszemy „brak danych”, a nie zero.
