# How Oculus is put together

<!-- Written from main on 2026-11-30 (U-013a). Custom roles (T-041a) and the public pages (T-080) were built but not yet merged then; where this page mentions them it says so. -->

Oculus is one TypeScript repository of five packages, a PostgreSQL database, and nothing else that keeps state except a folder of uploaded files. This page explains how the parts fit, in the order you need them to make a safe change.

## 1. The five packages

They sit in `packages/` and depend on each other in one direction only:

```
core  ←  db  ←  service  ←  api  ←  (serves)  admin
```

| Package | What it is | What it may do |
|---|---|---|
| `@oculus/core` | The record model and every rule about it: records, templates, ID numbers, dates (EDTF), rights, vocabularies, the arrangement of archival units, permissions, the publish check and public output. | **Pure.** No database, no network, no files, no clock unless one is passed in. Give it data, get back a result or a list of issues. |
| `@oculus/db` | Everything that touches PostgreSQL: the migrations, the migration runner, the `sql` tag and client, one module of read and write functions per table group, backup and restore, the database roles. | The **only** package that may import a PostgreSQL driver (D-050). A lint rule (`eslint.db-rules.js`) enforces it, and at run time the client sends only queries made by the `sql` tag. |
| `@oculus/service` | The **one writer** (D-067). Every change to a record, its ID numbers, its versions, people, roles, files, accessions, loans and settings is an operation here. | Opens the transaction, reads who is asking, checks permissions, runs today's checks, writes, and returns either a value or clean issues. Also holds the file store (the folder of uploads). |
| `@oculus/api` | The HTTP layer: a Fastify 5 server with Oculus's own rules on top, the staff JSON API, sign-in, the public sites' API, mail, the desktop launcher, the update tools and the command-line entry points. | Turns a request into a service call and the result into a reply. It decides nothing about records. |
| `@oculus/admin` | The staff admin in the browser: React 19 on Vite, React Router, TanStack Query, React Aria Components, CSS Modules with the design tokens from `design/DESIGN.md`. | Calls the staff API. It is built to static files that the API server reads into memory and serves on the admin's own origin. |

Two rules follow from the arrows and are worth memorizing:

- **Rules about records live in core, not where they are used.** If you find yourself checking a date format, a rights value or "may this be public" in the service or the API, the check belongs in core, where it can be tested without a database and where public output can use it too.
- **Nothing skips a layer going down.** The API never queries the database for catalog data on its own; it calls the service. The admin never talks to anything but the API.

### How a function answers

Almost every function that can refuse returns a value instead of throwing:

```ts
type Validated<T> = { ok: true; value: T } | { ok: false; issues: Issue[] };
```

An `Issue` has a `path` (where in the input), a `code` (a fixed string such as `unknown_record`, `not_permitted`, `review_required`) and a `message` for a person. Code decides on the `code`, never on the message text. The service's operations return the same shape (`ServiceResult`), and the API maps codes to HTTP statuses in one place.

Exceptions are for faults (the database is down, a bug), not for refusals. The service turns an unexpected error into `internal_error` with fixed text and hands the real error only to its `onError` hook, for the server log. Nothing a database says ever reaches a client.

### Module headers are the documentation

Each source file begins with a comment that states what the module guarantees, which decisions it implements and which attacks its tests try. `packages/api/src/server.ts` lists the server's numbered rules; `packages/service/src/service.ts` describes how every operation runs; `packages/core/src/public-output.ts` describes the public boundary. When this handbook and a header disagree, the header (and its tests) wins; fix the handbook.

## 2. The data model

### Organizations, sites and people

- One install holds one or more **organizations** (D-019). Each has its own catalog, templates, ID number formats, people and roles. Nothing crosses between organizations except through the explicit sharing of items and, for events, an import (both are narrow and documented where they are).
- An organization has one or more **sites** (the public faces: an archive, a library). Every catalog record has a **home site** (D-074) or none yet.
- **Users** belong to organizations through `organization_members`, and hold **roles** through `role_assignments`: a role on one site or on every site, for the whole catalog or for one archival unit and everything filed below it. A user flagged `system_admin` is a **system manager** and can do everything in every organization.

### Records

A **record** (`records`) is one row whatever its kind: object, archival unit (fonds, series, file, item, nested to any depth through `parent_id`), digital asset, agent, place or event. Its descriptive values are in one JSON column, `fields`, shaped by a **template**.

