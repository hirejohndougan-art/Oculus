// The preservation screens of chat L12 (S-594 to S-597) in a real browser, as
// a system manager: Storage health, Preservation settings, Off-site copies
// and the Fixity checks with a failure nobody has looked at. First as this
// throwaway install answers them, then with invented answers that fill every
// part: they fit a desktop and a phone, and Alfa's rules pass. Pictures go to
// test-results/preservation/.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { accessible, collectErrors, signInRoot } from "./helpers";
import { measure } from "./measure";

const SHOTS = join("test-results", "preservation");
const AT = "2026-12-22T10:00:00.000Z";
const RECORD = "3f0e1d2c-4b5a-4697-8877-665544332211";
const SHA = "ab".repeat(32);

const count = (files: number, bytes: number) => ({ files, bytes });
const FILE = {
  sha256: SHA,
  bytes: 48_000_000,
  name: "invented-parade-1912-front-and-back.tif",
  recordId: RECORD,
  recordTitle: "Invented photograph of a parade on Main Street",
  siteId: null,
  copies: 1,
  outcome: "mismatch",
  checkedAt: AT,
  okAt: "2026-09-20T10:00:00.000Z",
  secondOutcome: null,
  offsiteAt: AT,
  format: "Tagged Image File Format 6",
  risk: "preferred",
  scannedAt: null,
  infected: false,
};
const HEALTH = {
  counts: {
    all: count(4_210, 98_000_000_000),
    no_good_copy: count(0, 0),
    one_copy: count(310, 9_000_000_000),
    failing: count(1, 48_000_000),
    never_checked: count(120, 2_000_000_000),
    overdue: count(12, 300_000_000),
    at_risk: count(41, 700_000_000),
    no_offsite: count(310, 9_000_000_000),
    never_scanned: count(4_210, 98_000_000_000),
  },
  copies: [0, 310, 3_900, 0],
  lastCheckedAt: AT,
  cycleDays: 90,
  secondLocation: false,
  offsite: { enabled: true, problem: null },
};
const COPY = {
  key: `${RECORD}/sha256/ab/${SHA}`,
  kind: "file",
  name: "invented-withdrawn-letter.tif",
  bytes: 21_000_000,
  copiedAt: AT,
  failure: null,
  removalAsked: false,
};
const OFFSITE = {
  settings: {
    enabled: true,
    address: "https://s3.us-west-002.example.org/invented-archive/oculus",
    region: "us-west-002",
    keyId: "AKIDFAKEFORTESTS01",
    secretHint: "wxyz",
    bags: true,
    version: 3,
    changedAt: AT,
  },
  state: { lookedAt: AT, reachedAt: AT, problem: "refused", problemSince: AT },
  summary: {
    copied: 3_900,
    copiedBytes: 89_000_000_000,
    waiting: 310,
    waitingBytes: 9_000_000_000,
    failing: 1,
    heldBack: 1,
    onlyOffsite: 1,
    onlyOffsiteBytes: 21_000_000,
    lastCopiedAt: AT,
  },
  files: [COPY],
  bags: [{ ...COPY, key: "bag", kind: "bag", name: "oculus-bag-20261220T100000Z-0123abcd.tar" }],
  failing: [{ ...COPY, key: "failing", name: "invented-map.tif", failure: "occupied" }],
};
const SETTINGS = {
  schedule: { fixityDays: 90, backfillPace: "normal", copyPace: "slow", version: 2 },
  jobs: {
    mode: "cron",
    lines: [
      {
        id: "jobs",
        line: "cd ~/oculus-app && UV_THREADPOOL_SIZE=1 /usr/local/bin/node --v8-pool-size=1 --disable-wasm-trap-handler packages/api/dist/with-env.js ~/oculus.env -- /usr/local/bin/node packages/api/dist/cgi-cron.js >> ~/oculus-cron.log 2>&1",
        everyMinutes: 5,
        state: "ok",
        lastAt: AT,
      },
      {
        id: "updates",
        line: "bash ~/oculus-app/deploy/siteground/update.sh --when-due",
        everyMinutes: 5,
        state: "late",
        lastAt: AT,
      },
    ],
  },
  secondLocation: false,
  offsite: { enabled: true, problem: null },
};
const FIXITY = {
  contents: 4_210,
  current: 4_078,
  neverChecked: 120,
  overdue: 12,
  failing: 1,
  lastCheckedAt: AT,
  cycleDays: 90,
  failingFiles: [
    {
      sha256: SHA,
      location: "primary",
      outcome: "mismatch",
      bytes: 48_000_000,
      checkedAt: AT,
      lastOkAt: "2026-09-20T10:00:00.000Z",
      failures: 1,
      foundSha256: null,
      foundBytes: null,
      otherOutcome: null,
      otherOkAt: null,
      recordId: RECORD,
      siteId: null,
      fileId: RECORD,
      fileName: FILE.name,
      files: 1,
    },
  ],
  second: { copied: 0, waiting: 0, failing: 0, lastCheckedAt: null },
  secondLocation: { state: "not_set" },
  unseen: { count: 1, newest: AT, keys: [`${SHA}:primary`] },
  mailAvailable: false,
};

/** Each screen, its answers, and words that show it is filled. */
const SCREENS = [
  ["storage-health", "Storage health", "health", HEALTH, "Good copies of each file"],
  ["storage-health?list=failing", "Storage health", "health", HEALTH, "invented-parade"],
  ["preservation-settings", "Preservation settings", "settings", SETTINGS, "It has stopped"],
  ["offsite", "Off-site copies", "offsite", OFFSITE, "Kept only off-site"],
  ["fixity", "Fixity checks", "fixity", FIXITY, "nobody has looked yet"],
] as const;

// People look at these pictures.
test.use({ deviceScaleFactor: 2 });

test("the preservation screens, empty and filled, on a desktop and a phone", async ({ page }) => {
  test.setTimeout(240_000);
  mkdirSync(SHOTS, { recursive: true });
  const errors = collectErrors(page);
  await signInRoot(page);
  // As this install answers: nothing stored, nothing set up.
  for (const [path, title] of SCREENS) {
    await page.goto(`/settings/${path}`);
    await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
    await expect(page.getByText(/^Loading/)).toHaveCount(0);
  }
  await page.goto("/settings/offsite");
  await expect(page.getByText(/Nothing is sent anywhere/)).toBeVisible();

  const api = "**/api/system/preservation";
  for (const [, , name, body] of SCREENS) {
    await page.route(`${api}/${name}`, (route) => route.fulfill({ json: body }));
  }
  await page.route(`${api}/health/files?*`, (route) =>
    route.fulfill({ json: { files: [FILE], next: null } }),
  );
  for (const [size, width, height] of [
    ["desktop", 1280, 860],
    ["phone", 360, 740],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const [path, title, , , words] of SCREENS) {
      await page.goto(`/settings/${path}`);
      await expect(page.getByText(new RegExp(words)).first()).toBeVisible();
      await expect(page.getByText(/^Loading/)).toHaveCount(0);
      const file = path.replace(/[^a-z]+/g, "-");
      await page.screenshot({ path: join(SHOTS, `${file}-${size}.png`), fullPage: true });
      if (size === "phone") expect(await measure(page), path).toEqual([]);
      await accessible(page, `${title}, ${size}`);
    }
  }
  expect(errors).toEqual([]);
});
