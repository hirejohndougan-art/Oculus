#!/bin/bash
# Oculus on shared hosting: get the latest from GitHub (D-227).
#
#   bash ~/oculus-app/deploy/siteground/update.sh --when-due      (cron, every 5 min)
#   bash ~/oculus-app/deploy/siteground/update.sh                 (now, by hand)
#   bash ~/oculus-app/deploy/siteground/update.sh --migrate FILE  (you, by hand)
#   ... --migrate FILE --host-backup-confirmed  (when Oculus can't back up)
#
# Two copies of Oculus take turns: ~/oculus-src and ~/oculus-b (change with
# OCULUS_SLOT_A / OCULUS_SLOT_B). ~/oculus-app is a link to the one in use;
# index.php (OCULUS_APP_DIR) and cron go through the link. An update is
# fetched, built and checked in the other copy, and only then does the link
# switch over, in one step: visitors never meet a half-built version, and a
# failed build changes nothing.
#
# - Follows OCULUS_UPDATE_BRANCH (default main), fast-forward only.
# - An update that brings database changes (new files in
#   packages/db/migrations) is held: the site stays on its version and the
#   log says, once per update, to run this script with --migrate and the
#   owner's settings file. That runs the migrations and the writer's grants
#   as the owner (with-env.js), then switches over. The owner's password is
#   only needed then, never kept for cron.
# - Before any database change, the database is backed up (D-271) to
#   OCULUS_BACKUP_DIR (default ~/oculus-backups). If no backup can be made
#   (no pg_dump as new as the database here), nothing changes unless you add
#   --host-backup-confirmed, saying you made one with your host yourself.
# - One run at a time (a lock folder); everything goes to ~/oculus-update.log.
set -uo pipefail

APP="${OCULUS_APP_LINK:-$HOME/oculus-app}"
SLOT_A="${OCULUS_SLOT_A:-$HOME/oculus-src}"
SLOT_B="${OCULUS_SLOT_B:-$HOME/oculus-b}"
BRANCH="${OCULUS_UPDATE_BRANCH:-main}"
LOG="${OCULUS_UPDATE_LOG:-$HOME/oculus-update.log}"
STATE="${OCULUS_UPDATE_STATE:-$HOME}"
HELD="$STATE/.oculus-update-held"
LOCK="$STATE/.oculus-update.lock"
# What the last run did, for the admin's Updates tab (D-229): the server reads
# it from the path in its OCULUS_GIT_UPDATES_STATUS.
STATUS_FILE="${OCULUS_GIT_UPDATES_STATUS:-$STATE/oculus-update-status.json}"
# "Check for updates now" in the admin leaves this file; the next run takes it.
REQUEST_FILE="$(dirname "$STATUS_FILE")/oculus-update-request"
NODE="${OCULUS_NODE_BIN:-/usr/local/bin/node}"
# The admin's Vite build is run by node itself, not through npm, so it can
# take V8 flags NODE_OPTIONS refuses (S-180): --wasm-max-mem-pages caps what
# each WebAssembly memory reserves (es-module-lexer's and fetch's; 4 GB each
# without it). With the settings below its address space falls from about
# 11 GB to about 4 GB; the account's limit had refused it ("memory
# allocation of 224 bytes failed", "Cannot allocate Wasm memory").
ADMIN_BUILD="(cd packages/admin && \"$NODE\" --disable-wasm-trap-handler --wasm-max-mem-pages=16384 ../../node_modules/vite/bin/vite.js build)"
BUILD="${OCULUS_UPDATE_BUILD:-npm ci --no-audit --no-fund && npm run build:server && $ADMIN_BUILD}"
# SiteGround counts threads against about 80 processes per account: esbuild
# (Vite's bundler) starts one per CPU core and dies ("newosproc") unless held
# to one; libuv's pool is kept small too.
export GOMAXPROCS="${GOMAXPROCS:-1}" UV_THREADPOOL_SIZE="${UV_THREADPOOL_SIZE:-2}"
# Rollup's native parser (Rust): one thread, and glibc held to two malloc
# arenas, each of which otherwise reserves 64 MB or more per thread (S-180).
export RAYON_NUM_THREADS="${RAYON_NUM_THREADS:-1}" MALLOC_ARENA_MAX="${MALLOC_ARENA_MAX:-2}"
# V8's own worker threads too (4 by default): npm and the build need few.
# --disable-wasm-trap-handler (S-179): WebAssembly otherwise reserves about
# 10 GB of address space per instance, which SiteGround's memory limit
# refuses; Node's own fetch (undici) loads WebAssembly, and the admin's
# build died there ("Cannot allocate Wasm memory", 2026-12-03).
export NODE_OPTIONS="${NODE_OPTIONS:---v8-pool-size=1 --disable-wasm-trap-handler}"

