# How to change Oculus

<!-- Written from main on 2026-11-30 (U-013b), on top of U-013a's page. -->

Read [How Oculus is put together](how-oculus-is-put-together.md) first: this page assumes you know the five packages and the public boundary.

## 1. Setting up

You need Node 26 (see `.nvmrc`; 22 or later works) and PostgreSQL 15 or newer with `initdb`, `pg_ctl`, `pg_dump`, `pg_restore` and `psql` where `pg_config --bindir` finds them (or set `PG_BIN` to their folder).

```
npm ci
npm run gate
```

The gate starts a throwaway PostgreSQL of its own for the tests and deletes it afterwards, so you don't need a database to run it. To use a server you already run, set `OCULUS_TEST_DATABASE_URL` to one where the tests may create databases.

To try the app itself on one computer, `docs/DESKTOP.md` is the shortest path.

## 2. The three changes you will make most

### A field

There are three different things people mean by "add a field", and only one needs code.

**A field on a kind of record** (say, "Dimensions" on objects) is data, not code. A system manager adds it to the template in the admin (Settings, Templates). Templates are versioned, and the editor asks for confirmation when a change would make stored values public or drop them.

**A new type of field** (the existing ones, `FIELD_KINDS`, are text, long text, date, list, controlled term, identifier, link, rights, place and record link) is a change to core:

1. Add the type and its rules in `packages/core/src/templates.ts`, and its value check in `packages/core/src/field-checkers.ts`. Decide what a valid value is, what its limits are, and what it looks like in a public view.
2. If values of the type can be public, decide how they are written in Dublin Core (`packages/core/src/dublin-core.ts`) and check `packages/core/src/public-output.ts` handles them. Add attack tests: a value that is too long, has the wrong shape, carries a prototype key, or tries to smuggle staff data out.
3. Give the admin's record editor a control for it (`packages/admin/src/records/`).
4. Record the choice in `docs/DECISIONS.md`: a field type is a data format, and hard to change once records hold it.

**A new column or table** (something that is not a descriptive value: a setting, a log, a new kind of thing) is the full path in "A whole feature" below.

### A route

Staff routes live in `packages/api/src/staff-api.ts` (and `people-api.ts`, `themes-api.ts`, `update-api.ts`). A route is a plain object: a method, a path, and a handler that returns data.

```ts
{
  method: "POST",
  path: "/api/records/:id/something",
  handler: signedIn("write", true, async (request, reply, { context }) => {
    const expectedVersion = ifMatchVersion(request);
    const read = optionalBody(request, ["reason"], reply);
    if ("error" in read) return read;
    const result = await service.doSomething(context, recordId(request), {
      expectedVersion,
      ...(read.body.reason === undefined ? {} : { reason: read.body.reason }),
    });
    return answer(result, reply, (value) => ({ thing: value }));
  }),
},
```

What each piece is for:

- `signedIn(bucket, unsafe, handler)` resolves the session, checks the CSRF token when `unsafe` is true (every method but GET), applies the rate limit of `bucket`, and builds the `context` the service needs. Never read the organization or the person from the request yourself.
- The body helpers (`objectBody`, `optionalBody`, `onlyKeys`) refuse keys the route doesn't name. A route takes exactly the keys it lists.
- Edits carry the version the person was looking at in `If-Match: "v<N>"` (`ifMatchVersion`). The service refuses a stale one, so two people can't silently overwrite each other.
- `answer(result, reply, shape)` turns the service's result into the reply: a value into your JSON, issues into `{ "error": code, "issues": [...] }` with the right status. Don't write statuses by hand for refusals.
- The route does **no** permission logic. If the service operation doesn't exist yet, write it first.

Add the route to the list in the module's header comment (it is the API's reference), and test it in the matching `*.test.ts`: the success, each refusal a client can cause, an unknown body key, a missing or stale `If-Match`, someone from another organization, and someone signed in without the permission.

Public routes (`packages/api/src/public-api.ts`) follow section 5 of the first page. They take no session and must answer every "not for you" case as the unknown path's 404.

### A screen

The admin is in `packages/admin/src`. A screen is a React component under the folder for its area (`records/`, `people/`, `settings/`, `shares/`), registered in `App.tsx` and, if it has a place in the sidebar, in `frame/`.

