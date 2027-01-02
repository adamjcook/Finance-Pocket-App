# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(Installable PWA, used almost entirely as a phone app from the Android home screen in Chrome. Mobile web, not native.)

## Users

Two people: the owner and their partner. FinPair is a private tool for this one couple and there are no plans to open it to anyone else. Both use it on their own phones, often sitting together. The copy can assume them: UK banking, pounds, a monthly payday, a shared debt to clear and shared savings to grow.

## Product Purpose

It gives the two of them one honest, shared picture of their money: how close they are to clearing their combined credit-card debt, how their savings and investments are growing, and where any other accounts stand. Success means both phones show the same numbers, updating them takes a minute, and the picture keeps them motivated month after month.

## Positioning

There's no server and no cloud account. All data lives on the two phones. They link by showing each other QR codes once; after that, if the couple's own Worker is set up, they keep each other up to date through it automatically, end-to-end encrypted (the Worker holds only a copy it can't read). QR sync remains for linking and as the fallback. The tool is built around how this couple actually banks: they switch banks for deals (aliases carry an account's history across the switch), they have 0% card deals with end dates, and they update everything around payday.

## Operating Context

- **Main ritual: the payday check-in.** The first time each phone opens Home in a payday nobody has updated yet, payday takes over the screen once ("It's payday!", **Update balances** or **Not now**); after that Home's gold-edged payday card is the reminder. Each has their own payday (one on the working day on or before the 24th, paid first thing; the other on the working day before the last working day, when Monzo pays early from 4pm), set in Settings → Paydays, and each phone gets a reminder on its owner's payday. The payday window runs from the earlier payday to the 2nd of the next month (or the next working day), so the bills that go out on the 1st and 2nd (a loan payment, say) are part of it; whenever either of them updates in it, they open Accounts, tap **Update**, type in the balances that changed, and save. Home's payday summary adds every update in the window into one picture of how the two of them did (did debt go down, did savings go up?), with net worth as its one big figure (and the only green one). While payday is on, net worth and Home's cards report the same whole-payday change; afterwards the summary goes, leaving its total beside net worth ("Our November payday: up £350") until the next one. It never says who updated or whose pay is still to come.
- **Sync session:** they sit together. One phone shows a loop of QR codes and the other scans it, then they swap: the first phone's button says so ("Now scan Sam's screen"), and that scan finishes the sync. Both phones then display a 6-character check code, and matching codes mean the phones are identical.
- **Between paydays:** occasional glances. A Trading 212 account updates itself daily through the Worker.
- **Reminders:** payday, 0% deals ending (30, 7 and 1 days before, and on the day), and a Trading 212 drop of 5% or more over a week.
- Offline-first. A typical session is short and one-handed on a phone.

## Capabilities and Constraints

