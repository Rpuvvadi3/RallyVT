# Runbook: applying migrations 004 and 005 to the shared Neon database

**Goal:** add the tables for Event Drafts (004) and Groups, Chat and Group Events (005) without touching existing team data.
**Do not start without the approval in section 1.** Nothing in this runbook has been run on Neon; every step was rehearsed on a disposable local
database (section 9).

## 1. Approval and roles
- **Approval:** all four teammates agree in the team chat (link or screenshot the message). Pick a quiet window (nobody using the app) and do it
  **at least a day before the demo (by Nov 3)**, so there is time to fix problems.
- **Operator:** one person with Neon access runs every command. **Observer:** a second person watches the screen and ticks the checklist.
- Never paste or print the database connection string. The tools read it from `server/.env` themselves.

## 2. What each migration creates (both are additive: `CREATE ... IF NOT EXISTS`, no existing table is altered)
| File | Creates |
|---|---|
| `004_event_drafts.sql` | `event_drafts`: one saved Create Event form per user (private to that user) |
| `005_groups.sql` | `groups`, `group_members`, `group_messages` (chat), `group_events` (links a group to an existing event) + their indexes |

Each file runs as one all-or-nothing batch: if it errors, nothing from that file is applied.

## 3. Step A: check the existing Neon schema (read-only)
```
cd server
npm run db:snapshot -- --out $env:TEMP\rally-before.json        # PowerShell  (bash: --out /tmp/rally-before.json)
```
- The output must say **`Target: NON-LOCAL (shared) database (read-only)`**. If it says LOCAL, your shell has a local `DATABASE_URL` set: close it and open a fresh terminal.
- Expect the 7 tables from migrations 001-003 (`users, profiles, events, event_rsvps, event_invites, event_saves, email_verifications`) with sensible row counts
  and **`Tables from migrations 004/005 present: (none yet)`**.
- **STOP and ask the team** if an expected table is missing or a 004/005 table already exists.
- Also run once in the Neon SQL editor: `select version();` (needs PostgreSQL 13+) and `select extname from pg_extension;` (needs `postgis`, which migration 002 already required).
- The snapshot file holds only row counts and hashes (no student data). Keep it outside the repo and delete it after the demo.
- Run it twice, a minute apart. The two results must match; if counts move, someone is using the app. Wait for a quiet window.

## 4. Step B: set up and verify a recovery point (do not continue until this is done)
In the Neon console (menu names may differ slightly):
1. **Create a branch of the current main branch** named like `pre-groups-2026-11-03`. This is an instant copy of the database as it is now. It contains real student data:
   do not share its connection string, and delete the branch after the demo.
2. **Verify it:** note the branch's created time; as the operator, run `npm run db:snapshot -- --compare $env:TEMP\rally-before.json` with `DATABASE_URL` set to the
   branch's connection string for that one command only (then close the terminal). It must print `OK: all 7 existing tables are identical`.
3. **Point-in-time restore:** in the project's settings, check the restore (history retention) window and make sure it covers today. Write down the exact UTC time just before Step C.
4. Agree now, out loud, who decides to restore and how (Neon console: restore the main branch to the recovery branch or to that timestamp).

## 5. Step C: apply one migration at a time, with the safety guard
The guard refuses non-local databases unless you pass `--shared` **and** set `ALLOW_SHARED_DB_MIGRATION=I_HAVE_TEAM_APPROVAL` for that command.
```
cd server
$env:ALLOW_SHARED_DB_MIGRATION = 'I_HAVE_TEAM_APPROVAL'
npm run db:run -- --shared db/migrations/004_event_drafts.sql
Remove-Item Env:ALLOW_SHARED_DB_MIGRATION
```
Expected: `WARNING: running against the NON-LOCAL (shared) database, as explicitly authorized.`, `Target: NON-LOCAL (shared) database`, `Ran db/migrations/004_event_drafts.sql`.
Then do Step D. Only if it passes, repeat Step C for `db/migrations/005_groups.sql`, then Step D again.
(Bash: `ALLOW_SHARED_DB_MIGRATION=I_HAVE_TEAM_APPROVAL npm run db:run -- --shared db/migrations/004_event_drafts.sql`.)
The files in `db/rollback/` can never be run on Neon: the tool refuses them even with `--shared`.