log() { printf '%s %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*" >> "$LOG"; }
say() { log "$*"; printf '%s\n' "$*"; }

MIGRATE_ENV=""
HOST_BACKUP_CONFIRMED=""
if [ "${1:-}" = "--migrate" ]; then
  MIGRATE_ENV="${2:-}"
  if [ -z "$MIGRATE_ENV" ] || [ ! -r "$MIGRATE_ENV" ]; then
    echo "Usage: update.sh --migrate <owner's settings file, e.g. ~/oculus-owner.env> [--host-backup-confirmed]" >&2
    exit 2
  fi
  if [ "${3:-}" = "--host-backup-confirmed" ]; then
    HOST_BACKUP_CONFIRMED=yes
  elif [ -n "${3:-}" ]; then
    echo "Usage: update.sh --migrate <owner's settings file> [--host-backup-confirmed]" >&2
    exit 2
  fi
elif [ "${1:-}" = "--when-due" ]; then
  # Cron every 5 minutes: a real run only when someone pressed "Check for
  # updates now", or when the last run is 25 minutes old (so still about
  # every half hour otherwise). Nothing is written when it isn't due.
  if [ ! -f "$REQUEST_FILE" ] && [ -f "$STATUS_FILE" ] \
    && [ -z "$(find "$STATUS_FILE" -maxdepth 0 -mmin +25 2>/dev/null)" ]; then
    exit 0
  fi
elif [ -n "${1:-}" ]; then
  echo "Usage: update.sh [--migrate <owner's settings file> | --when-due]" >&2
  exit 2
fi

if ! mkdir "$LOCK" 2>/dev/null; then
  # A lock older than two hours was left by a run that died.
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +120 2>/dev/null)" ]; then
    rmdir "$LOCK" 2>/dev/null && mkdir "$LOCK" 2>/dev/null || exit 0
  else
    [ -n "$MIGRATE_ENV" ] && echo "Another update is running; try again in a few minutes." >&2
    exit 0
  fi
fi
# This run answers any "Check for updates now" waiting.
rm -f "$REQUEST_FILE"
RESULT="" CUR="" NEW="" MIGRATIONS=0
write_status() {
  [ -n "$RESULT" ] && [ -n "$CUR" ] || return 0
  local running="$CUR"
  [ "$RESULT" = updated ] && running="$NEW"
  printf '{"version":1,"checkedAt":"%s","state":"%s","branch":"%s","running":"%s","latest":"%s","migrations":%d}\n' \
    "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$RESULT" "$BRANCH" "$running" "${NEW:-$CUR}" "$MIGRATIONS" \
    > "$STATUS_FILE.next" 2>/dev/null && mv -f "$STATUS_FILE.next" "$STATUS_FILE"
}
trap 'write_status; rmdir "$LOCK" 2>/dev/null' EXIT

ACTIVE="$(readlink -f "$APP" 2>/dev/null || true)"
if [ -z "$ACTIVE" ] || [ ! -d "$ACTIVE/.git" ]; then
  say "update: $APP is not a link to an Oculus copy; see deploy/siteground/README.md (Updates)."
  exit 1
fi
# Real paths throughout (SiteGround's home folder is itself a link).
if [ "$ACTIVE" = "$(readlink -f "$SLOT_A")" ]; then NEXT="$SLOT_B"; else NEXT="$SLOT_A"; fi
NEXT="$(readlink -f "$NEXT" 2>/dev/null || printf %s "$NEXT")"
if [ ! -d "$NEXT/.git" ]; then
  say "update: the second copy $NEXT is missing; see deploy/siteground/README.md (Updates)."
  exit 1
