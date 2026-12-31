#!/bin/bash
# Oculus on shared hosting: get the latest from GitHub (D-227).
#
#   bash ~/oculus-app/deploy/siteground/update.sh --when-due      (cron, every 5 min)
#   bash ~/oculus-app/deploy/siteground/update.sh                 (now, by hand)
#   bash ~/oculus-app/deploy/siteground/update.sh --migrate FILE  (you, by hand)
#   ... --migrate FILE --host-backup-confirmed  (when Oculus can't back up)
#
# Or from the admin (T-126, D-308): a system manager asks in System settings
# > Updates and types the owner's password there. The next cron run sees the
# request, waits (up to 15 minutes) for the password over a private socket
# (update-owner-handoff.js, from the running copy), holds the owner's
# settings in a shell variable only, pipes them to each owner step
# (with-env.js -), and installs the commit the person saw, as --migrate does.
# Its progress goes to oculus-update-db-progress.json for the tab, naming the
# backup if anything fails. The password is never written to a file or log.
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
# - Built once, not here (S-188c, D-309): GitHub builds every commit on main
#   and publishes it on the release `server-builds`. The update downloads the
#   archive for its commit (curl, HTTPS), checks its SHA-256 and every entry
#   (only node_modules, packages/*/dist and oculus-build.json naming the same
#   commit; no links, no ..), and unpacks it into the other copy instead of
#   running npm ci and Vite. A cron run (--when-due) waits up to 30 minutes
#   after the commit for its archive (OCULUS_BUILD_WAIT_MINUTES), trying again
#   at each run; after that, or when the archive is bad or curl is missing, it
#   builds here as before. A run a person asked for (by hand, --migrate, the
#   admin's Update button) waits up to 5 minutes for it (saying so;
#   OCULUS_PERSON_BUILD_WAIT_SECONDS), then installs the newest published build
#   before the tip, and builds here only if there is none (S-347, D-375).
#   OCULUS_BUILD_DOWNLOAD: another address for the archives, or off.
set -uo pipefail

APP="${OCULUS_APP_LINK:-$HOME/oculus-app}"
SLOT_A="${OCULUS_SLOT_A:-$HOME/oculus-src}"
SLOT_B="${OCULUS_SLOT_B:-$HOME/oculus-b}"
BRANCH="${OCULUS_UPDATE_BRANCH:-main}"
LOG="${OCULUS_UPDATE_LOG:-$HOME/oculus-update.log}"
# The log is this account's alone (S-623), whatever the window's umask.
[ -e "$LOG" ] || (umask 077 && : >> "$LOG") 2>/dev/null
[ -f "$LOG" ] && [ ! -L "$LOG" ] && chmod go-rwx "$LOG" 2>/dev/null
STATE="${OCULUS_UPDATE_STATE:-$HOME}"
HELD="$STATE/.oculus-update-held"
LOCK="$STATE/.oculus-update.lock"
# What the last run did, for the admin's Updates tab (D-229): the server reads
# it from the path in its OCULUS_GIT_UPDATES_STATUS.
STATUS_FILE="${OCULUS_GIT_UPDATES_STATUS:-$STATE/oculus-update-status.json}"
# "Check for updates" and Update in the admin leave this file; the next run takes it.
REQUEST_FILE="$(dirname "$STATUS_FILE")/oculus-update-request"
# There while a system manager wants every update to wait for them (S-3130).
ASK_FIRST_FILE="$(dirname "$STATUS_FILE")/oculus-update-ask-first"
# "Install the database update" in the admin (T-126): the request (no
# password in it) and what this script tells the tab while installing it.
DB_REQUEST_FILE="$(dirname "$STATUS_FILE")/oculus-update-db-request"
DB_PROGRESS_FILE="$(dirname "$STATUS_FILE")/oculus-update-db-progress.json"
# The readable versions were last worked out for this pair of commits (S-330).
VERSIONS_KEY="$STATE/.oculus-update-versions-key"
ENV_FILE="${OCULUS_ENV_FILE:-$HOME/oculus.env}"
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