- A **template** (`templates`, `template_versions`) lists the fields a record may hold: each field's key, type, whether it is public or staff-only, required, repeatable, and so on. Templates are edited in the admin, not in code. Every record names its template (`template_key`); since T-012b a record without one is not a valid record.
- A **record type** (`record_types`) is an organization's own name for a kind with a template ("Photograph", "Chair").
- **ID numbers** are not fields. A record has one permanent internal ID (a random UUID, never shown as "the number") and any number of typed identifiers (`identifier_types`, `record_identifiers`, `former_identifiers`): accession number, object number, call number, a former system's ID. Each type has its own format, uniqueness rule and optional auto-numbering. Old numbers stay searchable.
- **Vocabulary terms** (`terms`, `record_terms`) are indexed per record so subjects, names and places can be browsed and counted.

### History

Every write of a record adds a row to `record_versions`: the whole record as written, who wrote it, when, why, and which fields changed. The database, not the writer, makes the snapshot (`record_snapshot`) and refuses any change or deletion of a version, for every role. Restoring an old version writes it again as the next version. Deleting a record leaves its history and a deletion version; `deletion_sets` and `deletion_files` say which scans and files it took, so a restore brings back exactly those (D-930).

The same pattern repeats for everything whose history matters: accessions (`accession_versions`), loans, people and roles (`people_events`), templates and settings (`definition_events`), files (`stored_file_events`). These tables are **append-only**: triggers refuse updates and deletes. If you add a table that is a log, copy that pattern, and add it to the tests that list such tables.

### Workflow

A record's `workflow_state` is draft, ready for review, published or withdrawn (`packages/core/src/workflow.ts` has the states and the moves allowed between them). Only the service's four moves (`submitForReview`, `returnToDraft`, `publish`, `withdraw`) change it, each as the record's next version. Publishing runs the **publish check** (section 5). An organization may turn on the **approval step**: then an edit of a published record is not saved but proposed (`pending_record_changes`), and someone with the publish permission approves or rejects it.

### Files

Uploaded files live in a folder (`OCULUS_FILES_DIR`), named by the SHA-256 of their content, one copy per organization per content. The database holds what each file is attached to (`stored_files`), its scan state when a virus scanner is set up (`file_scans`), and a log. Oculus never deletes a stored file on its own; a system manager purges removed files in two steps. The file store module (`packages/service/src/file-store.ts`) is the only code that builds paths into that folder.

### The rest

The remaining tables group as: sign-in and sessions (`sessions`, `second_factors` and the `second_step_*` tables, `password_resets`, `invitations`, the throttles); accessions, donors and deeds (`accessions`, `donor_contacts`, `accession_files`); storage locations and moves; loans and condition checks; sharing items between sites (`record_shares`); the public sites' design (`themes`, `site_themes`, `site_logos`, and on branches not merged when this was written, pages and menus); and install-level state (`system_settings`, `system_events`, `oculus_migrations`).

To see a table's rules, read the migration that creates it: each starts with a comment explaining every column and trigger.

## 3. Migrations

The schema is plain SQL files in `packages/db/migrations`, named `NNNN_short_name.sql`, applied forwards only, in name order (`npm run db:migrate`; the runner is `packages/db/src/migrate.ts`). There are no down migrations: undoing a change is a new file.

What the runner guarantees, and what that asks of you:

- **Each file runs in one transaction** and is recorded with its SHA-256. A file may not commit or roll back itself.
- **An applied file is never edited.** The runner checks every applied file is still there, byte for byte, and refuses to run otherwise. Fix a mistake with a new file.
- **A new file must sort after every applied one.** If two branches each add `0150_…`, the second to merge renumbers above the first. (During the 2026-11-30 sprint this happened constantly; `docs/SPRINT.md` has a table of reserved numbers for exactly this.)
- **Files run without the database's statement time limit but with a short lock timeout**, and are retried: a migration must not need a long exclusive lock while the previous release is still serving (D-122).
- **A migration must be safe for a database that already holds data.** `packages/db/src/migrate-upgrade.test.ts` migrates a database to an old point, fills it with rows the old code could write, migrates to the end and checks the rows. It also lists every later file that alters an existing table (`COVERED`); a new such file fails that test until you add rows and checks for what it changes.

Write the rule in the database when it protects data whoever writes: constraints, and triggers for what a constraint can't say (append-only logs, "a version's snapshot equals its row", "a role is a built-in one or the organization's own"). Guard triggers are enabled `ALWAYS`, so they also fire in replica mode. Functions set `search_path` explicitly.

### Database roles

Oculus connects as three different PostgreSQL roles, and the separation is part of the security model (D-067, D-080):