fi

cd "$ACTIVE" || exit 1
CUR="$(git rev-parse HEAD)"
if ! git fetch -q origin "$BRANCH" 2>>"$LOG"; then
  RESULT=unreachable
  log "update: couldn't reach GitHub; trying again next time."
  exit 0
fi
NEW="$(git rev-parse "origin/$BRANCH")"
if [ "$CUR" = "$NEW" ]; then
  RESULT=up_to_date
  [ -n "$MIGRATE_ENV" ] && echo "Already up to date (${CUR:0:8})."
  rm -f "$HELD"
  exit 0
fi
if ! git merge-base --is-ancestor "$CUR" "$NEW"; then
  RESULT=not_fast_forward
  say "update: ${NEW:0:8} on $BRANCH doesn't follow ${CUR:0:8} (history rewritten?); not updating. A person must look."
  exit 1
fi

MIGRATIONS="$(git diff --name-only --diff-filter=A "$CUR" "$NEW" -- packages/db/migrations | wc -l)"
if [ "$MIGRATIONS" -gt 0 ] && [ -z "$MIGRATE_ENV" ]; then
  RESULT=held
  if [ "$(cat "$HELD" 2>/dev/null)" != "$NEW" ]; then
    log "update: ${NEW:0:8} brings $MIGRATIONS database change(s), so it waits for you. Run: bash $APP/deploy/siteground/update.sh --migrate ~/oculus-owner.env"
    printf '%s' "$NEW" > "$HELD"
  fi
  exit 0
fi

# From here, any exit before the switch is a failure.
RESULT=failed
say "update: building ${NEW:0:8} in $NEXT (now ${CUR:0:8})."
cd "$NEXT" || exit 1
if ! { git fetch -q origin "$BRANCH" && git checkout -q --force --detach "$NEW"; } >>"$LOG" 2>&1; then
  say "update: couldn't check out ${NEW:0:8} in $NEXT; nothing changed."
  exit 1
fi
# The admin's build is the heaviest step (Vite; it has run out of memory
# under cron, 2026-12-04). When nothing it is built from changed and the
# running copy has a whole build, that build is copied instead (S-184).
RUN_BUILD="$BUILD"
if [ "${OCULUS_UPDATE_ALWAYS_BUILD_ADMIN:-}" != "on" ] &&
  [ -f "$ACTIVE/packages/admin/dist/index.html" ] &&
  git -C "$NEXT" diff --quiet "$CUR" "$NEW" -- packages/admin packages/core package.json package-lock.json 2>>"$LOG"; then
  RUN_BUILD="${OCULUS_UPDATE_SERVER_BUILD:-npm ci --no-audit --no-fund && npm run build:server}"
  log "update: the admin is unchanged since ${CUR:0:8}; its build is copied, not made again."
fi
if ! bash -c "$RUN_BUILD" >>"$LOG" 2>&1; then
  say "update: the build of ${NEW:0:8} failed (details above in $LOG); the site stays on ${CUR:0:8}."
  exit 1
fi
if [ "$RUN_BUILD" != "$BUILD" ]; then
  if ! { rm -rf "$NEXT/packages/admin/dist" && cp -a "$ACTIVE/packages/admin/dist" "$NEXT/packages/admin/dist"; } >>"$LOG" 2>&1; then
    say "update: couldn't copy the admin's build to $NEXT; the site stays on ${CUR:0:8}."
    exit 1
  fi
fi
if [ ! -f "$NEXT/packages/api/dist/cgi.js" ] || [ ! -f "$NEXT/packages/admin/dist/index.html" ]; then
  say "update: the build of ${NEW:0:8} is incomplete; the site stays on ${CUR:0:8}."
  exit 1
fi