## 6. Step D: compare existing data and schema (after each migration)
```
npm run db:snapshot -- --compare $env:TEMP\rally-before.json
```
- **Pass:** `OK: all 7 existing tables are identical ...` and a line `New since then: event_drafts` (after 005: `groups, group_members, group_messages, group_events`).
- **Fail:** `DIFFERENCES FOUND ...` -> go to section 8. Do this compare **before** any smoke testing, because testing creates real rows.

## 7. Step E: confirm the app works (after 005 passes Step D)
1. Restart the API (`node src/server.js` has no auto-reload) so it runs the latest code.
2. With two demo accounts (not real students):
   - **Event Drafts:** Create Event -> type a title -> Save as Draft & Exit -> reopen Create Event: "Draft restored" -> Discard.
   - **Groups:** open `/groups` (no "not set up" message) -> create a group -> second account joins it.
   - **Chat:** send a message from each account; it appears on the other within about 2 seconds; reload and it is still there.
   - **Group Events:** Create Group Event; second account sees it and can RSVP; remove it from the group (the event itself stays).
   - **Existing features:** browse Events, RSVP, Create Event without a group.
3. The server log must show no `42P01` ("relation does not exist") lines.
4. Delete the demo groups/events you created if you do not want them in the demo (do it through the app).

## 8. If verification fails
| What happened | What to do |
|---|---|
| The apply command printed an error | Nothing from that file was applied (all-or-nothing). Read the error (it contains no secrets), do **not** retry blindly. Run Step A's snapshot to confirm no new tables, then ask the team. |
| `DIFFERENCES FOUND` and it is only counts that went up | Probably normal use of the app during the window. Run the snapshot twice a minute apart on a quiet app to confirm it is stable, and check the changed rows are expected. Take a fresh "before" only after you are sure. |
| Differences you cannot explain, or any sign existing data changed | **Stop. Do not apply 005.** The team decides to restore: use the Neon console to restore the main branch to the recovery branch (or the noted timestamp). Do not try to fix data by hand. |
| Migration applied and existing data is fine, but a new feature fails | The new tables are harmless: leave them. Fix the app. |
| You want the new tables removed from Neon | The `db/rollback/*` files are **local-test-only and refused on Neon on purpose**. Removing the tables would permanently delete group data/drafts: export first and make it a separate, reviewed decision by the team. |

## 9. How this was rehearsed (local only, synthetic data)
Disposable PostGIS container, never Neon:
```
docker run -d --name rally-pg-test -p 127.0.0.1:55432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=rally_test postgis/postgis:16-3.4
$env:TEST_DATABASE_URL = 'postgresql://postgres:postgres@localhost:55432/rally_test'
cd server
npm run db:verify-local            # apply 001-005, check existing data unchanged (needs an EMPTY database)
# recreate the database, then:
npm run db:verify-rollback-local   # apply 001-005, add data, roll back, re-apply, check APIs (needs an EMPTY database)
npm test                           # 62+ API tests on real PostgreSQL
docker rm -f rally-pg-test
```
`db/rollback/004_..._DOWN_LOCAL_TEST_ONLY.sql` and `005_..._DOWN_LOCAL_TEST_ONLY.sql` are **destructive, local-test-only**. They drop only the tables their migration created (no CASCADE),
refuse to run unless the tool targets a local database, and also refuse in SQL unless the database name contains `test`, `local`, `tmp` or `scratch`.

## 10. Migration 010 (security): extra steps
Apply `010_security.sql` with the same Steps A-D. Expect the snapshot compare to report that `users`, `dm_messages`, `event_messages` and
`group_messages` changed **columns and constraints** (new `token_version` / `body_enc`, the message-text checks replaced). Row contents must not change.
Then, with every server already running the new code and the team's shared `CHAT_ENCRYPTION_KEYS`:
```
npm run db:encrypt-chats -- --shared --dry-run      # counts only
$env:ALLOW_SHARED_DB_MIGRATION = 'I_HAVE_TEAM_APPROVAL'
npm run db:encrypt-chats -- --shared                # must end with "0 still in plain text" for all three tables
Remove-Item Env:ALLOW_SHARED_DB_MIGRATION
```
After the backfill, the Neon recovery branch from Step B is the **only** copy of the plain-text messages: delete it once the app is confirmed working.
Details: `docs/security-team-notes.md`.
