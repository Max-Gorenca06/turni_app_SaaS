# TurniCloud.PRO

Applicazione web SaaS multi-azienda per la pianificazione dei turni, la gestione delle assenze, il timbratore presenze e l'app mobile dedicata a dipendenti e responsabili.

Pubblicata come sito statico su **GitHub Pages** e collegata a **Supabase self-hosted** (Oracle Cloud).

## Pagine principali

- `index.html` — Landing page, Dashboard attività e Griglia turni desktop.
- `app_dipendente.html` — App PWA mobile (Dipendenti + Modalità Capo con editor turni dinamico, conferme, presenti e richieste).
- `onboarding.html` — Configuratore guidato per creare nuovi clienti (settori, turni, reparti e moduli).
- `superadmin.html` — Pannello SuperAdmin (aziende, abbonamenti, moduli, email SMTP ed eliminazione aziende).
- `richiesta_assenze.html` — Link pubblico per le richieste di ferie/assenze dello staff.
- `timbratore.html` — Pagina pubblica di timbratura ingresso/uscita.
- `presentazione.html` — Scheda di presentazione commerciale delle funzionalità.

## Struttura delle cartelle

- `css/` — Foglio di stile condiviso (`css/style.css`).
- `js/config.js` — Configurazione Supabase centralizzata.
- `js/pages/` — Script principali delle pagine (`dashboard.js`, `app_dipendente.js`, `onboarding.js`, `superadmin.js`).
- `js/modules/` — Moduli riutilizzabili (`auth.js`, `boss_overview.js`, `export.js`, `notifications.js`, `stats.js`, `timbrature.js`).
- `vendor/` — Librerie JavaScript/CSS salvate in locale (nessuna dipendenza da CDN esterni).
- `assets/` — Icone PWA e immagini di presentazione.
- `supabase/functions/` — Edge Functions (`send-email`, `send-push`).
- `sql/` — Script SQL di migrazione/backup locali (ignorati da Git via `.gitignore`).
