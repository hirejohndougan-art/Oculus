// The admin on phones (S-544): every main screen at 360 px wide, as a
// system manager. Fails when a screen scrolls the whole page sideways (a
// table, toolbar or form wider than the phone) or when a title or label in a
// list is broken inside a word, or when a button, field or menu is shorter
// than 44 px. Each screen's picture is saved under
// test-results/phone/ with the gate's other artifacts. Set
// OCULUS_PHONE_REPORT=1 to list every finding without failing (the audit used
// while fixing a screen), OCULUS_PHONE_WIDTH to try another width (390), and
// OCULUS_PHONE_ONLY (a pattern) to check only the routes it matches.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { seed, signInRoot } from "./helpers";

const WIDTH = Number(process.env.OCULUS_PHONE_WIDTH ?? "360");
const REPORT = process.env.OCULUS_PHONE_REPORT === "1";
const SHOTS = join("test-results", "phone", String(WIDTH));

/** The site's screens, after `sites/<site>/`. */
const SITE_ROUTES = [
  "",
  "review",
  "records/new",
  "import-ead",
  "import-spreadsheet",
  "batch-upload",
  "authorities",
  "collections",
  "reports",
  "sets",
  "work-stages",
  "photo-tagging",
  "import-books",
  "capture",
  "move-by-scanning",
  "inventories",
  "data-cleaning",
  "link-names",
  "wizards",
  "wizards/add-person",
  "wizards/add-item",
  "wizards/add-loan",
  "wizards/add-borrow",
  "wizards/loan-send",
  "wizards/loan-return",
  "wizards/loan-receive",
  "wizards/add-team-member",
  "wizards/import-spreadsheet",
  "shared",
  "showings",
  "settings",
  "design/menus",
  "design/pages",
  "design/exhibits",
  "design/themes",
  "design/theme-settings",
  "design/page-templates",
  "design/headers-footers",
  "design/redirects",
  "design/search",
  "design/media",
  "design/news",
  "design/events",
  "submissions",
  "item-messages",
  "transcriptions",
  "care",
  "emergency",
  "incidents",
  "rights",
  "copy-requests",
];

/** The organization's screens. */
const ORGANIZATION_ROUTES = [
  "accessions",
  "accessions/new",
  "accessions/register",
  "deeds",
  "donors",
  "donors/giving",
  "donors/insurance",
  "loans",
  "loans/overdue",
  "loans/unexplained",
  "researchers",
  "checkouts",
  "copies",
  "reading-room/statistics",
  "intakes",
  "intakes/new",
  "exits",
  "exits/new",
  "exhibitions",
  "exhibitions/new",
  "deaccessions",
  "deaccessions/new",
  "storage",
  "storage/shelf-report",
  "storage/containers",
  "donor-links",
  "signed-forms",
  "people",
  "people/invite",
  "roles",
  "audit",
  "two-step",
  "notifications",
  "language",
  "claude-connections",
  "deed-templates",
  "settings/sites",
  "settings/templates",
  "settings/new-template",
  "settings/record-types",
  "settings/new-record-type",
  "settings/identifier-types",
  "settings/new-identifier-type",
  "settings/relationship-types",
  "settings/work-stages",
  "settings/sync-conflicts",
  "settings/roles",
  "settings/new-role",
  "settings/sign-in",
  "settings/api-keys",
  "settings/claude",
  "settings/publishing",
  "settings/portal",
  "settings/maps",
  "settings/finding-aids",
  "settings/omeka-import",
  "settings/files",
  "settings/removed-files",
  "settings/preservation",
  "settings/fixity",
  "settings/bags",
  "settings/archivematica",
  "settings/setup",
  "settings/health",
  "settings/problems",
  "settings/updates",
  "settings/backups",
  "settings/time-zone",
];

/** The lists whose first entry is opened and measured too. */
const DETAILS = [
  "",
  "collections",
  "authorities",
  "sets",
  "accessions",
  "donors",
  "loans",
  "storage/containers",
  "people",
  "deed-templates",
  "settings/templates",
  "settings/record-types",
  "settings/identifier-types",
  "settings/roles",
];

interface Finding {
  readonly route: string;
  readonly problem: string;
}

/**
 * What is wrong with the screen as it is: the page wider than the phone
 * (naming the widest parts that stick out), and titles or labels in lists
 * and tables broken inside a word (`word-break: break-all` or
 * `overflow-wrap: anywhere`).
 */