if [ -n "$MIGRATE_ENV" ]; then
  # The settings file first: with-env.js must not see itself as the command run.
  WRITER="$("$NODE" -e 'import(process.argv[2]).then(m=>{const v=m.parseEnvFile(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(v.OCULUS_WRITER_ROLE??"")})' "$MIGRATE_ENV" "$NEXT/packages/api/dist/with-env.js")"
  if [ -z "$WRITER" ]; then
    say "update: $MIGRATE_ENV doesn't name OCULUS_WRITER_ROLE; nothing changed."
    exit 1
  fi
  # A backup first (D-271), made by the new copy's tools as the owner, into
  # a private folder. Without one, nothing changes unless the person said
  # they made one with their host.
  BACKUP_DIR="${OCULUS_BACKUP_DIR:-$HOME/oculus-backups}"
  BACKUP_FILE="$BACKUP_DIR/before-${NEW:0:8}-$(date -u '+%Y%m%dT%H%M%SZ').oculus-backup"
  if (umask 077 && mkdir -p "$BACKUP_DIR") && chmod 700 "$BACKUP_DIR" &&
    "$NODE" "$NEXT/packages/api/dist/with-env.js" "$MIGRATE_ENV" -- "$NODE" "$NEXT/packages/db/dist/backup-cli.js" backup "$BACKUP_FILE" >>"$LOG" 2>&1 &&
    [ -s "$BACKUP_FILE" ]; then
    say "update: the database is backed up in $BACKUP_FILE."
  elif [ -n "$HOST_BACKUP_CONFIRMED" ]; then
    say "update: Oculus couldn't back up the database (details in $LOG); going on because you confirmed your host's own backup (--host-backup-confirmed)."
  else
    say "update: Oculus couldn't back up the database (details in $LOG), so the database changes didn't run and the site stays on ${CUR:0:8}. Make a backup with your host (SiteGround: Site Tools > Security > Backups > Create), then run this again with --host-backup-confirmed added at the end; or install PostgreSQL client tools as new as the database and set PG_BIN in the owner's settings file."
    exit 1
  fi
  say "update: running ${NEW:0:8}'s database changes as the owner."
  MIGRATED="$("$NODE" "$NEXT/packages/api/dist/with-env.js" "$MIGRATE_ENV" -- "$NODE" "$NEXT/packages/db/dist/migrate-cli.js" 2>&1)"
  STATUS=$?
  printf '%s\n' "$MIGRATED" | tee -a "$LOG"
  # Exit 0 alone isn't enough: a command that never ran also exits 0.
  if [ "$STATUS" -ne 0 ] || ! printf '%s' "$MIGRATED" | grep -q '^Done: '; then
    say "update: the database changes failed (above); the site stays on ${CUR:0:8}. Some changes may already be in the database."
    exit 1
  fi
  if ! "$NODE" "$NEXT/packages/api/dist/with-env.js" "$MIGRATE_ENV" -- "$NODE" "$NEXT/packages/db/dist/grant-cli.js" "$WRITER" 2>&1 | tee -a "$LOG"; then
    say "update: granting the writer failed (above); the site stays on ${CUR:0:8}."
    exit 1
  fi
fi

# The admin's built files into the web folder (D-228), before the switch,
# so the new index.html never asks for a file that isn't there yet; older
# files stay for pages already open. OCULUS_WEB_DIR, here or in the
# settings file; unset, the files keep coming through Oculus. SiteGround's
# front server answers them itself and lets browsers keep them a year: the
# rest are named by content (assets/) or never change, and index.html links
# react-aria.css, whose name doesn't change, at its content's version
# (?v=…, S-186a, D-254), so it is copied too.
WEB="${OCULUS_WEB_DIR:-}"
ENV_FILE="${OCULUS_ENV_FILE:-$HOME/oculus.env}"
if [ -z "$WEB" ] && [ -r "$ENV_FILE" ]; then
  WEB="$("$NODE" -e 'import(process.argv[2]).then(m=>{const v=m.parseEnvFile(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(v.OCULUS_WEB_DIR??"")})' "$ENV_FILE" "$NEXT/packages/api/dist/with-env.js")"