- Accounts: credit cards, savings and investments, current accounts, and others. Each has an owner (who it belongs to is hidden in the list) and an optional goal: a target amount and date for savings, or a pay-off date for debt. Cards can have a 0% deal end date.
- Pensions and children's Junior ISAs are their own account types: each gets its own Accounts group and check-in line (under the summary's net worth total, which adds up only cards, loans and savings), and can have a goal. Neither counts in net worth: the pension can't be used yet, and the ISA is the child's money. On Home they share one compact "Held apart" card, a row per account (so another child adds a line, not a card), and each row opens that account's own short page, where a "So far / Looking ahead" switch swaps its real history and goal for its prediction. Their milestones show in the check-in but don't make a month "nicely done"; pensions get 100 days before looking out of date. "Looking ahead" shows where it could get to (a pension by an age they choose, a Junior ISA by the child's 18th birthday) from a date of birth (each partner's, and their retirement age, set once in Settings; a child's on their Junior ISA), what's paid in each month and an assumed growth rate (5% by default, 2–8% shaded), in today's money after 2.5% inflation. These settings live on the account, so both phones show the same prediction. With two or more pensions, "Our pension pot" comes first, with a page of its own on the same switch, leading on to each pension (by its own name, never partner against partner): what they hold together now, and what the two of them could have for retirement, adding up each pension at its own age (the State Pension isn't included). On Home the pot is a card of its own, a headline total with its pensions branching off it, so it never reads as another account or as the heading for a Junior ISA, which keeps its own card.
- Balances are an append-only history stored as integer pence. Accounts shows balances as plain text, and they can only be edited through **Update**. A mistaken entry can be undone from Settings.
- Debt progress is measured against peak recorded debt or a starting figure they set (shown as a progress ring and a trend chart). Savings show a 30-day change. Charts can be scrubbed by sliding.
- Account photos: each account can have a small round photo (positioned and zoomed on its form), shown on Accounts, Home's goal and Held apart rows, and Held apart; without one, its type's icon shows. Photos follow an account to a new bank, and travel by automatic sync and in backups, never by QR code.
- Bank switches ("alias" in the code): "Move to a new bank" on an account makes the new account, carries over its owner, goal and prediction settings, archives the old one, and offers Undo. The name stays and is shown everywhere, with the bank underneath; the chart carries on. A balance transfer is never celebrated as "paid off".
- Sync is a full-state merge: last write wins per record, and histories are combined as append-only unions. Repeating a sync is safe.
- "Our story so far" (`#/story`, linked from the bottom of Home): a timeline of every good moment worked out from the shared history (where it began, each year, cards paid off, goals reached, new lows in debt, net worth milestones, bank switches). Nothing extra is stored or synced, so both phones tell the same story. Home's debt card shows the pay-off month at the last three months' pace, and once there are six months of history the news line can compare with six months ago, and a year ago once there's a year (one line, only the comparisons that are good news, at most monthly).
- Copy uses the partner's name ("Scan Sam's screen") once a phone knows whose it is; "your partner" only before then.
- JSON backup export and import.
- Optional `finpair-t212` Cloudflare Worker: daily 9pm reading of one Trading 212 account, web-push reminders (including "your partner just updated"), and automatic sync between the phones, end-to-end encrypted with a key that only ever travels phone to phone in the QR codes. It's the only thing that leaves the phones.
- Dev build (`develop` branch, workers.dev) has a yellow "DEV BUILD" banner and mock data. Production is GitHub Pages from `main`.
- Stack: Vite, TypeScript, Preact, IndexedDB (`idb`), `qrcode` and `jsqr` (or BarcodeDetector), `vite-plugin-pwa`. Font: Figtree Variable (chosen Nov 2026, replacing Inter).
- Terminology in use: Home, Accounts, Update, Sync, Settings, Goals, "Move to a new bank", "Bank switches", check code, "Show my data", "Scan partner's screen", "0% deal ends", "Whose is it?".

## Brand Commitments

- Name: the app is called **MC Bank** on the phones (the dev build is "MC Bank Dev"); the project and repository are still FinPair.
- Icon and logo: an interlocking **MC** monogram (Figtree, weight 350) inside a thin white ring on deep green `#2f5e48`, built from one source by `scripts/gen-monogram.py` (home-screen icons and the in-app logo). Inside the app the icon's green owns actions and "where you are" (main buttons, the selected tab, switches, focus, selection). The page, cards and greys are neutral, so green never becomes the background; teal-green and amber are the data colours: progress and what's owed.
- Voice: plain British English, and **warmer** than the current copy. It's personal to the two of them, celebrates milestones (a card paid off, a goal reached, a new low in debt), and stays encouraging. It never preaches or shames about money, and it never says anything that would make one partner feel blamed. Keep it short: a note under a setting or field is one sentence, and only says what the control doesn't; say a thing once, where it's needed. "Not in net worth" is the one phrase for that, optional fields carry the Optional tag, apostrophes are curly, and there are no em dashes.

## Evidence on Hand

- Real usage only: this couple's own accounts and history live on their phones. There's no testimonial, customer, or marketing material, and none should be invented.
- Mock data for the dev build: `src/dev/mockData.ts`.
- Starter quotes: `src/logic/wisdom.ts`.
- Screenshot script: `scripts/screenshots.mjs`.

## Product Principles

1. **One honest picture, shared.** Both phones must agree. Never show a number that could differ between them, and make agreement visible.
2. **The payday check-in is the hero flow.** Getting from opening the app to "updated, and here's how we did" should take as little friction as possible.
3. **Always "us", never a scorecard.** Nothing compares what each partner contributed or points out who hasn’t updated. Totals, milestones and payday summaries are about the two of them together.
4. **Nothing leaves the phones** unless they opted in, and say plainly what does.
5. **Mistake-proof and calm.** History is append-only, undo is available, and errors are never frightening.
6. **Make progress feel good.** Debt going down and savings going up are worth celebrating together, warmly and without nagging.

## Accessibility & Inclusion

Every tap target is at least 48 × 48 px, the size Android asks for. The same rule holds in Gym Tracker and Pot Filler. Icon buttons and fields are drawn at 48 px; smaller-looking controls (small pills, back links, segments, the switch) keep their look and carry an invisible 48 px hit area (see "tap targets" in `src/styles/base.css`).

Existing practice to keep: ARIA labels on charts, rings, and inputs, and a per-phone theme: dark by default, with Light, or System to follow the phone's own setting.