async function measure(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const width = document.documentElement.clientWidth;
    const scroll = document.documentElement.scrollWidth;
    if (scroll > width + 1) {
      const wide: string[] = [];
      for (const element of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
        const box = element.getBoundingClientRect();
        if (box.width === 0 || box.right <= width + 1) continue;
        // Only the outermost part that sticks out, not each of its children.
        const parent = element.parentElement;
        if (
          parent !== null &&
          parent !== document.body &&
          parent.getBoundingClientRect().right > width + 1
        )
          continue;
        let hidden = false;
        for (let up = element.parentElement; up !== null; up = up.parentElement) {
          const style = getComputedStyle(up);
          if (style.overflowX !== "visible" && up.getBoundingClientRect().right <= width + 1) {
            hidden = true;
            break;
          }
        }
        if (hidden) continue;
        const name =
          element.tagName.toLowerCase() +
          (element.className && typeof element.className === "string"
            ? `.${element.className.split(" ")[0] ?? ""}`
            : "");
        wide.push(`${name} to ${String(Math.round(box.right))} px`);
        if (wide.length >= 4) break;
      }
      // Nothing outermost found (the part is inside a box that clips it but
      // still lets the page scroll): name the deepest parts that stick out.
      if (wide.length === 0) {
        const deep = Array.from(document.querySelectorAll<HTMLElement>("body *")).filter(
          (element) =>
            element.children.length === 0 &&
            element.getBoundingClientRect().width > 0 &&
            element.getBoundingClientRect().right > width + 1,
        );
        for (const element of deep.slice(0, 4)) {
          wide.push(
            `${element.tagName.toLowerCase()} “${element.textContent.trim().slice(0, 20)}” to ${String(Math.round(element.getBoundingClientRect().right))} px`,
          );
        }
      }
      problems.push(
        `the page is ${String(scroll)} px wide on a ${String(width)} px screen: ${wide.join("; ")}`,
      );
    }
    for (const element of Array.from(
      document.querySelectorAll<HTMLElement>(
        "main th, main td, main h1, main h2, main h3, main a, main dt, main dd, main label, main li",
      ),
    )) {
      const style = getComputedStyle(element);
      if (style.wordBreak === "break-all" || style.overflowWrap === "anywhere") {
        problems.push(`“${element.textContent.slice(0, 30)}” may break inside a word`);
        break;
      }
    }
    // Controls shorter than a fingertip (44 px, WCAG 2.5.5's size).
    const small: string[] = [];
    for (const element of Array.from(
      document.querySelectorAll<HTMLElement>(
        "main button, main select, main input:not([type=hidden]):not([type=checkbox]):not([type=radio])",
      ),
    )) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      // React Aria's hidden native select (for autofill) is no tap target.
      if (element.closest('[aria-hidden="true"]') !== null) continue;
      if (box.height < 43.5) {
        small.push(
          `${element.tagName.toLowerCase()} “${(element.textContent || (element.getAttribute("aria-label") ?? "")).trim().slice(0, 20)}” ${String(Math.round(box.height))} px`,
        );
      }
    }
    if (small.length > 0) problems.push(`small controls: ${small.slice(0, 5).join("; ")}`);
    return problems;
  });
}

/**
 * Opens a screen and waits until nothing on it still says it is loading;
 * false when something still does after 8 seconds (a part this throwaway
 * install can't answer), and the screen is measured as it is.
 */
async function open(page: Page, route: string): Promise<boolean> {
  await page.goto(route);
  await page.locator("main").first().waitFor();
  return expect(page.getByText(/^Loading/))
    .toHaveCount(0, { timeout: 8_000 })
    .then(
      () => true,
      () => false,
    );
}

/**
 * An open inventory (S-624), as a phone shows it: the place and the scan box
 * on the first screenful, the lists folded under them, and every part a
 * phone's size both folded and open. Signed in already, on one of its screens.
 */
