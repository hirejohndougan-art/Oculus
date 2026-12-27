# What Oculus costs a shared host (S-188a)

John, 2026-12-04: "this whole program should be able to run on hosting like siteground shared hosting out of the box and it should be optimized to run on shared and dedicated hosting using efficient builds so it doesn't overtax shared hosting." That is a standing rule in [AUTOPILOT.md](AUTOPILOT.md). This page measures where the costs are, largest first, and lists a roadmap part for each fix (S-188b to S-188e). The gate checks the budgets in `scripts/check-budgets.mjs` (S-188b, D-273).

## How it was measured (2026-12-07)

- In the build sandbox, not on the live install (nothing live is touched): Node 22, PostgreSQL 16, a database set up with `npm run setup`, the server run as SiteGround's PHP front runs it in one-request mode, `node packages/api/dist/cgi.js` with one request as JSON on standard input, `NODE_ENV=production`.
- Memory is the process's peak resident set (RSS); times are wall-clock for the whole process, three to five runs each.
- The sandbox's CPU is faster than a shared host's: the live install measured 1 to 1.5 s per request on 2026-12-04 (D-254), where this measured about 0.9 s before the first fix.

## The costs, largest first

1. **Building updates on the server.** `update.sh` runs `npm ci` and the build on the server. The server's build took 36 s at 412 MB peak; the admin's Vite build 8 s at 527 MB, and it ran out of memory on SiteGround (S-179, S-180, S-184). S-184 copies the admin's build when the admin hasn't changed; when it has, it is still built there. **Fix: S-188c**, a release built once (GitHub Actions) that update.sh downloads and checks, building only when none matches.
2. **Every request starts Oculus afresh (one-request mode).** Before the first fix: about 0.9 s and 155 MB per request, of which loading Oculus's modules was about 0.8 s (Fastify 90 ms, core 105 ms, db 110 ms, service 380 ms, the rest 80 ms; Node itself starts in 30 ms and 37 MB). pdf-lib and its font kit alone were about 250 ms, loaded by every request for the deed PDFs only a few need.
   - **Done (S-188e's first fix):** the deed PDFs load when one is made (`deed-pdf-load.ts`). Service now loads in 175 ms; a request takes about 0.75 s and 130 MB. The gate keeps pdf-lib out of start-up and holds the number of Oculus's modules loaded at start (297) to a budget.
   - **Done elsewhere:** S-186 (D-254) runs Oculus as an always-running app on SiteGround, with one-request mode only as the fallback; there each request pays none of this.
   - **Done (S-188e, D-313):** nodemailer loads when a message is sent (`mail.ts`, the host check's SMTP probe), not with every request: about 14 ms and 3 MB per request (measured with the rest of Oculus loaded; 43 ms and 18 MB on its own). The gate keeps it off the start-up list. What loads at start is now Oculus's own modules plus fastify, pg and saxes; threads at start are Node's minimum (4 with `UV_THREADPOOL_SIZE=1` and `--v8-pool-size=1`, no worker), and the request's writer pool keeps 2 connections, the public pool connects only when used.
   - **Done (S-188e, D-313):** the setup and reseal commands (and the migrate command they name) load only when run, not with every request through `@oculus/db`'s index: three modules fewer (327 at start-up when merged, budget 330).
   - **Measured where start-up goes (S-188e, a CPU profile of loading `cgi.js`):** most of it is Node compiling and linking about 320 modules (about 75 ms in the module loader alone), not any one package; by package, fastify about 50 ms and 20 MB, core 60 to 85 ms and 17 MB, db 45 ms and 8 MB, the API 40 to 60 ms and 11 MB.
   - **Follow-up (S-268):** bundle the one-request server into one file at build time (fewer modules to resolve and compile), and load saxes only for EAD (core's XML reader is synchronous today).
   - **Was still open (S-188e):** the remaining start-up (bundling the server into one file, or loading the staff API's rarely used parts when used) needs measuring part by part.
3. **The admin's first load.** One JavaScript file of 1.6 MB (430 KB gzipped) and 44 KB of CSS (8 KB gzipped), plus icons and five font files. Served by the web server since D-228, so it costs the host's bandwidth, not Node. Vite warns about the chunk's size. **Budget (S-188b):** 480 KB and 12 KB gzipped; splitting the screens with `import()` is the way to stay under it.
4. **Requests per public page.** The page itself (Node, or the always-running app), `site.css`, `search.js` and, on item pages, `zoom.js`, the site's icons and fonts, and one picture per card on browse pages. Since S-186a the stylesheet, scripts, fonts and icons are served by the web server from copies (no Node), and since S-185 pictures go straight to their files. **Fix: S-188d**, if a live page still shows more than one request reaching Node.
   - **Done (S-188d, G4, 2026-12-07):** the requests a page still sends to Node were, in the sandbox, the page itself, the site's logo (on every page) and one picture per card (24 on a Browse page), each answered `no-store`, so every page view and every Back asked again. Now the logo (its address names its version) is kept by the visitor's browser for a day, and card and page images for five minutes (`private`, never a shared cache; a withdrawal reaches every viewer within them, as IIIF's images, S-089b2). A visitor paging through Browse, going back, or opening another page sends one request to Node for the page instead of up to 26. A first visit still sends each card's picture through Node in one-request mode: serving card pictures from copies the web server keeps, as S-186a does for fonts, needs index.php and .htaccess (S-258).
5. **Memory and threads per request.** Worker threads are refused on SiteGround (D-241): passwords (D-241) and EAD files (S-174, D-272) now run on the calling thread there; thumbnails run in process (D-243). libuv's pool and V8's own threads are held small (`UV_THREADPOOL_SIZE`, `--v8-pool-size=1`). **Fix: S-188e** for what remains.

## Whole public pages, kept (S-1004, D-983, 2026-12-25)

Starting Oculus was what was left of a public page: about 3 of its 3.5 to 4 seconds on the live site. `index.php` now keeps the finished page and answers the next visitors itself. Measured with the real front, the one-file server and a throwaway PostgreSQL on the build machine (not SiteGround): the home page 768 ms drawn, 2 to 5 ms kept; Browse 724 ms and 2 to 5 ms; the same bytes and the same headers. A first visit after any change is drawn as before. Search, the staff side, and anyone signed in are not helped by it.

## The sign-in screen's pictures, measured (S-421b, 2026-12-23)

`node scripts/shared-host.mjs` (after a build) runs the real front, `index.php`, which starts Node for every request, against a throwaway PostgreSQL with a host's two roles. It is a stand-in on the build machine (2 processors), **not SiteGround**: read the numbers against each other. The middle of 25 tries, with 24 pictures chosen and 12 of them public:

| What is asked | Before | After |
|---|---|---|
| Starting and answering at all (`/health`) | 770 ms | 740 ms (the same, within what a run varies) |
| The list of pictures | 1,155 ms, 386 ms of it the list's own work | 1,030 ms, 289 ms its own |
| One picture (300 KB) | 855 ms | 790 ms (the same) |
| The person's own request while a screen's pictures load | 4,850 ms (all twelve asked for at once) | 780 ms (one at a time) |

- **What costs is starting, not the list.** Keeping the list in the database or as a file could save at most the 289 ms, and only when two sign-in screens open within the minute it may be kept, and it would show a withdrawn picture for that long. The numbers don't call for it (D-763).
- **What the numbers did call for:** the screen asked for all twelve pictures at once, twelve starts of Node while the person was signing in. It now asks for the first, and for the next once that one is there and its turn is near. The list reads a site's files once, not a picture at a time, and never reads a record with no picture to show.

## Sign-in and email in one-request mode (S-1410, 2026-12-26, held)

Measured on the build machine, **not SiteGround**: read the numbers against each other.

- **A sign-in hashes a password once, not twice:** each process made a stand-in hash at start for unknown addresses, then checked the real one. About 45 ms of processor time less for each sign-in.
- **An email leaves before its process ends.** The process waits for it, 20 seconds at most (`MAIL_WAIT_MS`). Asking for a new password answers after 8 seconds for every address (8,165 to 8,217 ms in three tries), known or not, so the time says nothing about who has an account. The always-running app still answers at once.

## The simulated shared host and its baseline (review run 3, 2026-12-27)

`npm run build && node scripts/shared-host-pages.mjs --records 1000 --times 5` (`--cores 2` for a second processor) runs the real `index.php`, which starts Node for each request it can't answer from a copy, as SiteGround does. Each process is held to what the Society's plan allows one (measured 2026-12-25): 2,025,138 KB of memory, 120 seconds of processor time and 4,096 open files, all on one processor. The 80 processes and threads are counted, not enforced (the build machine is root). 1,000 invented records, a third of them pictures. It is **not SiteGround**, whose own start takes about 3 seconds where this one took 0.8: read the numbers against each other. The live site is to be timed after John's next update.

The middle of five tries, before (main at 00f4f08) and after the fixes held as S-1420:

| What is asked | Before | After | Database statements | Most memory |
|---|---|---|---|---|
| Starting and answering at all (`/health`) | 794 ms | 491 ms | 30 | 160 to 125 MB |
| Home, first visit after a change | 1,659 ms | 934 ms | 783 to 105 | 178 to 152 MB |
| Browse, first visit | 1,267 ms | 752 ms | 409 to 70 | 178 to 146 MB |
| Browse with one filter | 1,306 ms | 763 ms | 383 to 61 | 177 to 147 MB |
| A record, first visit | 952 ms | 619 ms | 100 | 172 to 137 MB |
| Any of these again (a kept page) | 2 to 8 ms | 2 to 8 ms | 0 | no Node |
| Search | 1,238 ms | 758 ms | 367 to 87 | 177 to 143 MB |
| People, Places, Subjects, Exhibits | 810 to 837 ms | 525 to 549 ms | 46 to 64 | 166 to 130 MB |
| The sitemap | 1,251 ms | 524 ms | 58 | 162 to 127 MB |
| The form about a record | 818 ms | 518 ms | 48 | 166 to 130 MB |
| A collection of 60, first page | not measured | 955 ms | 127 | 151 MB |
| A card's picture, first | 830 ms | 514 ms | 45 | 162 to 126 MB |
| A card's picture, kept | 2 ms | 2 ms | 0 | no Node |
| Staff: open a record | not measured | 502 ms | 45 | 126 MB |
| Staff: save a new record | not measured | 557 ms | 59 | 126 MB |
| Staff: publish it | not measured | 578 ms | 65 | 130 MB |
| The background job, nothing new | 2.3 s of processor | 2.1 s of processor | 161 | 184 to 168 MB |

- **Nothing came near a limit:** the most memory used was 213 MB, by the background job's first run (5.7 s of processor for 1,000 new records). Fourteen pictures asked for at once, none kept yet, had 24 processes and threads running (7.5 seconds for all, on one processor), as `index.php` starts at most six at a time.
- **What was costing:** the router learned all of Oculus's routes at every start (about 100 ms, and 27 MB of memory with what it built); every start read the admin's whole build, 11 MB in 410 files, for a visitor's page too; and lists read each record by itself, about 13 statements each.
- **What is left is starting:** about 0.45 of a page's 0.5 to 0.9 seconds. Of that, about 160 ms is loading the one-file server from its kept compiled code, 90 ms making the server and 25 ms the check of the database account.
- **Two times that don't show here:** a slow shared disk makes reading 410 files cost far more than on this machine; and a site whose staff work through Claude lost its kept pages at every message, so its visitors met first visits all day.

**Review run 4 (2026-12-27), an item with 60 scans among 12,000 invented records,** before (main at 74eeaa9) and after S-1430, on the build machine with no process started for each:

| What staff do | Before | After | Database statements |
|---|---|---|---|
| List its scans, as opening it does | 85 ms | 4 ms | 428 to 9 |
| Ask what deleting it would take | 302 ms | 290 ms (mostly loading that part of Oculus the first time) | 409 to 10 |
| Delete it with its scans | 1,359 ms | 751 ms | 2,388 to 2,389, but one search of every record for links, not one for each scan |

**Review run 5 (2026-12-27), the files folder at each start,** before (main at 25c87c5) and after S-1440, on the build machine with no process started for each. Every visit that starts Oculus took the folder's lock, wrote to it six times and added a row to the database for good; now one an hour does.

| Starting at once | Before, the last ready | After |
|---|---|---|
| 1 | 10 ms | 2 ms |
| 10 | 131 ms | 9 ms |
| 30 | 435 ms | 13 ms |

One page at a time on the simulated host takes as long as before (Home 0.72 to 0.76 s, Browse 0.62 to 0.66 s), with 9 fewer database statements each: the gain is when visitors come together, and on a slow shared disk. The background job uses 1.7 s of processor with nothing new, as before.

## Budgets the gate checks (S-188b, S-550)

| What | Today (2026-12-23) | Budget |
|---|---|---|
| The admin's first load of JavaScript, gzipped, its words included | 264 KB (557 KB, and 122 KB of words fetched before the first screen, before S-552 and S-553) | 300 KB |
| The admin's first load of CSS, gzipped | 8 KB | 10 KB |
| Time to load the one-file server (`cgi.bundle.js`), as a multiple of a yardstick's time on the same machine | 1.27 to 1.40 (320 to 350 ms on the build machine) | 1.7 |
| Size of each one-file bundle | 15.5 MB | 18 MB |
| Oculus's modules loaded at start-up when the bundle isn't used (the fallback) | 332 | 332 |
| Packages loaded only when used | pdf-lib, @pdf-lib/fontkit, nodemailer, saxes, bidi-js, regenerator-runtime | never at start-up |

The load time is compared with a made-up module of a fixed size, timed on the same machine just before it (`scripts/load-time.mjs`, D-760), so a slow or busy computer doesn't fail the check and a fast one doesn't hide a slower server. The module count stays a budget while hosts can fall back to the unbundled files (S-560). The budgets are in `scripts/check-budgets.mjs`.
