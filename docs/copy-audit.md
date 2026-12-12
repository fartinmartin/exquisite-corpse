# copy audit of the `loom` branch

Read-only audit. Nothing in the app was edited. Every proposal below is a proposal, not a change that was made.

Scope: user-visible strings under `apps/ecc/src` on branch `loom` (text nodes, aria-label, title, alt, placeholder, page titles, SEO/OG, error pages, `confirm()`/`prompt()` text, the closed page, the admin UI) plus the `packages/firestore` and `packages/loom` messages that can reach the UI. Voice baseline: the `firestore` branch (production).

How to read the counts: one row is one string or a tight group of related strings in the same spot (e.g. a row of admin buttons). The totals below are rows, not a character-level count, so treat them as accurate to within a few.

Findings in one paragraph: the loom rewrite kept most of the original voice. The error page, the closed page, the paused messages, the gallery description and nearly all of admin were carried over almost word for word. The AI-flavoured copy is a small cluster: the admin sign-in screen (`access.svelte`), a handful of cutesy replacements for plain labels (`reveal`, `meet it`, `tuck the tools away`, `couldn't unfold that one`), and a vocabulary drift (`third`, `creature`, `look`, `hearts`, `colour`) that the original site never used and that is applied inconsistently.

## 1. Voice guide (from the `firestore` branch)

Rules, with where each one shows up:

1. Everything is lowercase: buttons, headings, tooltips, error text, even the brand (`exquisite corpse club`, `ecc`). No sentence capitals anywhere in the UI.
2. Labels are bare verbs and nouns: `draw`, `gallery`, `help`, `save`, `undo`, `clear`, `download`, `more!`. Icon tooltips are one word. Nothing explains what the control already shows.
3. Public pages are cheerful and a little goofy, but concrete. Exclamation marks and emoticons are fine (`this is the first page! :)`, `pick a section to start drawing!`, `plz hold`, `checkout our masterpieces!`). The humour is a throwaway word, never a metaphor that needs decoding.
4. Errors are short, first-person-ish and blame nobody: `oop, this page does not exist!`, `sry, wrong`, `could not load sections`, `oop! there was an error..`.
5. The game's own words are `section`, `corpse`, `gallery`, `artist`, `top` / `middle` / `bottom`. `masterpiece` is the running joke. There is no `third`, `creature`, `look`, `heart`, `door`, `reveal` or `meet`.
6. Spelling is US in the UI (`add color swatch`). Separators are `▪` and `...`, not em dashes. The only em dash in the original is the glue between an error and `click to try again` in the save modal.
7. Admin is dry and functional, and says the same words every time: `nothing yet`, `nothing matches`, `request failed`, `site mode: open`, `set by the budget hook`, `repaired references`.
8. The app talks about itself as `we` when something is wrong for visitors (`we've hit our limit for the month. we'll be back soon!`) and otherwise says nothing about itself. It is never a place you are a member of.

Three real quotes:

- `oop, this page does not exist!` then `best head back home` (`routes/+error.svelte` on `firestore`)
- `wait, i'm not done drawing` (save modal on `firestore`)
- `we've hit our limit for the month. we'll be back soon!` (`lib/server/closed-page.ts` on `firestore`)

## 2. Patterns found

Counts are rows in the table below (see the note above about what a row is).

| pattern                                                                                             | rows          | examples                                                                                                                                          |
| --------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| vocabulary the original never used: `third`, `creature`, `look` (for gallery), `hearts` (for likes) | 15            | `pick a third`, `next creature`, `look`, `hearts`                                                                                                 |
| cutesy conceit where a plain label works                                                            | 7             | `the club's own door`, `who's there?`, `reveal`, `meet it`, `tuck the tools away`, `couldn't unfold that one`, `at a glance`                      |
| over-explaining or leaking architecture                                                             | 3             | `liking is saved in your own atproto account, so sign in to like.`, `your atproto handle`                                                         |
| `club` meaning the app                                                                              | 2             | `the club's own door`, `drawings by @x in the exquisite corpse club.`                                                                             |
| UK spelling against the original's US (`colour`)                                                    | 4             | `colour 3`, `+ colour`, `add a colour`                                                                                                            |
| internal-sounding server errors shown to users                                                      | 2             | `Sibling section $id is missing or the wrong type`, `Drawing is too large to store (…)`                                                           |
| `not X` framing                                                                                     | 3 (1 flagged) | `not this account` (flagged). `not an error (left behind…)` and `this can't be undone; hiding can.` are functional and from the original, so kept |
| em dash                                                                                             | 1             | `that didn't save — try again?`                                                                                                                   |
| inconsistent terms inside admin                                                                     | 3             | `creatures` / `corpses`, `hearts` / `likes`, `third` / `type`                                                                                     |
| triplets, `simply`, `just`, `gently`, `seamless`, hushed or grand tone                              | 0             | none found in visible strings                                                                                                                     |

