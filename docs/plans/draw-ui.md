# Draw page: UI and UX

**Goal:** make drawing a third feel as considered as looking at creatures.

**How we work (2026-11-28):** one question per round. Distinct options on a
temporary, uncommitted page under `routes/fresh/lab/`, each one usable (a real
canvas), picked by letter, applied, then the page is deleted. (The workshop was
committed to `fresh` and removed at promotion, on `fresh-promote`.)

**Fixed:** the 3:1 third and the saved stroke format, so existing creatures
keep working. (Pencil pressure would be the exception: format and thumbnail
renderer.)

## Rounds

1. **Look of the controls** (open): colours, brush size, "done", the way back.
   `lab/tools`; the choices are in the address (`?c=&s=&d=&b=`).
2. Room: how big the drawing can be (portrait phones, desktop).
3. The join: what shows of your neighbours, and how easy it is to connect.
4. Tool layout: dock, rail, colour sheet.
5. Feel: smoothing, pressure.
6. The ends: picking a third, signing.

## Resume here

- [ ] Round 1: pick from the `routes/fresh/lab` workshop (on `fresh`), apply to
      `lib/fresh/tools.svelte` (desktop line and phone dock) and the draw page.
- [ ] Owner playtest on phone, iPad and laptop; note what bugs them.
