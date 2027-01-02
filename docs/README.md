# Docs index

Code style, domains, naming, state, errors, testing, git and branching, and repo layout live in the global `conventions` skill, not in this repo. Only what is specific to exquisite corpse club is documented here. The repo itself is described in [`../AGENTS.md`](../AGENTS.md).

**The active plan is [`plans/loom-backend.md`](plans/loom-backend.md):** the atproto rewrite on loom, with a "Resume here" at the top of each phase.

| Doc                                                                  | State      | Subject                                                                                                                                   | Last touched |
| -------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| [`plans/loom-backend.md`](plans/loom-backend.md)                     | current    | loom as the atproto backend: phases 0–7 built; Phase 8 bulk import verified, cutover pending                                              | 12-13        |
| [`plans/loom-alpha.6.md`](plans/loom-alpha.6.md)                     | current    | deploying on loom alpha.6: the old-outbox check before the first deploy, and what the flush function logs                                 | 12-29        |
| [`plans/loom-rebuild-migration.md`](plans/loom-rebuild-migration.md) | draft      | replacing the hand-written rebuild with loom's `repoIndex`: the data migration it needs, not yet run                                      | 12-28        |
| [`plans/refactor.md`](plans/refactor.md)                             | blocked    | Core merge, component kit and state refactor verified. Firestore removal awaits the final delta and cutover.                              | 12-13        |
| [`plans/phase-8-import-runbook.md`](plans/phase-8-import-runbook.md) | current    | the Phase 8 import for the owner: export Firestore, rehearse on `ecc-loom`, bulk import, cutover delta, with undo and rate-limit handling | 12-12        |
| [`copy-audit.md`](copy-audit.md)                                     | draft      | read-only audit of the app's user-visible copy against the `firestore` voice; proposals, none applied                                     | 12-11        |
| [`plans/draw-ui.md`](plans/draw-ui.md)                               | draft      | draw page UI/UX, one question per round; round 1 still open, written for the `2027` design work                                           | 12-11        |
| [`plans/fresh.md`](plans/fresh.md)                                   | historical | the decision to make the `/fresh` prototype the site, promoted on the `2027` branch                                                       | 12-11        |
| [`plans/admin-rebuild.md`](plans/admin-rebuild.md)                   | historical | the admin rebuild, shipped on `firestore` and re-skinned on `2027`; the report button is deferred                                         | 12-10        |
| [`plans/firestore-migration.md`](plans/firestore-migration.md)       | historical | porting the live Nuxt site to SvelteKit on Firestore; done, production runs it                                                            | 11-29        |

**States:** _current_: accurate now. _expiring_: accurate for what it describes, but that subject is being replaced. _historical_: kept for the reasoning behind a decision, not as a description of anything currently built. _draft_: proposed or in progress, not yet reviewed or finished.