- **A new screen is fetched when it is opened.** In `App.tsx` (or `frame/SiteHome.tsx` for a site's own screens) name it with `lazyScreen(() => import("./area/Screen").then((m) => m.Screen))`, never with an ordinary import. Only sign-in, the frame, the home page and the records list come with the first download, and `routes.test.ts` fails when anything else does. What the frame itself needs from an area (a sidebar link, say) goes in a small file of its own, such as `loans/LoanNav.ts`.

- **Its words come with it.** Every word goes in the catalog (`packages/core/src/catalogs/en-admin.ts`) and is shown with `t("care.state.due")`. The build works out which screen shows which key and puts the words in that screen's files (`packages/admin/words-plugin.ts`), so write a key whole, or as a template that starts with its beginning (`` t(`care.state.${state}`) ``); `words.test.ts` fails for a key it can't see being used.
- **No word is written in the admin's own code.** `scripts/i18n-literals.mjs` fails for any, in the markup, a table of labels, a helper or a message. A table made when a file loads gives its words in a getter or a function (`get label() { return t("…"); }`), so they are read when shown, in the person's language. A sentence with a link or bold text inside is one message shown with `tx()` (`packages/admin/src/tx.tsx`), and a count is a plural, never "s" added to a word.

- **Follow `design/DESIGN.md`.** It is the look every screen must have: the tokens, spacing, type, and the components to use. Use React Aria Components for anything interactive, so keyboard and screen-reader behaviour comes with it.
- **Talk to the server only through `api.ts`**, with TanStack Query for reads. It sends the CSRF token, the working site and `If-Match`, and turns `{ "error": code }` replies into an `ApiError` you can branch on by `code`.
- **Show only what the server says the person may do.** The server tells the admin which actions are allowed for a record; the screen hides the rest. The server still decides when the request arrives, so hiding a button is a courtesy, not a check.
- **Say what will happen before it does**, in plain words, for anything that reaches the public or can't be undone.
- **Accessibility is part of done.** The gate's end-to-end step runs Siteimprove Alfa's rules on the built admin in a browser; a screen that fails them fails the gate. `packages/admin/README.md` has the manual checklist for what tools can't check.

Tests for a screen are `*.test.tsx` beside it, run in jsdom against a fake server (`testing.fixtures.tsx`: `fakeServer`, `renderAt`). Test what a person does and sees: fill the form, press the button, read the result, including each error the server can answer. The end-to-end tests (`packages/admin/e2e/*.spec.ts`, Playwright) run the real built admin against a real server and throwaway database; add to them when a flow crosses screens or depends on the real server.

### A whole feature, end to end

When the change is a new kind of thing (a table and everything above it), build from the bottom, and keep each step small enough to test on its own:

1. **Decide and write it down** (section 5) if it sets a data format, an ID scheme, a public API shape or a security rule.
2. **Core:** the type, its validation, and any rule about it, with tests. Pure functions only.
3. **Migration:** one new file, numbered after the highest on main. Constraints and guard triggers for what must hold whoever writes. A header comment that explains every column.
4. **`packages/db`:** a module with the read and write functions, written with the `sql` tag, and the writer's privileges for the new table. Add the table to the lists in `migrate.test.ts`, and to `migrate-upgrade.test.ts` if the file alters an existing table.
5. **Service:** the operations. Context in, permission checked at the record's place, today's checks inside the transaction, clean issues out. Tests for each refusal, and for two people doing it at once when it takes locks.
6. **API:** the routes, with tests.
7. **Admin:** the screen, with tests, checked against `design/DESIGN.md`.
8. **Docs:** the module headers, the README if there is a new setting, the guides if staff or administrators will meet it.

If it is too big for one sitting, split the roadmap task into parts along these steps and merge them one at a time. The repository's history is full of examples (search `docs/ROADMAP.md` for "Split").

## 3. The gate

`npm run gate` (`scripts/gate.mjs`) runs, in order, and stops at the first failure:

| Step | What it checks | When it fails |
|---|---|---|
| 1. Format | Prettier on every file | `npm run format` and look at what changed |
| 2. Lint | ESLint with the TypeScript rules, and the rules that keep the database driver inside `packages/db` | Fix the code; don't disable a rule to get past it |
| 3. Type check | `tsc --noEmit`, strict, in every package | |
| 4. Tests | The whole Vitest suite, against a throwaway PostgreSQL | Section 4 |
| 5. Build | Every package | |
| 6. End-to-end | The built admin in a browser against a throwaway database, with Siteimprove Alfa's accessibility rules | A screen is broken or fails an accessibility rule |
| 7. `npm audit` | No high or critical advisories in the dependencies | Update the dependency, or find another |
| 8. Licenses | Every dependency is MIT, BSD, ISC, Apache-2.0 or similarly permissive; every font file is listed with an allowed license | No GPL, AGPL or LGPL code may come in (D-002) |
| 9. Baseline | The number of passing tests is not below the floor in `gate-baseline.json` | You deleted or skipped tests. After a merge that adds tests, raise the floor |

The gate starts from no build output on purpose, so nothing can pass by leaning on an old `dist`.

**Never weaken the gate** (`docs/AUTOPILOT.md`, "Rules that never change"): don't remove a check, loosen a lint, type or audit setting, lower the baseline, or delete or skip a failing test. A test may change only when the test itself is wrong, and the commit says why.

The full gate takes a while. While you work, run the pieces: `npx vitest run <path>` for the tests of what you touched (with `OCULUS_TEST_DATABASE_URL` set, or through a small script that starts the throwaway server with `scripts/test-database.mjs`), `npm run typecheck`, and Prettier and ESLint on the changed files. Run the whole gate before you merge.

One practical note from the sandbox this was written in: when the gate runs as root, its throwaway PostgreSQL runs as the `postgres` user, so `TMPDIR` must be a folder that user can reach (a sticky, world-writable one such as `/tmp/<name>`), not a folder under root's own temporary directory.

## 4. How tests are organized

Tests sit beside the code they test, in four kinds:

| File | What it is |
|---|---|
| `*.test.ts` | Ordinary tests of a module: what it does, each refusal, edge cases. In `packages/db`, `service` and `api` they run against a real PostgreSQL, each file in a fresh database (`freshDatabase` in `packages/db/src/test-database.fixtures.ts`). |
| `*.attacks.test.ts` | Tests that try to break a guarantee: hostile input, prototype pollution, a Proxy where a plain object is expected, staff data pushed toward public output, a request another organization shouldn't be able to make. If you add a guarantee, add the attack. |
| `*.test.tsx` | The admin's screen tests, in jsdom, against a fake server. |
| `packages/admin/e2e/*.spec.ts` | End-to-end tests in a real browser (Playwright), with the accessibility rules. |

`*.fixtures.ts` files hold shared setup (a world of two organizations with sites and people, a fake SMTP server, sample records). Test data is invented, or item titles already public on the Dickinson Historical Society's archive. Never real people's data, and never a real secret, not even in a test: the repository is public (D-001).

Conventions worth keeping:

- **Every feature ships with tests. Every bug fix comes with a test that fails without the fix. Every security fix comes with a test that tries the attack.**
- **Test the refusal, not only the success.** For an operation: the wrong organization, no permission, a record the person can't see (it must look exactly like a missing one), a stale version, and each check that can fail.
- **Test the database's own rules through the database.** A guard trigger is tested by trying the forbidden write as each role, with direct SQL, not only through the function that never does it.
- **Concurrency gets real concurrency.** Where two operations can interleave badly, the test runs them on two connections and holds one at the awkward moment (search the tests for "races" for the pattern).
- **Some tests keep lists in step with the code**: every table (`migrate.test.ts`), every migration that alters an existing table (`migrate-upgrade.test.ts`), the writer's privileges against what is granted, every file path the guides name (`scripts/guide-paths.test.mjs`). When one fails after your change, it is telling you about a place you forgot, not asking to be edited until it passes.

## 5. Decisions

`docs/DECISIONS.md` is the project's memory: one numbered entry per choice that is hard to change later, newest at the bottom. Each says what was chosen, **what was rejected, and why**.

Write an entry when you set or change: a data format or schema, an ID scheme, a public API shape, a security rule, a new dependency, a supported Node or PostgreSQL version. Don't write one for an ordinary implementation choice the next person could change freely.

Rules of the file:

- **Entries are not rewritten.** When a later change alters a decision, add a dated "Amended by …" paragraph to the entry (or a new entry that says which one it replaces), so a reader sees both what was decided and what changed.
- **Cite the number** in the code's comments, the migration's header and the commit, so the reason can be found from the code.
- **Some decisions are John's alone.** Items marked `(needs John)` in the roadmap, and anything about deploying, licensing, or wording that needs a lawyer, are not for a maintainer or an automated run to settle. Ask.

Before changing code that looks odd, search for the decision it cites. Much of what looks like excess caution (the 404 for everything a visitor shouldn't see, refusing to start on a missing setting, a record locked before it is read) is a decision with a recorded reason and a test.

## 6. The roadmap and the autopilot

`docs/ROADMAP.md` lists every task by phase, with a mark: `[ ]` not started, `[~]` in progress or partly done, `[x]` done, `[!]` stuck. `(risky)` means the change needs an independent review. `deps:` names the tasks it waits for. IDs are `T-` for planned tasks, `S-` for security and review follow-ups, `U-` for upkeep, `M-` for media, `Q-` for questions to John.

Oculus has been built mostly by scheduled Claude sessions with no human approving each change (D-003). `docs/AUTOPILOT.md` is their procedure, and it is a good procedure for a person too:

1. Pull, read the plan, the roadmap and the last few entries of `docs/PROGRESS.md`.
2. If main isn't passing the gate, fixing that comes first.
3. Pick one task whose dependencies are done. If it is too big, split it in the roadmap and do the first part.
4. Research from primary sources (the standards themselves, the PostgreSQL and Node documentation, OWASP).
5. Log decisions. Build on a branch, in small commits, with tests.
6. Run the gate.
7. For risky work, get an **independent review**: someone (or a separate session) who has not seen the work, given only the diff and the task, asked to find security holes, data loss, private data reaching public output and broken behaviour. Fix what they find.
8. Merge fast-forward, never force. Raise the test baseline. Mark the task done, add a `PROGRESS.md` entry, and file follow-up tasks for anything you found and didn't fix.

`docs/PROGRESS.md` has one entry per run, newest at the top: what changed, the decisions, the review's result, the gate's result, and what should come next. Read the last few before you start; write one when you finish.

`docs/SPRINT.md` records one unusual period (30 November 2026) when many sessions built and merged in parallel under their own rules, including a merge lock and merge trains. It is history unless its status line says it is in force. Two things from it are worth knowing: code merged during its "merge now, review later" stage is listed in `docs/REVIEW-LATER.md` until someone has reviewed it, and parallel branches each adding a migration is why you will see migrations renumbered in the history.

## 7. Making a release

A release is a signed package that a server verifies before it installs (D-092). The tools are `npm run release -- <command>` (`packages/api/src/release-cli.ts`, whose header is the full reference).

**Once, before the first release:**

1. On the publisher's own computer, `npm run build`, then `npm run release -- keygen --out <file>` twice: a main signing key and a backup kept somewhere else. The private keys never go to a server or into the repository.
2. Put both **public** keys, one per line, in `packages/api/update-keys.txt` and commit it (S-150): every copy and release then trusts them unless its `OCULUS_UPDATE_KEYS` says otherwise. A fork lists its own publisher's keys there instead.

**Each release:**

1. Main passes the full gate. Nothing in `docs/REVIEW-LATER.md` that touches sign-in, permissions, files or public output is still waiting for its review.
2. Read the migrations added since the last release: each must be safe for the previous release to keep running during the update (D-122), and `migrate-upgrade.test.ts` must cover each one that alters an existing table.
3. `npm run build`, then `npm run release -- pack --key <file> --version <x.y.z> --notes "<what changed>"`. The package holds the built code, the migrations, the built admin and the production dependencies, and nothing else.
4. `npm run release -- verify <package>` against the public keys.
5. Install it on a test copy first: a first install with `npm run release -- install <package> --dir <updates folder>`, a later one through the admin's Updates screen: a system manager uploads the package, and the server verifies its signature, unpacks it beside the running release, backs up the database when the release brings new migrations, runs them, switches over in one step and asks for a restart (`packages/api/src/update-manager.ts` describes the folder layout and the rollback). Check sign-in, a record, a file and a public page.
6. Then the real install, the same way. The admin's guide (`docs/guide/admin/`, U-012) is where the steps for whoever runs an install belong.

Deploying to a live site is John's decision (T-051). An automated run never deploys.

## 8. Rules that never change

From `docs/AUTOPILOT.md`, because they bind a maintainer as much as an automated run:

- Never force-push or rewrite `main`, and never delete tags.
- Never weaken the gate.
- The repository is public: no secrets, no private data about real people, obvious fakes in tests.
- Permissive licenses only (MIT, BSD, ISC, Apache-2.0 and the like); note the source and license of anything adapted. No code from John's private repositories without a decision entry by John that allows it.
- No AI inside the product (D-004): no hosted AI, no AI SDKs, no pretrained models. The one exception is OCR with a locally run, permissively licensed engine.
- Leave real systems alone: never touch the Society's live sites or servers from a development run.
- Don't decide what is John's to decide.