| Role | Used by | May |
|---|---|---|
| **Owner** | Migrations, setup, the start-up checks | Own the tables. Never used to serve requests. |
| **Writer** | The service (the admin's server) | `SELECT` on every table, and per table exactly the writes the data-access functions use (`WRITER_PRIVILEGES` in each module, collected in `roles.ts`). It cannot change history tables. The server refuses to start as a superuser, as the owner, or as a writer missing a grant. |
| **Public reader** | The public sites | **No table privilege at all.** It can only call a handful of functions (`PUBLIC_READER_FUNCTIONS`), each of which returns only what is public on a given site. |

When you add a table, add the writer's privileges for it in the module that reads and writes it, and add the table to the lists in `migrate.test.ts`; the tests that compare the granted privileges with the list will tell you what you missed.

## 4. Who may do what

### Permissions, never role names

`packages/core/src/permissions.ts` defines a fixed list of permissions (`records.view`, `records.edit`, `records.publish`, `records.history`, `media.attach`, `donors.view`, `site.settings`, and so on) and the built-in roles as named sets of them (site manager, cataloger, reviewer, read-only, scanner, donor relations).

**Code checks permissions, never a role's name** (D-036, D-072). Ask "does this grant hold `site.settings`?" through `grantPermissions(grant)` or the access checker, never `grant.role === "site_manager"`. This matters in practice: custom roles (T-041a, built but not merged when this was written) are roles whose names the code has never seen. When that branch was merged with a week of newer code, four places that compared role names silently refused every custom-role holder. The few role-name checks that remain all mean "holds `site.people`", which no custom role may hold.

System managers hold the system permissions (System settings, sites, users). No role, built-in or custom, can ever hold one.

### Where the check happens

Every service operation, in its own transaction:

1. Takes the **organization and the actor from the context**, which the API builds from the signed-in session. Never from the request body. A draft that names another organization is refused before anything is read.
2. Reads the actor's access with `loadAccess` (`packages/db/src/permissions.ts`): their user row is locked `FOR SHARE` first, then their grants are read. So a role revoked before the operation is seen, and one being revoked right now waits. Nothing about what a person may do is cached in the session.
3. Checks the permission **at the record's place**: its home site, and for a scoped grant its position in the arrangement. A move (a new parent, a new represented record) needs the permission at both the place it leaves and the place it goes.
4. Only then reads or writes anything else.

`packages/service/src/access.ts` has the checker (`RecordAccess`) the operations use.

### Refusals reveal nothing

A record the actor may not view is answered exactly as a record that doesn't exist: `unknown_record`, same shape, and as near as possible the same time. Only for something the actor can see does a refusal say `not_permitted`. Another organization's record is always `unknown_record`. Messages name no record, person or site. Keep to this when you add an operation: the common mistake is returning `not_permitted` early for something the person shouldn't know exists.

### Locks

Because checks and writes share a transaction, lock order matters. The conventions are in the headers of `service.ts` and `sessions.ts`; the short form: a person's row before their sessions; the organization's arrangement lock before any record row when a record moves; record rows in a fixed order. If you add an operation that takes locks in a new order, the concurrency tests (search the tests for "races") are where a deadlock shows up.

### The HTTP layer's part

`packages/api/src/staff-api.ts` wraps every staff route in `signedIn(...)`: it resolves the session cookie, checks the CSRF token on anything but GET, applies the rate limit, and builds the context. Some routes also need a recent sign-in (changing people, templates, settings). The route then calls one service operation. The API adds no permission logic of its own; when you are tempted to add an `if` about roles in a route, put it in the service, where the transaction and the lock are.

The server itself (`server.ts`) enforces rules no route can relax: which body types are parsed, size limits, strict path handling, which cookies may be set, the `Origin` check on every change, timeouts, error replies that carry a code and nothing else, and an allowlist of response headers. Each rule has attack tests beside it.

## 5. Where public output is decided

This is the boundary the whole design protects: **private catalog data must never reach a public page, feed or file.** It is decided in one place, core, and reached through one narrow path.

### In core

`packages/core/src/effective.ts` and `public-output.ts`:

1. `effectiveRecord` builds a record as the public would see it: its own values plus what it inherits from the archival units above it.
2. `effectivePublishIssues` is the **publish check**: rights are stated, required public fields are there, ID numbers are of public types, the deed of gift is signed and no access restriction applies (from the accession register), and more. If it finds anything, the record is not publishable.
3. `publicView` reduces the effective record to its public fields only. Staff-only fields, notes, the internal structure: gone.
4. `publicOutput` takes **only a real public view** (recognised by a private mark, so a hand-made object or a copy is refused), checks it again against the catalog as it is now, and produces Dublin Core and JSON-LD from the fields the template's mapping names. There is no "publish anyway" switch.

A field is public only if its template says so. A value that was staff-only when stored and would become public (a template change, a restore) needs an explicit confirmation by someone with the publish permission (`confirmMadePublic`, `confirmTemplateMove`).

### In the database

The public sites connect as the public reader, which can read no table. `public_record_snapshot(organization, site, record)` (migration 0017, replaced by later files as new things became public) returns the record, its ancestors and what they link to **only if the record is published and public on that site**; rows outside the record's own chain carry a placeholder title and empty fields. `readPublicRecord` (`packages/db/src/workflow.ts`) calls it and then runs core's check and output on the result. So even a bug in the API cannot select from `records` on a public host: the connection has no right to.

Files follow the same shape: `public_record_files` lists only the files of a published digital asset that have passed their scan.

### In the API

`packages/api/src/public-api.ts` answers on the hosts that `OCULUS_PUBLIC_SITES` maps to a site, and only there. The staff API answers only on the admin's own origin; on a public host every `/api` path is the same 404 as an unknown path. Every refusal a visitor could tell apart is one reply: a record that doesn't exist, isn't published, belongs to another site, or fails the check all answer `404 not_found` (D-133). Nothing about the request is logged but a fixed code.

OAI-PMH (`oai-pmh.ts`), IIIF manifests and images (`iiif.ts`) and EAD exports are other doors onto the same room: each reads through the public reader and core's output, never around them.

### The rule for anything new that is public

If you add something visitors can see (a page block, a feed, an export, a file route):

- Read through the public reader pool and a function that returns only public data, or through `publicOutput`. Never give a public route the writer's connection.
- Answer every "not for you" case as the unknown path's 404.
- Write an **attack test** that tries to get a staff-only field, an unpublished record, another site's record and another organization's record out through it. The repository's convention is a `*.attacks.test.ts` file beside the module.
- Expect an independent review. `docs/AUTOPILOT.md` (step i) lists the kinds of change that need one; anything on this boundary is first on the list.

## 6. Where things run

One Node process (`npm run admin`, `packages/api/src/admin-server.ts`) serves the built admin and the staff API on the admin's origin and the public API on each public site's origin, with two connection pools (writer and public reader). The header of `admin-server.ts` lists every environment setting and what makes the server refuse to start; the README's Development paragraph has them too. Production is anything but `NODE_ENV=development` or `test` (`environment.ts`), so a missing `NODE_ENV` gets the strict checks, and in production the server refuses to start when a required setting is missing or malformed, rather than guess.

The desktop version (`npm run desktop`, `docs/DESKTOP.md`) is the same server started by a launcher on the person's own computer, opened in an app window, against a PostgreSQL they installed.

Background work is deliberately small: a cleanup command and the alert notices, both safe to run from cron or the launcher, and an optional purge of removed files. There is no job queue. If you need one, that is a decision (`docs/DECISIONS.md`), not a quiet addition.

## 7. A map for finding things

| You want to change… | Start in… |
|---|---|
| What a field type accepts | `packages/core/src/templates.ts`, `field-checkers.ts` |
| What makes a record publishable | `packages/core/src/effective.ts` (`effectivePublishIssues`) |
| What the public sees of a record | `packages/core/src/public-output.ts`, then the mapping in `dublin-core.ts` |
| A table or a constraint | a new file in `packages/db/migrations`, then the module in `packages/db/src` that reads it |
| What an operation checks or writes | `packages/service/src/service.ts` (records) or the module beside it (`people.ts`, `files.ts`, `accessions.ts`, `loans.ts`, `themes.ts`) |
| Who may do it | `packages/core/src/permissions.ts`, `packages/service/src/access.ts` |
| A staff route | `packages/api/src/staff-api.ts` (or `people-api.ts`, `themes-api.ts`, `update-api.ts`) |
| A public route | `packages/api/src/public-api.ts` |
| Sign-in, sessions, two-step | `packages/db/src/sessions.ts`, `second-factor.ts`, `packages/api/src/sign-in-api.ts` |
| A screen | `packages/admin/src/` (`records/`, `people/`, `settings/`, `shares/`, `frame/`), with `design/DESIGN.md` open |
| An environment setting | `packages/api/src/admin-server.ts` (its header lists them all), and the README's Development paragraph |