# Where the built archives are (S-188c): OCULUS_BUILD_DOWNLOAD, or the
# release server-builds of the GitHub repository the copy was cloned from.
build_base() {
  local origin
  if [ -n "${OCULUS_BUILD_DOWNLOAD:-}" ]; then
    printf '%s' "$OCULUS_BUILD_DOWNLOAD"
    return
  fi
  origin="$(git -C "$NEXT" remote get-url origin 2>/dev/null)"
  if [[ "$origin" =~ ^(https://github\.com/|git@github\.com:)([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)$ ]]; then
    printf 'https://github.com/%s/%s/releases/download/server-builds' \
      "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]%.git}"
  fi
}

# Downloads, checks and unpacks NEW's built archive into NEXT (S-188c).
# 0 done; 1 not there (not published yet, or the network); 2 no curl,
# sha256sum or tar; 3 refused (bad checksum, an entry outside the build's
# folders, a link, another commit's). The download folder never stays.
download_build() {
  local dir="$STATE/.oculus-build-download" code
  command -v curl >/dev/null 2>&1 && command -v sha256sum >/dev/null 2>&1 &&
    command -v tar >/dev/null 2>&1 || return 2
  rm -rf "$dir" && (umask 077 && mkdir -p "$dir") || return 2
  download_into "$1" "$dir"
  code=$?
  rm -rf "$dir"
  return "$code"
}
download_into() {
  local base="$1" dir="$2" name proto expected actual d p sub
  proto='=https'
  [[ "$base" == file://* ]] && proto='=file'
  name="oculus-build-$NEW.tar.gz"
  curl -fsSL --proto "$proto" --max-time 60 --max-filesize 1024 \
    -o "$dir/$name.sha256" "$base/$name.sha256" 2>>"$LOG" || return 1
  curl -fsSL --proto "$proto" --max-time 900 --retry 2 --max-filesize 524288000 \
    -o "$dir/$name" "$base/$name" 2>>"$LOG" || return 1
  expected="$(head -c 64 "$dir/$name.sha256")"
  actual="$(sha256sum "$dir/$name" | head -c 64)"
  if ! [[ "$expected" =~ ^[0-9a-f]{64}$ ]] || [ "$expected" != "$actual" ]; then
    log "update: the downloaded build of ${NEW:0:8} doesn't match its checksum; refused."
    return 3
  fi
  # Only plain files and folders, only where a build goes, nothing climbing out.
  if ! tar -tzvf "$dir/$name" > "$dir/list" 2>>"$LOG" || grep -qv '^[-d]' "$dir/list" ||
    ! tar -tzf "$dir/$name" > "$dir/names" 2>>"$LOG" ||
    grep -Evq '^(\./)?(oculus-build\.json|node_modules(/.*)?|packages/[a-z][a-z0-9-]*/(dist|node_modules)(/.*)?)$' "$dir/names" ||
    grep -Eq '(^|/)\.\.(/|$)' "$dir/names"; then
    log "update: the downloaded build of ${NEW:0:8} holds something other than built files; refused."
    return 3
  fi
  mkdir "$dir/x" && tar -xzf "$dir/$name" -C "$dir/x" --no-same-owner --no-same-permissions 2>>"$LOG" || return 3
  if ! grep -q "\"commit\":\"$NEW\"" "$dir/x/oculus-build.json" 2>/dev/null ||
    [ ! -d "$dir/x/node_modules" ] || [ ! -f "$dir/x/packages/api/dist/cgi.js" ]; then
    log "update: the downloaded build isn't ${NEW:0:8}'s, or is incomplete; refused."
    return 3
  fi
  # Only for packages this commit has.
  for d in "$dir"/x/packages/*/; do
    p="$(basename "$d")"
    if [ ! -f "$NEXT/packages/$p/package.json" ]; then
      log "update: the downloaded build has a package ($p) this commit doesn't; refused."
      return 3
    fi
  done
  rm -rf "$NEXT/node_modules" "$NEXT"/packages/*/dist "$NEXT"/packages/*/node_modules || return 3
  mv "$dir/x/node_modules" "$NEXT/node_modules" || return 3
  for d in "$dir"/x/packages/*/; do
    p="$(basename "$d")"
    for sub in dist node_modules; do
      if [ -d "$d$sub" ]; then mv "$d$sub" "$NEXT/packages/$p/$sub" || return 3; fi
    done
  done
  # The links the archive leaves out: the workspaces, and tsc for npm scripts.
  mkdir -p "$NEXT/node_modules/@oculus" "$NEXT/node_modules/.bin" || return 3
  for d in "$NEXT"/packages/*/; do
    p="$(basename "$d")"
    [ -f "$d/package.json" ] && { ln -sfn "../../packages/$p" "$NEXT/node_modules/@oculus/$p" || return 3; }
  done
  if [ -f "$NEXT/node_modules/typescript/bin/tsc" ]; then
    ln -sfn ../typescript/bin/tsc "$NEXT/node_modules/.bin/tsc"
  fi
  return 0
}

# The newest published build of main before the tip, for a person's run whose
# own build never came (S-347): a commit on main itself (first parent: builds
# are published only for those) after CUR with the same number of
# database changes as NEW (so the database needs the same), tried newest
# first, at most 20 back. On success NEXT holds that commit and NEW names it;
# otherwise NEXT and NEW are as they were.
older_build() {
  local tip="$NEW" want c now_migs
  want="$(git -C "$NEXT" diff --name-only --diff-filter=A "$CUR" "$tip" -- packages/db/migrations | wc -l)"
  for c in $(git -C "$NEXT" rev-list --first-parent --max-count=21 "$CUR..$tip" 2>/dev/null | tail -n +2); do
    now_migs="$(git -C "$NEXT" diff --name-only --diff-filter=A "$CUR" "$c" -- packages/db/migrations | wc -l)"
    [ "$now_migs" -eq "$want" ] || break
    git -C "$NEXT" checkout -q --force --detach "$c" >>"$LOG" 2>&1 || break
    NEW="$c"
    if download_build "$BASE"; then
      MIGRATIONS="$now_migs"
      say "update: ${tip:0:8}'s build isn't published, so ${c:0:8}'s, the newest that is, is installed instead; the next update brings the rest."
      return 0
    fi
  done
  NEW="$tip"
  git -C "$NEXT" checkout -q --force --detach "$tip" >>"$LOG" 2>&1
  return 1
}

# The backups this script made (S-1446): after an update that finished, only
# the newest OCULUS_KEEP_UPDATE_BACKUPS (5) of them are kept, or a server
# updated often fills its disk with them. Only names written down here are
# ever removed: never one made before this was, by hand, or by another copy
# of Oculus using the same folder.
BACKUPS_MADE="$STATE/.oculus-update-backups"
prune_backups() {
  local keep="${OCULUS_KEEP_UPDATE_BACKUPS:-5}" old
  { [[ "$keep" =~ ^[0-9]{1,4}$ ]] && [ "$keep" -ge 1 ]; } || keep=5
  [ -f "$BACKUPS_MADE" ] && [ ! -L "$BACKUPS_MADE" ] || return 0
  head -n "-$keep" "$BACKUPS_MADE" | while IFS= read -r old; do
    if [[ "${old##*/}" =~ ^before-[0-9a-f]{8}-[0-9]{8}T[0-9]{6}Z\.oculus-backup$ ]] &&
      [ -f "$old" ] && [ ! -L "$old" ]; then
      rm -f -- "$old" && log "update: removed the older backup $old (the newest $keep made before an update are kept)."
    fi
  done
  tail -n "$keep" "$BACKUPS_MADE" > "$BACKUPS_MADE.next" 2>/dev/null &&
    mv -f "$BACKUPS_MADE.next" "$BACKUPS_MADE"
}

log() { printf '%s %s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*" >> "$LOG"; }
say() { log "$*"; printf '%s\n' "$*"; }

MIGRATE_ENV=""
HOST_BACKUP_CONFIRMED=""
# Cron's runs (--when-due) wait for a published build; a person's don't (S-328).
WHEN_DUE=""
if [ "${1:-}" = "--migrate" ]; then
  MIGRATE_ENV="${2:-}"
  if [ -z "$MIGRATE_ENV" ] || [ ! -r "$MIGRATE_ENV" ]; then
    echo "Usage: update.sh --migrate <owner's settings file, e.g. ~/oculus-owner.env> [--host-backup-confirmed]" >&2
    exit 2
  fi
  # Named from the folder this was run in: the script moves to others below.
  [[ "$MIGRATE_ENV" == /* ]] || MIGRATE_ENV="$PWD/$MIGRATE_ENV"
  if [ "${3:-}" = "--host-backup-confirmed" ]; then
    HOST_BACKUP_CONFIRMED=yes
  elif [ -n "${3:-}" ]; then
    echo "Usage: update.sh --migrate <owner's settings file> [--host-backup-confirmed]" >&2
    exit 2
  fi
elif [ "${1:-}" = "--when-due" ]; then
  WHEN_DUE=yes
  # Cron every 5 minutes: a real run only when someone pressed "Check for
  # updates now", or when the last run is 25 minutes old (so still about
  # every half hour otherwise). Nothing is written when it isn't due.
  if [ ! -f "$REQUEST_FILE" ] && [ ! -f "$DB_REQUEST_FILE" ] && [ -f "$STATUS_FILE" ] \
    && [ -z "$(find "$STATUS_FILE" -maxdepth 0 -mmin +25 2>/dev/null)" ]; then
    exit 0
  fi
elif [ -n "${1:-}" ]; then
  echo "Usage: update.sh [--migrate <owner's settings file> | --when-due]" >&2
  exit 2
fi

if ! mkdir "$LOCK" 2>/dev/null; then
  # The lock names the run holding it (T-125b): a run started at once from
  # the admin may be stopped with the web request that started it, and its
  # lock is taken over as soon as its process is gone (the same account's,
  # so kill -0 tells). A lock older than two hours was left by a run that
  # died, whatever it names.
  HELD_BY="$(head -c 16 "$LOCK/pid" 2>/dev/null || true)"
  if { [[ "$HELD_BY" =~ ^[1-9][0-9]{0,9}$ ]] && ! kill -0 "$HELD_BY" 2>/dev/null; } \
    || [ -n "$(find "$LOCK" -maxdepth 0 -mmin +120 2>/dev/null)" ]; then
    [ -n "$HELD_BY" ] && log "The last update run ($HELD_BY) stopped partway; this run takes over."
    rm -f "$LOCK/pid"
    rmdir "$LOCK" 2>/dev/null && mkdir "$LOCK" 2>/dev/null || exit 0
  else
    [ -n "$MIGRATE_ENV" ] && echo "Another update is running; try again in a few minutes." >&2
    exit 0
  fi
fi
printf '%s\n' "$$" > "$LOCK/pid" 2>/dev/null || true
# This run answers any "Check for updates now" waiting. Asked for in the
# admin, it is a person's run (S-328): no waiting for a published build, and
# its progress goes to the tab (S-330).
# "Check for updates" (S-3130) only looks: its second line is "check", and
# what it finds waits in the tab, with what it brings, until Update is
# pressed there (or cron's next ordinary run installs it).
ASKED_IN_ADMIN="" CODE_BACKUP="" SKIP_BACKUP="" CHECK_ONLY=""
if [ -f "$REQUEST_FILE" ]; then
  if grep -qx check "$REQUEST_FILE" 2>/dev/null; then CHECK_ONLY=yes; else ASKED_IN_ADMIN=yes; fi
fi
# Install asked to back up first (S-365): a second line, "backup".
[ -n "$ASKED_IN_ADMIN" ] && grep -qx backup "$REQUEST_FILE" 2>/dev/null && CODE_BACKUP=yes
rm -f "$REQUEST_FILE"
RESULT="" CUR="" NEW="" MIGRATIONS=0
# From the admin (T-126): the owner's settings, in memory only.
FROM_ADMIN="" OWNER_ENV="" STEP="" BACKUP_SHOWN=""
# Progress for the tab (T-126, S-330): every update, whoever or whatever
# started it (S-3130; only those asked for in the admin before). Each step
# with when it began, and a heartbeat: the file is touched every 15 seconds
# while the run works, so a long build or backup still shows it is alive.
PROGRESS="" STARTED_AT="" STEPS_JSON="" LAST_STEP="" HEART=""
# What the file said before this run, put back when this run ends without
# news: its build isn't published yet, or cron met the same failure again.
PROGRESS_BEFORE=""
db_progress() {
  [ -n "$PROGRESS" ] || return 0
  local now kind=database step="${2:-$1}"
  now="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  [ -n "$STARTED_AT" ] || STARTED_AT="$now"
  [ "$MIGRATIONS" -eq 0 ] && kind=code
  case "$1" in
    failed | updated) ;;
    *)
      case "$step" in
        building | backing_up | migrating | granting | placing | switching)
          if [ "$step" != "$LAST_STEP" ]; then
            STEPS_JSON="${STEPS_JSON:+$STEPS_JSON,}{\"step\":\"$step\",\"at\":\"$now\"}"
            LAST_STEP="$step"
          fi
          ;;
      esac
      ;;
  esac
  printf '{"version":1,"at":"%s","state":"%s","commit":"%s","step":"%s","backup":"%s","startedAt":"%s","kind":"%s","steps":[%s]}\n' \
    "$now" "$1" "$NEW" "${2:-}" "$BACKUP_SHOWN" "$STARTED_AT" "$kind" "$STEPS_JSON" \
    > "$DB_PROGRESS_FILE.next" 2>/dev/null && chmod 600 "$DB_PROGRESS_FILE.next" \
    && mv -f "$DB_PROGRESS_FILE.next" "$DB_PROGRESS_FILE"
  if [ -z "$HEART" ]; then
    # A new bash, not a fork of this one: it holds none of this script's
    # variables (the owner's settings above all), and nothing inherited, so
    # whoever reads this run's output isn't kept waiting.
    bash -c 'while sleep "$1"; do kill -0 "$2" 2>/dev/null || exit 0; touch -c "$3" 2>/dev/null; done' \
      oculus-heartbeat "${OCULUS_PROGRESS_HEARTBEAT_SECONDS:-15}" "$$" "$DB_PROGRESS_FILE" \
      </dev/null >/dev/null 2>&1 &
    HEART=$!
  fi
}
# The owner's settings to with-env.js: the file given with --migrate, or the
# ones the admin sent, piped (never a file).
owner_run() {
  if [ -n "$FROM_ADMIN" ]; then
    printf '%s' "$OWNER_ENV" | "$NODE" "$NEXT/packages/api/dist/with-env.js" - -- "$@"
  else
    "$NODE" "$NEXT/packages/api/dist/with-env.js" "$MIGRATE_ENV" -- "$@"
  fi
}
owner_text() {
  if [ -n "$FROM_ADMIN" ]; then printf '%s' "$OWNER_ENV"; else cat "$MIGRATE_ENV"; fi
}
finish_db() {
  # The heartbeat first, or it could touch the file put back below.
  [ -n "$HEART" ] && kill "$HEART" 2>/dev/null
  if [ -n "$PROGRESS" ] && [ "$RESULT" != updated ]; then
    if [ "$RESULT" = waiting_for_build ] ||
      { [ -z "$FROM_ADMIN$ASKED_IN_ADMIN$MIGRATE_ENV" ] &&
        [[ "$PROGRESS_BEFORE" == *'"state":"failed","commit":"'"$NEW"'"'* ]]; }; then
      if [ -n "$PROGRESS_BEFORE" ]; then
        printf '%s\n' "$PROGRESS_BEFORE" > "$DB_PROGRESS_FILE.next" 2>/dev/null &&
          chmod 600 "$DB_PROGRESS_FILE.next" && mv -f "$DB_PROGRESS_FILE.next" "$DB_PROGRESS_FILE"
      else
        rm -f "$DB_PROGRESS_FILE"
      fi
    else
      HEART=done
      db_progress failed "$STEP"
    fi
  fi
  OWNER_ENV=""
}
write_status() {
  [ -n "$RESULT" ] && [ -n "$CUR" ] || return 0
  local running="$CUR"
  [ "$RESULT" = updated ] && running="$NEW"
  # Readable versions and what the update brings, for the tab (S-330, D-349),
  # when the pair of commits changed: by the running copy's own script. Before
  # the status, so the tab never offers an update it can't describe (S-3640).
  local key="$running ${NEW:-$CUR}" copy script
  if [ "$(cat "$VERSIONS_KEY" 2>/dev/null)" != "$key" ] ||
    [ ! -f "$(dirname "$STATUS_FILE")/oculus-update-versions.json" ]; then
    copy="$(readlink -f "$APP" 2>/dev/null)"
    script="$copy/packages/api/dist/update-versions.js"
    if [ -n "$copy" ] && [ -f "$script" ] &&
      "$NODE" "$script" --repo "$copy" --running "$running" --latest "${NEW:-$CUR}" \
        --status "$STATUS_FILE" --log "$LOG" >>"$LOG" 2>&1; then
      printf '%s' "$key" > "$VERSIONS_KEY" 2>/dev/null
    fi
  fi
  printf '{"version":1,"checkedAt":"%s","state":"%s","branch":"%s","running":"%s","latest":"%s","migrations":%d}\n' \
    "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$RESULT" "$BRANCH" "$running" "${NEW:-$CUR}" "$MIGRATIONS" \
    > "$STATUS_FILE.next" 2>/dev/null && mv -f "$STATUS_FILE.next" "$STATUS_FILE"
}
trap 'write_status; finish_db; rm -f "$LOCK/pid"; rmdir "$LOCK" 2>/dev/null' EXIT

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
  rm -f "$HELD" "$DB_REQUEST_FILE"
  exit 0
fi
if ! git merge-base --is-ancestor "$CUR" "$NEW"; then
  RESULT=not_fast_forward
  say "update: ${NEW:0:8} on $BRANCH doesn't follow ${CUR:0:8} (history rewritten?); not updating. A person must look."
  exit 1
fi

MIGRATIONS="$(git diff --name-only --diff-filter=A "$CUR" "$NEW" -- packages/db/migrations | wc -l)"
if [ "$MIGRATIONS" -gt 0 ] && [ -z "$MIGRATE_ENV" ] && [ -f "$DB_REQUEST_FILE" ]; then
  # Asked for in the admin (T-126): the commit the person saw, if it is still
  # between this version and the branch, once the password arrives.
  HANDOFF="$ACTIVE/packages/api/dist/update-owner-handoff.js"
  ASKED="$("$NODE" "$HANDOFF" request --status "$STATUS_FILE" 2>>"$LOG")"
  WANT="${ASKED%% *}"
  if [ -z "$ASKED" ]; then
    rm -f "$DB_REQUEST_FILE"
  elif ! [[ "$WANT" =~ ^[0-9a-f]{40}$ ]] || [ "$WANT" = "$CUR" ] ||
    ! git merge-base --is-ancestor "$CUR" "$WANT" 2>/dev/null ||
    ! git merge-base --is-ancestor "$WANT" "$NEW" 2>/dev/null; then
    log "update: the install asked for in the admin (${WANT:0:8}) isn't waiting here any more; withdrawn."
    rm -f "$DB_REQUEST_FILE"
  else
    log "update: ${WANT:0:8}'s database changes were asked for in the admin; waiting up to 15 minutes for the owner's password."
    OWNER_ENV="$("$NODE" "$HANDOFF" receive --status "$STATUS_FILE" --env "$ENV_FILE" 2>>"$LOG")"
    RECEIVED=$?
    # The request the password came with may have replaced the one read
    # above: its own commit and backup choice count, and only if it is the
    # same commit.
    case "$OWNER_ENV" in
      *"OCULUS_UPDATE_COMMIT='$WANT'"*) SAME=yes ;;
      *) SAME="" ;;
    esac
    if [ "$RECEIVED" -eq 0 ] && [ -n "$OWNER_ENV" ] && [ -n "$SAME" ]; then
      FROM_ADMIN=yes
      NEW="$WANT"
      MIGRATIONS="$(git diff --name-only --diff-filter=A "$CUR" "$NEW" -- packages/db/migrations | wc -l)"
      case "$OWNER_ENV" in
        *"OCULUS_UPDATE_HOST_BACKUP_CONFIRMED='yes'"*) HOST_BACKUP_CONFIRMED=yes ;;
      esac
      # Install's "don't back up" (S-365): only with the host's own backup.
      case "$OWNER_ENV" in
        *"OCULUS_UPDATE_SKIP_BACKUP='yes'"*) [ -n "$HOST_BACKUP_CONFIRMED" ] && SKIP_BACKUP=yes ;;
      esac
      say "update: the owner's password arrived from the admin; installing ${NEW:0:8}."
    elif [ "$RECEIVED" -eq 0 ] && [ -n "$OWNER_ENV" ]; then
      log "update: the password arrived with a request for another commit; nothing installed. Ask again in the admin."
      OWNER_ENV=""
    elif [ "$RECEIVED" -ne 1 ]; then
      # 1 is a refusal it has explained above; anything else (a crash, a
      # signal, Node's 13 for an unsettled await, S-621) is said plainly.
      log "update: the owner's handoff stopped unexpectedly (exit $RECEIVED); nothing installed. The next run tries the request again while it lasts; or install over SSH with --migrate."
      OWNER_ENV=""
    else
      OWNER_ENV=""
    fi
  fi
fi
if [ "$MIGRATIONS" -gt 0 ] && [ -z "$MIGRATE_ENV" ] && [ -z "$FROM_ADMIN" ]; then
  RESULT=held
  if [ "$(cat "$HELD" 2>/dev/null)" != "$NEW" ]; then
    log "update: ${NEW:0:8} brings $MIGRATIONS database change(s), so it waits for you. Install it in the admin (System settings > Updates) or run: bash $APP/deploy/siteground/update.sh --migrate ~/oculus-owner.env"
    printf '%s' "$NEW" > "$HELD"
  fi
  exit 0
fi
# Only looking, or every update waits for a person (S-3130): it is shown in
# the tab and the bell. One that changes nothing but the project's own notes
# is nothing to choose, so it goes in as before.
if [ -z "$MIGRATE_ENV" ] && [ -z "$FROM_ADMIN" ] && [ -z "$ASKED_IN_ADMIN" ] &&
  { [ -n "$CHECK_ONLY" ] || { [ -n "$WHEN_DUE" ] && [ -f "$ASK_FIRST_FILE" ]; }; } &&
  [ -n "$(git diff --name-only "$CUR" "$NEW" | grep -vE '^(docs|design)/|\.md$' | head -n 1)" ]; then
  RESULT=held
  exit 0
fi

# From here, any exit before the switch is a failure.
RESULT=failed
# An admin request for an update with no database changes is moot.
[ -z "$FROM_ADMIN" ] && [ "$MIGRATIONS" -eq 0 ] && rm -f "$DB_REQUEST_FILE"
# The tab shows every update's progress, cron's and a run by hand's too (S-3130).
PROGRESS_BEFORE="$(head -c 4096 "$DB_PROGRESS_FILE" 2>/dev/null)"
PROGRESS=yes
STEP=building
db_progress building
say "update: building ${NEW:0:8} in $NEXT (now ${CUR:0:8})."
cd "$NEXT" || exit 1
if ! { git fetch -q origin "$BRANCH" && git checkout -q --force --detach "$NEW"; } >>"$LOG" 2>&1; then
  say "update: couldn't check out ${NEW:0:8} in $NEXT; nothing changed."
  exit 1
fi
# A version that needs a newer Node than this server has (its package.json's
# engines, ">=<major>.<minor>") is never installed (S-140, D-871).
NEEDS="$("$NODE" -e 'const w=/^>=(\d+)(?:\.(\d+))?/.exec(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).engines?.node??"");const [a,b]=process.versions.node.split(".").map(Number);if(w&&(a<+w[1]||(a===+w[1]&&b<+(w[2]??0)))){process.stdout.write(w[0].slice(2)+" or newer, and this server has "+process.versions.node);process.exitCode=3}' "$NEXT/package.json" 2>>"$LOG")"
if [ $? -eq 3 ]; then
  say "update: ${NEW:0:8} needs Node.js $NEEDS; the site stays on ${CUR:0:8}. Choose a newer Node.js at the host first."
  exit 1
fi
# Built once, elsewhere (S-188c, D-309): the archive for this commit, when
# GitHub has published it. The wait for it is counted from when this server
# first saw the commit.
DOWNLOADED=""
BASE="$(build_base)"
if [ -z "$BASE" ]; then
  log "update: the copy's origin isn't a GitHub repository this script knows; building here (set OCULUS_BUILD_DOWNLOAD for another address)."
elif [ "$BASE" != off ]; then
  WAIT_FILE="$STATE/.oculus-build-wait"
  SEEN="$(cat "$WAIT_FILE" 2>/dev/null)"
  if [ "${SEEN%% *}" != "$NEW" ] || ! [[ "${SEEN##* }" =~ ^[0-9]+$ ]]; then
    SEEN="$NEW $(date +%s)"
    printf '%s\n' "$SEEN" > "$WAIT_FILE" 2>/dev/null
  fi
  WAIT_UNTIL=$(( ${SEEN##* } + 60 * ${OCULUS_BUILD_WAIT_MINUTES:-30} ))
  # A run a person asked for (by hand, --migrate, the admin's Update button)
  # waits only a few minutes (S-347, D-375): GitHub publishes a commit's build
  # about 2 to 3 minutes after the push. It says so, then installs the newest
  # published build at or before the tip, and builds here only as the last
  # resort.
  PERSON=""
  if [ -z "$WHEN_DUE" ] || [ -n "$FROM_ADMIN" ] || [ -n "$ASKED_IN_ADMIN" ]; then PERSON=yes; fi
  PERSON_SECONDS="${OCULUS_PERSON_BUILD_WAIT_SECONDS:-300}"
  PERSON_POLL="${OCULUS_PERSON_BUILD_POLL_SECONDS:-15}"
  [[ "$PERSON_SECONDS" =~ ^[0-9]+$ ]] || PERSON_SECONDS=300
  { [[ "$PERSON_POLL" =~ ^[0-9]+$ ]] && [ "$PERSON_POLL" -ge 1 ]; } || PERSON_POLL=15
  PERSON_UNTIL=$(( $(date +%s) + PERSON_SECONDS ))
  PERSON_TOLD=""
  while :; do
    download_build "$BASE"
    GOT=$?
    if [ "$GOT" -eq 0 ]; then
      DOWNLOADED=yes
      rm -f "$WAIT_FILE"
      log "update: downloaded ${NEW:0:8}'s build and checked it; nothing built here."
      break
    fi
    if [ -n "$PERSON" ]; then
      if [ "$GOT" -eq 1 ] && [ "$(date +%s)" -lt "$PERSON_UNTIL" ] && [ "$(date +%s)" -lt "$WAIT_UNTIL" ]; then
        if [ -z "$PERSON_TOLD" ]; then
          say "update: ${NEW:0:8}'s build isn't published on GitHub yet; waiting up to $(( (PERSON_SECONDS + 59) / 60 )) minute(s) for it (GitHub makes it about 2 to 3 minutes after a push)."
          PERSON_TOLD=yes
        fi
        sleep "$PERSON_POLL"
        continue
      fi
      if [ "$GOT" -eq 1 ] && older_build; then
        DOWNLOADED=yes
        rm -f "$WAIT_FILE"
        break
      fi
      if [ "$GOT" -eq 1 ]; then
        say "update: ${NEW:0:8}'s build still isn't published on GitHub, and no earlier one can be installed instead; building it here now (this takes a few minutes)."
      else
        say "update: no usable published build of ${NEW:0:8} (code $GOT); building it here (this takes a few minutes)."
      fi
      break
    fi
    if [ "$GOT" -eq 2 ] || [ "$(date +%s)" -ge "$WAIT_UNTIL" ]; then
      say "update: no usable published build of ${NEW:0:8} (code $GOT); building it here (this takes a few minutes)."
      break
    fi
    # Cron, with nobody waiting: say so, and try again at the next run.
    log "update: ${NEW:0:8}'s build isn't published yet (code $GOT); trying again at the next run."
    RESULT=waiting_for_build
    exit 0
  done
fi
# The admin's build is the heaviest step (Vite; it has run out of memory
# under cron, 2026-12-04). When nothing it is built from changed and the
# running copy has a whole build, that build is copied instead (S-184).
RUN_BUILD="$BUILD"
if [ -n "$DOWNLOADED" ]; then
  RUN_BUILD=""
elif [ "${OCULUS_UPDATE_ALWAYS_BUILD_ADMIN:-}" != "on" ] &&
  [ -f "$ACTIVE/packages/admin/dist/index.html" ] &&
  git -C "$NEXT" diff --quiet "$CUR" "$NEW" -- packages/admin packages/core package.json package-lock.json 2>>"$LOG"; then
  RUN_BUILD="${OCULUS_UPDATE_SERVER_BUILD:-npm ci --no-audit --no-fund && npm run build:server}"
  log "update: the admin is unchanged since ${CUR:0:8}; its build is copied, not made again."
fi
if [ -n "$RUN_BUILD" ] && ! bash -c "$RUN_BUILD" >>"$LOG" 2>&1; then
  say "update: the build of ${NEW:0:8} failed (details above in $LOG); the site stays on ${CUR:0:8}."
  exit 1
fi
if [ -n "$RUN_BUILD" ] && [ "$RUN_BUILD" != "$BUILD" ]; then
  if ! { rm -rf "$NEXT/packages/admin/dist" && cp -a "$ACTIVE/packages/admin/dist" "$NEXT/packages/admin/dist"; } >>"$LOG" 2>&1; then
    say "update: couldn't copy the admin's build to $NEXT; the site stays on ${CUR:0:8}."
    exit 1
  fi
fi
if [ ! -f "$NEXT/packages/api/dist/cgi.js" ] || [ ! -f "$NEXT/packages/admin/dist/index.html" ]; then
  say "update: the build of ${NEW:0:8} is incomplete; the site stays on ${CUR:0:8}."
  exit 1
fi

if [ -n "$MIGRATE_ENV" ] || [ -n "$FROM_ADMIN" ]; then
  # Read from standard input: with-env.js must not see itself as the command run.
  WRITER="$(owner_text | "$NODE" -e 'import(process.argv[1]).then(m=>{const v=m.parseEnvFile(require("fs").readFileSync(0,"utf8"));process.stdout.write(v.OCULUS_WRITER_ROLE??"")})' "$NEXT/packages/api/dist/with-env.js")"
  if [ -z "$WRITER" ]; then
    say "update: the owner's settings don't name OCULUS_WRITER_ROLE; nothing changed."
    exit 1
  fi
  # A backup first (D-271), made by the new copy's tools as the owner, into
  # a private folder. Without one, nothing changes unless the person said
  # they made one with their host.
  BACKUP_DIR="${OCULUS_BACKUP_DIR:-$HOME/oculus-backups}"
  BACKUP_FILE="$BACKUP_DIR/before-${NEW:0:8}-$(date -u '+%Y%m%dT%H%M%SZ').oculus-backup"
  if [ -n "$SKIP_BACKUP" ]; then
    # The person chose no backup at Install, confirming their host's (S-365).
    say "update: no backup by Oculus first, as asked in the admin (you confirmed your host's own backup)."
  else
  STEP=backing_up
  db_progress backing_up
  if (umask 077 && mkdir -p "$BACKUP_DIR") && chmod 700 "$BACKUP_DIR" &&
    owner_run "$NODE" "$NEXT/packages/db/dist/backup-cli.js" backup "$BACKUP_FILE" >>"$LOG" 2>&1 &&
    [ -s "$BACKUP_FILE" ]; then
    # The tab names it (only plain path characters; otherwise its name).
    if [[ "$BACKUP_FILE" =~ ^[A-Za-z0-9._/~-]+$ ]] && [[ "$BACKUP_FILE" != *..* ]]; then
      BACKUP_SHOWN="$BACKUP_FILE"
    else
      BACKUP_SHOWN="$(basename "$BACKUP_FILE")"
    fi
    say "update: the database is backed up in $BACKUP_FILE."
    printf '%s\n' "$BACKUP_FILE" >> "$BACKUPS_MADE" 2>/dev/null
  elif [ -n "$HOST_BACKUP_CONFIRMED" ]; then
    say "update: Oculus couldn't back up the database (details in $LOG); going on because you confirmed your host's own backup (--host-backup-confirmed)."
  else
    say "update: Oculus couldn't back up the database (details in $LOG), so the database changes didn't run and the site stays on ${CUR:0:8}. Make a backup with your host (SiteGround: Site Tools > Security > Backups > Create), then ask again in the admin and tick that you made one, or run this again with --host-backup-confirmed added at the end; or install PostgreSQL client tools as new as the database and set PG_BIN in the owner's settings file."
    exit 1
  fi
  fi
  say "update: running ${NEW:0:8}'s database changes as the owner."
  STEP=migrating
  db_progress migrating
  MIGRATED="$(owner_run "$NODE" "$NEXT/packages/db/dist/migrate-cli.js" 2>&1)"
  STATUS=$?
  printf '%s\n' "$MIGRATED" | tee -a "$LOG"
  # Exit 0 alone isn't enough: a command that never ran also exits 0.
  if [ "$STATUS" -ne 0 ] || ! printf '%s' "$MIGRATED" | grep -q '^Done: '; then
    say "update: the database changes failed (above); the site stays on ${CUR:0:8}. Some changes may already be in the database."
    exit 1
  fi
  STEP=granting
  db_progress migrating granting
  if ! owner_run "$NODE" "$NEXT/packages/db/dist/grant-cli.js" "$WRITER" 2>&1 | tee -a "$LOG"; then
    say "update: granting the writer failed (above); the site stays on ${CUR:0:8}."
    exit 1
  fi
elif [ -n "$CODE_BACKUP" ]; then
  # Install, for an update with no database changes, asked to back up
  # first (S-365): over the connection the scheduled backups use (T-130),
  # since the site's own database user may not read every sequence and
  # pg_dump then refuses (S-1445), into the same private folder. Without
  # one, nothing changes.
  BACKUP_DIR="${OCULUS_BACKUP_DIR:-$HOME/oculus-backups}"
  BACKUP_FILE="$BACKUP_DIR/before-${NEW:0:8}-$(date -u '+%Y%m%dT%H%M%SZ').oculus-backup"
  STEP=backing_up
  db_progress backing_up
  if [ -r "$ENV_FILE" ] && (umask 077 && mkdir -p "$BACKUP_DIR") && chmod 700 "$BACKUP_DIR" &&
    "$NODE" "$NEXT/packages/api/dist/with-env.js" "$ENV_FILE" -- \
      bash -c 'OCULUS_DATABASE_URL="${OCULUS_BACKUP_DATABASE_URL:-${OCULUS_UPDATE_MIGRATE_DATABASE_URL:-${OCULUS_DATABASE_URL:-}}}" exec "$@"' oculus-backup \
      "$NODE" "$NEXT/packages/db/dist/backup-cli.js" backup "$BACKUP_FILE" >>"$LOG" 2>&1 &&
    [ -s "$BACKUP_FILE" ]; then
    if [[ "$BACKUP_FILE" =~ ^[A-Za-z0-9._/~-]+$ ]] && [[ "$BACKUP_FILE" != *..* ]]; then
      BACKUP_SHOWN="$BACKUP_FILE"
    else
      BACKUP_SHOWN="$(basename "$BACKUP_FILE")"
    fi
    say "update: the database is backed up in $BACKUP_FILE."
    printf '%s\n' "$BACKUP_FILE" >> "$BACKUPS_MADE" 2>/dev/null
  else
    say "update: Oculus couldn't back up the database (details in $LOG), so nothing changed and the site stays on ${CUR:0:8}. Install again without the backup, or set OCULUS_BACKUP_DATABASE_URL (the owner's connection), as System settings > Backups needs too."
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
OWNER_ENV=""
STEP=placing
db_progress switching placing
WEB="${OCULUS_WEB_DIR:-}"
if [ -z "$WEB" ] && [ -r "$ENV_FILE" ]; then
  WEB="$("$NODE" -e 'import(process.argv[2]).then(m=>{const v=m.parseEnvFile(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(v.OCULUS_WEB_DIR??"")})' "$ENV_FILE" "$NEXT/packages/api/dist/with-env.js")"
fi
if [ -n "$WEB" ]; then
  if [ ! -f "$WEB/index.php" ]; then
    say "update: OCULUS_WEB_DIR ($WEB) has no index.php, so it isn't Oculus's web folder; the site stays on ${CUR:0:8}."
    exit 1
  fi
  # Readable by the web server whatever this window's umask (S-623): files
  # 0644 and folders 0755 in the archive (X: folders, and anything already
  # executable), unpacked under umask 022; folders already there keep their
  # own modes (the web folder's own included).
  if ! tar -C "$NEXT/packages/admin/dist" --exclude='*.html' --mode='u=rwX,go=rX,u-s,g-s,o-t' \
    -cf - . | (umask 022 && tar -C "$WEB" --no-overwrite-dir --no-same-owner -xf -) 2>>"$LOG"; then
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
        (umask 022 && cp "$from" "$to.oculus-new") && chmod 0644 "$to.oculus-new" \
          && mv -f "$to.oculus-new" "$to" \
          && say "update: ${pair##*:} in $WEB replaced with ${NEW:0:8}'s." \
          || say "update: couldn't replace ${pair##*:} in $WEB (kept the old one)."
      else
        say "update: ${pair##*:} in $WEB isn't Oculus's; left as it is."
      fi
    fi
  done
fi

# Switch the link in one step (rename over the old link).
STEP=switching
db_progress switching
if ! { ln -sfn "$NEXT" "$APP.next" && mv -Tf "$APP.next" "$APP"; }; then
  say "update: couldn't switch $APP to $NEXT; the site stays on ${CUR:0:8}."
  exit 1
fi
RESULT=updated
db_progress updated
rm -f "$HELD"
prune_backups
say "update: now running ${NEW:0:8} (was ${CUR:0:8})."

# The web server must be able to read the web folder's index.php and
# .htaccess (S-623), checked once the new version runs: a copy by hand, or
# an earlier run, under `umask 077` made SiteGround answer 403 for every
# page. Fixed here, and said.
if [ -n "$WEB" ]; then
  for f in "$WEB/index.php" "$WEB/.htaccess"; do
    if [ -f "$f" ] && [ -z "$(find "$f" -maxdepth 0 -perm -o=r 2>/dev/null)" ]; then
      if chmod 0644 "$f" 2>>"$LOG"; then
        say "update: ${f##*/} in $WEB wasn't readable by the web server; set it to 0644."
      else
        say "update: ${f##*/} in $WEB isn't readable by the web server and couldn't be fixed; set it to 0644 by hand."
      fi
    fi
  done
fi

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
# No file (no always-running app here) is the usual case: say nothing (S-329).
ALWAYS_PID=""
[ -r "$PID_FILE" ] && ALWAYS_PID="$(tr -dc '0-9' 2>/dev/null < "$PID_FILE" | head -c 10)"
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
# oculus-cache: fonts, icons and the page builder's shapes are asked for by a name that doesn't change,
# so the old version's go now and the new version makes its own when first
# asked. The stylesheet's and scripts' copies are named by their content and
# stay; any not written for 30 days are cleared (made again if still asked for).
if [ -n "$WEB" ] && [ -d "$WEB/oculus-cache" ]; then
  # A page being drawn by the old version now is dropped, never kept (S-1004).
  rm -f "$WEB/oculus-cache/.cards-gen"
  printf '%s' "$(date +%s)-$$" > "$WEB/oculus-cache/.cards-gen" 2>/dev/null || :
  for site in "$WEB"/oculus-cache/*/; do
    [ -d "$site" ] || continue
    # Public cards (S-258) too: a new version may show other files.
    rm -rf "${site}site/fonts" "${site}site/artifact-icons" "${site}site/blueprint" "${site}card" \
      "${site}favicon.ico" "${site}oculus-icon.svg" "${site}apple-touch-icon.png"
    [ -d "${site}v" ] && find "${site}v" -type f -mtime +30 -delete 2>/dev/null
    [ -d "${site}v" ] && find "${site}v" -mindepth 1 -type d -empty -delete 2>/dev/null
  done
fi