fi
if [ -n "$WEB" ]; then
  if [ ! -f "$WEB/index.php" ]; then
    say "update: OCULUS_WEB_DIR ($WEB) has no index.php, so it isn't Oculus's web folder; the site stays on ${CUR:0:8}."
    exit 1
  fi
  if ! tar -C "$NEXT/packages/admin/dist" --exclude='*.html' -cf - . | tar -C "$WEB" -xf - 2>>"$LOG"; then
    say "update: copying the admin's files into $WEB failed; the site stays on ${CUR:0:8}."
    exit 1
  fi
  # The web folder's own index.php and .htaccess come from this folder too
  # (they were copied by hand once): a new version of either is put in place
  # whole (copy, then rename), and only over Oculus's own, never over a file
  # someone wrote themselves.
  for pair in "index.php:index.php" "htaccess.txt:.htaccess"; do
    from="$NEXT/deploy/siteground/${pair%%:*}"
    to="$WEB/${pair##*:}"
    if [ -f "$from" ] && ! cmp -s "$from" "$to"; then
      if [ ! -f "$to" ] || grep -qi 'oculus' "$to"; then
        cp "$from" "$to.oculus-new" && mv -f "$to.oculus-new" "$to" \
          && say "update: ${pair##*:} in $WEB replaced with ${NEW:0:8}'s." \
          || say "update: couldn't replace ${pair##*:} in $WEB (kept the old one)."
      else
        say "update: ${pair##*:} in $WEB isn't Oculus's; left as it is."
      fi
    fi
  done
fi

# Switch the link in one step (rename over the old link).
ln -sfn "$NEXT" "$APP.next" && mv -Tf "$APP.next" "$APP" && RESULT=updated
rm -f "$HELD"
say "update: now running ${NEW:0:8} (was ${CUR:0:8})."

# The always-running app (S-186d, D-254), when one is set up: it must run
# the new version too. Until it does, index.php sees the versions differ and
# answers each request in one-request mode, so nothing breaks meanwhile.
# Running from ~/oculus-app in this account, it left its process id here:
# SIGHUP makes it finish what it is answering and start again from the link
# (if it can't start itself again, the host's Node.js app manager must).
ALWAYS_URL="${OCULUS_ALWAYS_ON_URL:-}"
if [ -z "$ALWAYS_URL" ] && [ -r "$ENV_FILE" ]; then
  ALWAYS_URL="$("$NODE" -e 'import(process.argv[2]).then(m=>{const v=m.parseEnvFile(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(v.OCULUS_ALWAYS_ON_URL??"")})' "$ENV_FILE" "$NEXT/packages/api/dist/with-env.js" 2>/dev/null)"
fi
PID_FILE="${OCULUS_ALWAYS_ON_PID_FILE:-$HOME/.oculus-always-on.pid}"
ALWAYS_PID="$(tr -dc '0-9' < "$PID_FILE" 2>/dev/null | head -c 10)"
if [ -n "$ALWAYS_PID" ] && kill -0 "$ALWAYS_PID" 2>/dev/null; then
  if kill -HUP "$ALWAYS_PID" 2>/dev/null; then
    say "update: asked the always-running app (process $ALWAYS_PID) to restart on ${NEW:0:8}; requests are answered in one-request mode until it is back."
  else
    say "update: couldn't ask the always-running app to restart. Restart it in Site Tools > Devs > Node.js; until then each request starts Oculus (slower, nothing breaks)."
  fi
elif [ -n "$ALWAYS_URL" ]; then
  say "update: the always-running app isn't one this script can restart. Restart it (or let the host deploy ${NEW:0:8}) in Site Tools > Devs > Node.js; until it runs ${NEW:0:8}, each request starts Oculus (slower, nothing breaks)."
fi

# The public sites' copies (S-186a, D-254), kept by index.php in
# oculus-cache: fonts and icons are asked for by a name that doesn't change,
# so the old version's go now and the new version makes its own when first
# asked. The stylesheet's and scripts' copies are named by their content and
# stay; any not written for 30 days are cleared (made again if still asked for).
if [ -n "$WEB" ] && [ -d "$WEB/oculus-cache" ]; then
  for site in "$WEB"/oculus-cache/*/; do
    [ -d "$site" ] || continue
    rm -rf "${site}site/fonts" "${site}site/artifact-icons" \
      "${site}favicon.ico" "${site}oculus-icon.svg" "${site}apple-touch-icon.png"
    [ -d "${site}v" ] && find "${site}v" -type f -mtime +30 -delete 2>/dev/null
    [ -d "${site}v" ] && find "${site}v" -mindepth 1 -type d -empty -delete 2>/dev/null
  done
fi