async function inventoryOnPhone(page: Page, siteId: string): Promise<void> {
  // An invented item in an invented room, then a check of the whole site.
  const made = await page.evaluate(async (site) => {
    const me = (await (await fetch("/api/me")).json()) as { csrfToken: string };
    const send = async (path: string, body: unknown, extra: Record<string, string> = {}) => {
      const reply = await fetch(path, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-oculus-csrf": me.csrfToken,
          "x-oculus-site": site,
          ...extra,
        },
        body: JSON.stringify(body),
      });
      const text = await reply.text();
      if (!reply.ok) throw new Error(`${path}: ${String(reply.status)} ${text}`);
      return JSON.parse(text) as Record<string, unknown>;
    };
    const item = (await send("/api/records", {
      record: {
        kind: "object",
        title: "Invented phone check item",
        templateKey: "object",
        fields: {},
      },
    })) as { record: { id: string } };
    const recordId = item.record.id;
    const place = (await send("/api/storage/locations", {
      location: { kind: "storage", level: 0, name: "Invented phone room" },
    })) as { location: { id: string } };
    await send("/api/storage/moves", {
      move: {
        recordId,
        locationId: place.location.id,
        movedOn: "2026-01-02",
        reason: "placement",
      },
    });
    const check = (await send("/api/inventories", {
      siteId: site,
      name: "Phone check",
      scope: { kind: "site" },
    })) as { inventory: { id: string } };
    return check.inventory.id;
  }, siteId);
  await open(page, `/sites/${siteId}/inventories/${made}`);
  const box = await page.getByRole("textbox", { name: /Scan or type/ }).boundingBox();
  const folded = page.locator("summary", { hasText: "Not checked yet (1)" });
  const list = await folded.boundingBox();
  // The place and the scan box are on the first screenful, the list folded under them.
  expect((box?.y ?? 9_999) + (box?.height ?? 0)).toBeLessThan(780);
  expect(list?.y ?? 0).toBeGreaterThan(box?.y ?? 9_999);
  await expect(page.getByRole("button", { name: /^Mark .* missing/ })).toBeHidden();
  expect(await measure(page)).toEqual([]);
  await page.screenshot({ path: join(SHOTS, "site_inventory.png"), fullPage: true });
  await folded.click();
  await expect(page.getByRole("button", { name: /^Mark .* missing/ })).toBeVisible();
  expect(await measure(page)).toEqual([]);
  await page.screenshot({ path: join(SHOTS, "site_inventory_open.png"), fullPage: true });
}

test("every main admin screen fits a phone", async ({ page }) => {
  test.setTimeout(20 * 60_000);
  mkdirSync(SHOTS, { recursive: true });
  await page.setViewportSize({ width: WIDTH, height: 780 });
  const { siteName, pageId } = seed();
  // Every screen is opened here, so each must have its own words with it (S-553).
  const noWords: string[] = [];
  page.on("console", (message) => {
    if (message.text().startsWith("No words for ")) noWords.push(message.text());
  });

  // The sign-in screen, before signing in.
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  const findings: Finding[] = (await measure(page)).map((problem) => ({
    route: "/sign-in",
    problem,
  }));
  await page.screenshot({ path: join(SHOTS, "sign-in.png"), fullPage: true });

  await signInRoot(page);
  await expect(page.getByRole("heading", { level: 1, name: siteName })).toBeVisible();
  const siteId = /\/sites\/([^/?#]+)/.exec(page.url())?.[1];
  expect(siteId, "the site's address after signing in").toBeDefined();

  const only = new RegExp(process.env.OCULUS_PHONE_ONLY ?? "");
  const routes = [
    ...SITE_ROUTES.map((r) => `/sites/${siteId ?? ""}/${r}`),
    // The page editor (it opens the builder), the page builder and the
    // header and footer builders, on the seed's invented page (S-570).
    ...[
      `design/pages/${pageId}`,
      `design/pages/${pageId}/builder`,
      "design/headers-footers/header/builder",
      "design/headers-footers/footer/builder",
    ].map((r) => `/sites/${siteId ?? ""}/${r}`),
    ...ORGANIZATION_ROUTES.map((r) => `/${r}`),
  ].filter((route) => only.test(route));
  /** Measures the screen now showing and keeps its picture. */
  const check = async (route: string, loaded: boolean) => {
    if (!loaded && REPORT) findings.push({ route, problem: "still loading after 8 seconds" });
    await page.waitForTimeout(150);
    const problems = await measure(page);
    for (const problem of problems) findings.push({ route, problem });
    const file = route.replace(/^\/sites\/[^/]+/, "site").replace(/[^a-z0-9-]+/gi, "_") || "home";
    await page.screenshot({ path: join(SHOTS, `${file}.png`), fullPage: true });
  };

  for (const route of routes) {
    let loaded = await open(page, route);
    // The staff API's per-session limits (60 searches a minute) are real:
    // when one refuses, wait out the minute and open the screen again.
    if ((await page.getByText(/Too many tries/).count()) > 0) {
      await page.waitForTimeout(61_000);
      loaded = await open(page, route);
    }
    await check(route, loaded);
    // A list's first entry: the record editor, a collection, a person, a
    // template and the like, as the seed has them.
    const first = page.locator("main table a[href]").first();
    if ((await first.count()) > 0 && DETAILS.some((d) => route.endsWith(`/${d}`))) {
      const href = (await first.getAttribute("href")) ?? "";
      if (href.startsWith("/")) await check(`${route} › first entry`, await open(page, href));
    }
  }

  if (siteId !== undefined && only.test(`/sites/${siteId}/inventories`)) {
    await inventoryOnPhone(page, siteId);
  }

  expect(noWords).toEqual([]);

  const report = findings.map((f) => `${f.route}: ${f.problem}`).join("\n");
  if (REPORT) {
    console.log(report === "" ? "No findings." : report);
    return;
  }
  expect(report, `screens that don't fit a ${String(WIDTH)} px phone`).toBe("");
});