Visible `stamp`, `paper`, `door`, `circled` do not appear in any rendered text. They are CSS class and design-system names only. The one visible `door` is the access eyebrow. `lib/corpse/backs.ts` has labels like `no peeking stamp` and `security envelope`, but they are never rendered. `PROMPTS` in `lib/corpse/types.ts` (`heads, hats, horizons`) is not used anywhere.

Not user-visible, so not counted: the OG card images contain no text (they are drawings only; `packages/core/src/og.ts` renders no strings).

## 3. Inventory

Only rows that are not plain KEEPs are listed in full. KEEPs are collapsed to a count per group, with a note where one is worth mentioning.

### site chrome (routes/+layout.svelte, +error.svelte, seo.svelte, app.html)

21 strings: 20 KEEP, 1 REWRITE, 0 CUT.

| file:line                   | string | verdict       | why / proposal                                                                                                                        |
| --------------------------- | ------ | ------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `routes/+layout.svelte:194` | look   | REWRITE, done | renames the original 'gallery' (page title, seo title and the draw page's own 'see the gallery' still say gallery). Proposal: gallery |

Worth noting among the KEEPs:

- `routes/+error.svelte:12` oop,: carried over from the original
- `routes/+error.svelte:13` this page does not exist! / an error occurred!: original
- `routes/+error.svelte:14` best head back home: original
- `lib/seo.svelte:18` an online collaborative drawing game. ✏️: original
- `lib/seo.svelte:25` {site} ▪ {title}: original separator
- `lib/server/closed-page.ts:10` we've hit our limit for the month. we'll be back soon!: original
- `lib/server/closed-page.ts:11` we're temporarily closed. back soon!: original
- `lib/site-mode.ts:21` we've hit our limit for the month, so drawing is paused. the gallery is still open!: original
- `lib/site-mode.ts:22` drawing is paused for a bit. the gallery is still open!: original

### home and corpse page (creature-view, creature-sheet, printed, corpse/[rkey])

11 strings: 10 KEEP, 1 REWRITE, 0 CUT.

| file:line                            | string                                          | verdict       | why / proposal                                                                |
| ------------------------------------ | ----------------------------------------------- | ------------- | ----------------------------------------------------------------------------- |
| `lib/fresh/creature-view.svelte:157` | random (button), aria-label 'a random creature' | REWRITE, done | 'creature' is new vocabulary (see D1). Proposal: aria-label 'a random corpse' |

Worth noting among the KEEPs:

- `routes/corpse/[rkey]/+page.svelte:27` an exquisite corpse drawn by {a, b, and c}!: og/meta description
- `lib/fresh/printed.svelte:21` exquisite corpse club · no. {id}: back-of-sheet print, fine as a design detail
- `lib/corpse/fold.svelte:395` css content "no peeking!": has the owner's voice

### section page and artist page (@[handle])

17 strings: 9 KEEP, 8 REWRITE, 0 CUT.

| file:line                                 | string                                                          | verdict       | why / proposal                                                                                 |
| ----------------------------------------- | --------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------- |
| `routes/@[handle]/[rkey]/+page.svelte:22` | a {top} third of an exquisite corpse!                           | REWRITE, done | 'third' is new vocabulary. Proposal: the {top} section of an exquisite corpse!                 |
| `lib/fresh/section-player.svelte:143`     | aria-label 'back to the third on its own' / 'previous creature' | REWRITE, done | 'third', 'creature'. Proposal: 'back to the section' / 'previous corpse'                       |
| `lib/fresh/section-player.svelte:173`     | aria-label 'next creature'                                      | REWRITE, done | vocab. Proposal: 'next corpse'                                                                 |
| `lib/fresh/section-player.svelte:181`     | couldn't unfold that one, try again?                            | REWRITE, done | 'unfold' conceit where a plain error will do. Proposal: couldn't load that one, try again?     |
| `lib/fresh/section-player.svelte:186`     | in {n} creature(s), swipe to see them/it                        | REWRITE, done | vocab. Proposal: in {n} corpse(s), swipe to see them                                           |
| `lib/fresh/section-player.svelte:188`     | not in a creature yet                                           | REWRITE, done | vocab. Proposal: not in a corpse yet                                                           |
| `routes/@[handle]/+page.svelte:15`        | drawings by @{handle} in the exquisite corpse club.             | REWRITE, done | 'in the club' makes the app a place you're a member of. Proposal: sections drawn by @{handle}. |
| `routes/@[handle]/+page.svelte:22`        | {n} third(s)                                                    | REWRITE, done | vocab. Proposal: {n} section(s)                                                                |

### actions under a drawing (lib/fresh/actions.svelte)

5 strings: 4 KEEP, 1 REWRITE, 0 CUT.

| file:line                      | string                                                           | verdict       | why / proposal                                                                                          |
| ------------------------------ | ---------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------- |
| `lib/fresh/actions.svelte:138` | liking is saved in your own atproto account, so sign in to like. | REWRITE, done | explains the architecture in a place that wants one verb, and names atproto. Proposal: sign in to like. |

### sign-in (lib/fresh/sign-in.svelte, login, oauth, session)

9 strings: 6 KEEP, 3 REWRITE, 0 CUT.

| file:line                            | string                                                 | verdict       | why / proposal                                                                                  |
| ------------------------------------ | ------------------------------------------------------ | ------------- | ----------------------------------------------------------------------------------------------- |
| `lib/fresh/sign-in.svelte:22`        | your atproto handle                                    | REWRITE, done | protocol jargon in the label. Proposal: your handle (placeholder already shows you.bsky.social) |
| `routes/login/+server.ts:10`         | enter your atproto handle                              | REWRITE, done | Proposal: enter your handle                                                                     |
| `routes/oauth/callback/+server.ts:9` | this sign-in didn't start in this browser; start again | REWRITE, done | semicolon, stiff. Proposal: this sign-in didn't start in this browser. try again                |

### gallery (routes/gallery/+page.svelte)

5 strings: 4 KEEP, 1 REWRITE, 0 CUT.

| file:line                        | string             | verdict       | why / proposal                                               |
| -------------------------------- | ------------------ | ------------- | ------------------------------------------------------------ |
| `routes/gallery/+page.svelte:19` | creatures (filter) | REWRITE, done | vocab; original filter was 'full corpses'. Proposal: corpses |

Worth noting among the KEEPs:

- `routes/gallery/+page.svelte:71` checkout our masterpieces!: original, verbatim (including 'checkout')
- `routes/gallery/+page.svelte:20-22` tops / middles / bottoms (filters): original wording in prev-next
- `routes/gallery/+page.svelte:104` more / …: original 'more!'

### draw page (routes/draw/+page.svelte)

22 strings: 17 KEEP, 5 REWRITE, 0 CUT.

| file:line                      | string                          | verdict       | why / proposal                                                                            |
| ------------------------------ | ------------------------------- | ------------- | ----------------------------------------------------------------------------------------- |
| `routes/draw/+page.svelte:213` | pick a third                    | REWRITE, done | 'third'. Original: 'pick a section to start drawing!'. Proposal: pick a section           |
| `routes/draw/+page.svelte:263` | reveal / …                      | REWRITE, done | name-the-drama button. Original: 'save & show me our masterpiece!'. Proposal: save        |
| `routes/draw/+page.svelte:272` | meet it                         | REWRITE, done | cutesy. Proposal: see it                                                                  |
| `routes/draw/+page.svelte:128` | couldn't fetch the other thirds | REWRITE, done | 'thirds'. Original: 'could not load sections'. Proposal: couldn't load the other sections |
| `routes/draw/+page.svelte:171` | that didn't save — try again?   | REWRITE, done | em dash. Proposal: that didn't save. try again?                                           |

Worth noting among the KEEPs:

- `routes/draw/+page.svelte:196` (no description set): original had 'create your very own masterpiece!'; falls back to the default now
- `routes/draw/+page.svelte:219` someone else has drawn the other two: only place the game's rule is stated now (help modal is gone). See D5

### drawing tools (lib/fresh/tools.svelte)

10 strings: 5 KEEP, 5 REWRITE, 0 CUT.

| file:line                            | string                                              | verdict       | why / proposal                                                      |
| ------------------------------------ | --------------------------------------------------- | ------------- | ------------------------------------------------------------------- |
| `lib/fresh/tools.svelte:93,201`      | aria-label 'colour {n}'                             | REWRITE, done | British spelling; the original UI says 'color'. Proposal: color {n} |
| `lib/fresh/tools.svelte:102`         | aria-label 'add a colour'                           | REWRITE, done | spelling. Proposal: add color                                       |
| `lib/fresh/tools.svelte:160`         | + colour                                            | REWRITE, done | spelling. Proposal: + color                                         |
| `lib/fresh/tools.svelte:156,176,194` | aria-label 'colour and size' / 'colour'             | REWRITE, done | spelling. Proposal: color and size / color                          |
| `lib/fresh/tools.svelte:151`         | aria-label 'show the tools' / 'tuck the tools away' | REWRITE, done | 'tuck away' is twee. Proposal: show tools / hide tools              |

### draw/section validation and server errors (reach the UI)

10 strings: 8 KEEP, 2 REWRITE, 0 CUT.

| file:line                               | string                                                  | verdict       | why / proposal                                                                                                                                   |
| --------------------------------------- | ------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/firestore/src/sections.ts:26` | Sibling section $id is missing or the wrong type        | REWRITE, done | capitalised, leaks an id, shows in the draw page's error line via draw.remote.ts:85. Proposal: one of the other sections is missing. start over? |
| `packages/firestore/src/sections.ts:36` | Drawing is too large to store ($kb KB, limit $limit KB) | REWRITE, done | capitalised, internal tone, shows via draw.remote.ts:86. Proposal: that drawing is too big to save ({kb} kb, limit {limit} kb)                   |

### admin shell and sign-in (routes/admin/+layout.svelte, access.svelte)

7 strings: 4 KEEP, 2 REWRITE, 1 CUT.

| file:line                       | string              | verdict       | why / proposal                                                                                                      |
| ------------------------------- | ------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------- |
| `routes/admin/access.svelte:14` | the club's own door | CUT, done     | the example Martin flagged: a conceit that explains nothing, and 'club' means the app. Proposal: delete the eyebrow |
| `routes/admin/access.svelte:16` | not this account    | REWRITE, done | 'not X' framing that makes a line out of a plain fact. Proposal: not an admin                                       |
| `routes/admin/access.svelte:22` | who's there?        | REWRITE, done | doorbell flourish on a login. Original: bare 'password' field and 'log in' button. Proposal: admin sign-in          |

### admin overview (routes/admin/+page.svelte)

11 strings: 6 KEEP, 5 REWRITE, 0 CUT.

| file:line                       | string                                                                   | verdict       | why / proposal                                                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------ | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `routes/admin/+page.svelte:99`  | at a glance                                                              | REWRITE, done | small filler eyebrow. Proposal: totals                                                                                                                                                  |
| `routes/admin/+page.svelte:102` | creatures (stat)                                                         | REWRITE, done | elsewhere in admin it's 'corpses'. Proposal: corpses                                                                                                                                    |
| `routes/admin/+page.svelte:108` | hearts (stat)                                                            | REWRITE, done | the rest of admin says 'likes'. Proposal: likes                                                                                                                                         |
| `routes/admin/+page.svelte:120` | {n} sections ▪ {n} creatures                                             | REWRITE, done | vocab. Proposal: {n} sections ▪ {n} corpses                                                                                                                                             |
| `routes/admin/+page.svelte:155` | checks that every corpse still shows all three of its thirds. read-only. | REWRITE, done | 'thirds'. Original: 'checks that corpses and sections point at each other correctly. read-only until you repair.' Proposal: checks that every corpse has all three sections. read-only. |

### admin activity, data check, browser, item panel

18 strings: 17 KEEP, 1 REWRITE, 0 CUT.

| file:line                                     | string                                          | verdict       | why / proposal                                                           |
| --------------------------------------------- | ----------------------------------------------- | ------------- | ------------------------------------------------------------------------ |
| `routes/admin/browser.svelte:331,345,360,375` | show / view / third / sort (sheet group labels) | REWRITE, done | 'third' is the only admin label using the new vocabulary. Proposal: type |

Worth noting among the KEEPs:

- `routes/admin/integrity.svelte:25,27,42,44` broken corpse panels / sections in no corpse, plus the two note lines: second note is 'not an error (…)': a 'not X' but functional and from the original
- `routes/admin/browser.svelte:302` search title, artist or id (or paste a link): original

## 4. Decisions for the owner

- **D1. `corpse` or `creature`?** The original site says corpse everywhere. loom's home, gallery filter, aria-labels and section player say `creature`, while admin, the seo descriptions and the error messages still say `corpse`. Pick one. My recommendation is `corpse` (it is the name of the thing, and it is the product's joke), and `creature` stays only as a code name.
- **D2. `section` or `third`?** Same split: `third` in the draw page, artist page and some aria-labels, `section` in the gallery description's original and in admin. Recommendation: `section` in text people read, which is also what the original used.
- **D3. `gallery` or `look`?** The nav says `look`, the page title is `gallery`, the draw page says `see the gallery`. Recommendation: `gallery`.
- **D4. What to call the app account in user-facing text.** There is no user-visible text for it today (the rename to "app account" is code-only), so nothing needs to change. The only user-visible `club` that means the app is the access eyebrow and the artist page description. If something ever has to refer to the app, `we` (as on the closed page) or just `exquisite corpse club` as the name are both fine. Avoid `the club`.
- **D5. Onboarding.** The `firestore` branch had a help modal that explained the game in three short lines. loom dropped it. The only remaining explanation is `someone else has drawn the other two` on the draw picker, and the home page has `tap the drawing to see who drew it`. Decide whether the game's rule needs a home (one line on the pick screen would do, e.g. `you draw one section, someone else draws the other two`).
- **D6. Keep the stamp / paper / circled vocabulary?** It is only used in class names, never in rendered text, so it costs nothing to keep. If a visible label ever uses it (for example a `stamp` word on a button), flag it then.
- **D7. `atproto` in the UI.** The sign-in label and the like prompt say `atproto`. Most visitors will not know the word. Either drop it from the UI or write `bluesky` if that is the realistic audience. Recommendation: `your handle`, with the `you.bsky.social` placeholder doing the explaining.
- **D8. Admin sign-in screen.** Everything on it is a rewrite candidate. The original had one `password` field and a `log in` button; a plain `admin` heading, the sign-in form and the `{handle} isn't on the admin list.` line cover every state.
- **D9. Spelling.** The original UI uses `color` but its server errors use `not authorised`. Pick US or UK for the whole app; at the moment loom mixes both in the UI (`colour` in the toolbar, `color` in the original and in CSS).

## 5. Applied

Every REWRITE and CUT row above is done. Owner decisions:

- Terminology is corpse / section / gallery everywhere user-visible. The nav label `look` is now `gallery`; the route is unchanged.
- D1, D2, D3: corpse, section, gallery. D7: `atproto` is gone from user-facing text (sign-in label, like prompt, login error); `your handle` it is.
- D8: admin sign-in is a plain `admin sign-in` heading and `not an admin`; the eyebrow is deleted along with its unused CSS rule.
- D9: US spelling in visible copy (`color`). CSS classes and identifiers (`colours`, `creature`, `third`) are untouched.
- D5: the help modal stays as the existing one-line rule on the pick screen (`someone else has drawn the other two`).
- Server errors: the audit points at `@ecc/firestore`, but the app imports `@ecc/loom`, so both were reworded. `SiblingSectionError` no longer takes an id (it never showed in the message). The loom fallback title word `creature` is now `corpse`. `loom.test.ts` asserts the new text.
