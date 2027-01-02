// Shared by the end-to-end tests (D-073, D-081): the seed serve.mjs wrote,
// Siteimprove Alfa's rules on the page as it is, signing in a person who has
// not set up two-step sign-in yet, and collecting script errors and CSP
// refusals.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { Audit, Outcome } from "@siteimprove/alfa-act";
import { Playwright } from "@siteimprove/alfa-playwright";
import rules from "@siteimprove/alfa-rules";
import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import {
  decodeBase32,
  hashPassword,
  newSiteId,
  totpAt,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  acceptInvitation,
  createInvitation,
  insertRoleAssignment,
  insertSite,
  openDatabase,
  sql,
} from "@oculus/db";

export interface Seed {
  readonly email: string;
  readonly editorEmail: string;
  readonly scannerEmail: string;
  /** The system manager (T-048a's System settings). */
  readonly rootEmail: string;
  readonly organizationName: string;
  readonly password: string;
  readonly siteName: string;
  /** S-570's invented page (a draft), opened by the phone check. */
  readonly pageId: string;
  readonly recordTitle: string;
  readonly assetTitle: string;
  /** S-310's cataloger, signed in by collections.spec.ts only. */
  readonly archivistEmail: string;
  /** S-310's invented fonds (a series in it holds an item). */
  readonly collectionTitle: string;
  /** T-073's invented donor (an agent record on the site). */
  readonly donorName: string;
  /** T-062's idle sign-out test's own person. */
  readonly idleEmail: string;
  /** The throwaway database (T-062's test ages its session there). */
  readonly databaseUrl: string;
}

export function seed(): Seed {
  const file = process.env.OCULUS_E2E_SEED;
  if (file === undefined) throw new Error("OCULUS_E2E_SEED is not set");
  return JSON.parse(readFileSync(file, "utf8")) as Seed;
}

/**
 * The WCAG levels a rule's success criteria are at (`["AAA"]` for enhanced
 * contrast), or none for a rule that maps only to techniques and best
 * practices (a skip link first, say).
 */
function criterionLevels(rule: typeof rules extends Iterable<infer R> ? R : never): string[] {
  const levels: string[] = [];
  for (const requirement of rule.requirements) {
    if (requirement.toJSON().type !== "criterion") continue;
    const level: unknown = JSON.parse(
      JSON.stringify((requirement as unknown as { level?: unknown }).level ?? null),
    );
    if (!Array.isArray(level)) continue;
    for (const entry of level) {
      if (Array.isArray(entry) && typeof entry[0] === "string") levels.push(entry[0]);
    }
  }
  return levels;
}

/**
 * The rules checked: every Alfa rule except those whose success criteria are
 * all at level AAA (enhanced contrast 1.4.6, visual presentation 1.4.8,
 * target size 2.5.5 and the like). Oculus aims at WCAG 2.1 AA (T-045);
 * techniques and best practices stay in.
 */
const IN_SCOPE = [...rules].filter((rule) => {
  const levels = criterionLevels(rule);
  return levels.length === 0 || levels.some((l) => l === "A" || l === "AA");
});

/**
 * Runs Alfa's rules on the page as it is now; fails with the failed rules'
 * addresses. `modal`: a dialog that hides the rest of the page is open (see
 * `accessibleDialog`).
 */
export async function accessible(
  page: Page,
  screen: string,
  options: { readonly modal?: boolean } = {},
): Promise<void> {
  if (options.modal === true) return accessibleDialog(page, screen);
  expect(await failures(page), `Alfa on ${screen}`).toEqual([]);
}

/**
 * The same while a dialog is open over the page, but for the two best
 * practices about how a whole page starts (its first heading, r61, and a way
 * past its menus, r87): the page itself is out of reach behind the dialog.
 */
export async function accessibleDialog(page: Page, screen: string): Promise<void> {
  const failed = (await failures(page)).filter((uri) => !/sia-r(?:61|87)(?: |$)/.test(uri));
  expect(failed, `Alfa on ${screen}`).toEqual([]);
}

/**
 * Alfa leaves out a whole style sheet when one rule in it is of a kind it
 * doesn't know (`@container`), and the page builder keeps the site's styles
 * in sheets its script adopts: the white words of the site's dark header,
 * drawn round a page, were white on white to it. While it looks, the rules it
 * knows of those sheets are at the end of the last linked one, where they
 * count the same.
 */
async function withAdoptedStyles<T>(page: Page, look: () => Promise<T>): Promise<T> {
  const undo = await page.evaluateHandle(() => {
    const unread = (rule: CSSRule): boolean =>
      !/^CSS(?:Style|Media|Supports|FontFace|Keyframes|LayerBlock|LayerStatement)Rule$/.test(
        rule.constructor.name,
      ) ||
      (/^CSS(?:Media|Supports|LayerBlock)Rule$/.test(rule.constructor.name) &&
        Array.from((rule as CSSGroupingRule).cssRules).some(unread));
    const added: [CSSStyleSheet, number][] = [];
    const show = (doc: Document) => {
      const last = Array.from(doc.styleSheets)
        .filter((sheet) => !sheet.disabled && sheet.media.length === 0)
        .at(-1);
      const rules = doc.adoptedStyleSheets
        .flatMap((sheet) => Array.from(sheet.cssRules))
        .filter((rule) => !unread(rule));
      if (last !== undefined) {
        for (const rule of rules) last.insertRule(rule.cssText, last.cssRules.length);
        added.push([last, rules.length]);
      }
      for (const frame of Array.from(doc.querySelectorAll("iframe")))
        if (frame.contentDocument !== null) show(frame.contentDocument);
    };
    show(document);
    return () => {
      for (const [sheet, count] of added)
        for (let n = 0; n < count; n += 1) sheet.deleteRule(sheet.cssRules.length - 1);
    };
  });
  try {
    return await look();
  } finally {
    await undo.evaluate((run) => {
      run();
    });
  }
}

async function failures(page: Page): Promise<readonly string[]> {
  const alfaPage = await withAdoptedStyles(page, async () =>
    Playwright.toPage(await page.evaluateHandle(() => window.document)),
  );
  const outcomes = await Audit.of(alfaPage, IN_SCOPE).evaluate();
  return (
    [...outcomes]
      .filter((o) => Outcome.isFailed(o))
      // The rule, and the element it is about, so what to change is known.
      .map((o) => {
        // One rule is about several elements at once.
        const { target } = o as { target: { toString: () => string } };
        const alone = target.toString();
        const several = Symbol.iterator in target && alone.startsWith("[object");
        const about = several ? [...(target as Iterable<unknown>)].map(String).join(" | ") : alone;
        return `${o.rule.uri} ${about.replace(/\s+/g, " ").slice(0, 200)}`;
      })
  );
}

/** Script errors and CSP refusals on the page (a 401 before signing in is expected). */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) {
      errors.push(message.text());
    }
  });
  return errors;
}

/**
 * Signs in a person who hasn't set up two-step sign-in, sets it up with a
 * code computed from the key on the page, and continues past the recovery
 * codes, by keyboard. Runs Alfa on each screen when `check` is set.
 */
export async function signInAndSetUp(
  page: Page,
  email: string,
  password: string,
  check = false,
): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  if (check) await accessible(page, "Sign in");
  await page.getByLabel("Email").focus();
  await page.keyboard.type(email);
  await page.keyboard.press("Tab");
  await page.keyboard.type(password);
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: "Set up two-step sign-in" })).toBeVisible();
  if (check) await accessible(page, "Set up two-step sign-in");
  // "Start setting up" stays disabled until the waiting sign-in's state has
  // loaded (SetUp.tsx); a key pressed before then does nothing. One press,
  // once it is enabled. The set-up step hashes and seals the key, so the
  // code gets time on a loaded machine.
  const qr = page.getByRole("img", { name: /QR code/ });
  const start = page.getByRole("button", { name: "Start setting up" });
  await expect(start).toBeEnabled();
  await start.press("Enter");
  await expect(qr).toBeVisible({ timeout: 15_000 });
  if (check) await accessible(page, "Scan the code");
  const key = (await page.locator("code").first().textContent()) ?? "";
  const secret = decodeBase32(key.replace(/\s+/g, ""));
  if (secret === undefined) throw new Error("the key on the page isn't base32");
  await page.getByLabel("6-digit code from the app").focus();
  await page.keyboard.type(totpAt(secret, Math.floor(Date.now() / 1000)));
  await page.keyboard.press("Enter");

  const codes = page.getByRole("list", { name: "Recovery codes" });
  await expect(codes.getByRole("listitem")).toHaveCount(10);
  if (check) await accessible(page, "Recovery codes");
  await page.getByRole("checkbox", { name: /I have saved these codes/ }).focus();
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "Continue to Oculus" }).press("Enter");
}

/**
 * The first admin's unused recovery codes, kept beside the seed by the test
 * that set up its two-step sign-in (people.spec.ts), so a later test can
 * sign the same account in (there is only one system manager, D-019).
 */
function rootCodesFile(): string {
  const file = process.env.OCULUS_E2E_SEED;
  if (file === undefined) throw new Error("OCULUS_E2E_SEED is not set");
  return `${file}.root-recovery.json`;
}

export function saveRootRecoveryCodes(codes: readonly string[]): void {
  writeFileSync(rootCodesFile(), JSON.stringify(codes));
}

/** The first admin's authenticator key, for when the ten recovery codes are used up. */
export function saveRootKey(key: string): void {
  writeFileSync(`${rootCodesFile()}.key`, key);
}

/** A code from the first admin's authenticator; each code is taken once, so the next one is waited for. */
async function rootAuthenticatorCode(): Promise<string> {
  const file = `${rootCodesFile()}.key`;
  const secret = decodeBase32(readFileSync(file, "utf8").replace(/\s+/g, ""));
  if (secret === undefined) throw new Error("the first admin's key isn't base32");
  const used = `${file}.used`;
  const last = existsSync(used) ? Number(readFileSync(used, "utf8")) : -1;
  const step = () => Math.floor(Date.now() / 30_000);
  while (step() <= last) await new Promise((resolve) => setTimeout(resolve, 500));
  writeFileSync(used, String(step()));
  return totpAt(secret, Math.floor(Date.now() / 1000));
}

/**
 * Signs in the first admin: with a saved recovery code if its two-step
 * sign-in is set up already (its authenticator once those are used up), else
 * by setting it up. Chooses the
 * organization when asked (a system manager with no membership).
 */
export async function signInRoot(page: Page): Promise<void> {
  const { rootEmail, password } = seed();
  const file = rootCodesFile();
  const codes = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as string[]) : [];
  const code = codes.shift();
  if (code === undefined && !existsSync(`${file}.key`)) {
    await signInAndSetUp(page, rootEmail, password);
    return;
  }
  saveRootRecoveryCodes(codes);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await page.getByLabel("Email").fill(rootEmail);
  await page.getByLabel("Password").fill(password);
  await page.keyboard.press("Enter");
  if (code === undefined) {
    await page.getByLabel("6-digit code").fill(await rootAuthenticatorCode());
  } else {
    await page.getByRole("button", { name: "Use a recovery code instead" }).click();
    await page.getByLabel("Recovery code").fill(code);
  }
  await page.getByRole("button", { name: "Continue" }).click();
  // A system manager isn't asked for an organization (S-2210).
  try {
    await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"), { timeout: 30_000 });
  } catch (error) {
    // What the page said, since this has failed now and then with no trace of why.
    const said = await page.getByRole("main").allInnerTexts();
    throw new Error(`not signed in, at ${page.url()}: ${said.join(" ").slice(0, 600)}`, {
      cause: error,
    });
  }
}

/**
 * Opens the seed's own site after signing in. Once another test has made a
 * second site, whoever has no site yet is asked to choose one first.
 */
export async function openSeedSite(page: Page): Promise<void> {
  const link = page.locator('a[href^="/sites/"]').first();
  const choice = page.getByRole("button", { name: new RegExp(`^${seed().siteName}`) }).first();
  await link.or(choice).first().waitFor();
  if (!(await link.isVisible())) await choice.click();
  await link.click();
  await expect(page).toHaveURL(/\/sites\/[0-9a-f-]{36}/);
}

/**
 * Moves every session of the person with `email` back by `seconds`, as the
 * database's owner, with the session change triggers off inside this one
 * transaction (as the unit tests' `ageSession`, D-067): the server-side half
 * of T-062's fake clock, so the server sees the session as unused that long.
 */
export async function ageSessionsOf(email: string, seconds: number): Promise<void> {
  const db = openDatabase(seed().databaseUrl, { max: 1 });
  try {
    await db.transaction(async (q) => {
      await q.execute(sql`ALTER TABLE public.sessions DISABLE TRIGGER sessions_check_change`);
      await q.execute(sql`ALTER TABLE public.sessions DISABLE TRIGGER zzzz_sessions_keep_identity`);
      await q.execute(sql`
        UPDATE public.sessions s SET
          signed_in_at = s.signed_in_at - make_interval(secs => ${seconds}),
          created_at = s.created_at - make_interval(secs => ${seconds}),
          rotated_at = s.rotated_at - make_interval(secs => ${seconds}),
          password_at = s.password_at - make_interval(secs => ${seconds}),
          second_step_at = s.second_step_at - make_interval(secs => ${seconds}),
          expires_at = s.expires_at - make_interval(secs => ${seconds}),
          last_seen_at = s.last_seen_at - make_interval(secs => ${seconds})
        WHERE s.user_id = (SELECT u.id FROM public.users u WHERE u.email = ${email})`);
      await q.execute(sql`ALTER TABLE public.sessions ENABLE ALWAYS TRIGGER sessions_check_change`);
      await q.execute(
        sql`ALTER TABLE public.sessions ENABLE ALWAYS TRIGGER zzzz_sessions_keep_identity`,
      );
    });
  } finally {
    await db.close();
  }
}

/**
 * Turns the organization's approval step on or off (T-035a, D-137), as the
 * database's owner in the system manager's name: the review queue's test
 * needs it on for a moment (T-049), and the other specs need it off.
 */
export async function setApprovalStep(on: boolean): Promise<void> {
  const db = openDatabase(seed().databaseUrl, { max: 1 });
  try {
    await db.execute(sql`
      UPDATE public.organizations SET approval_required = ${on}::boolean,
        approval_changed_by = (SELECT u.id FROM public.users u WHERE u.email = ${seed().rootEmail}),
        approval_changed_at = clock_timestamp()
      WHERE approval_required IS DISTINCT FROM ${on}::boolean`);
  } finally {
    await db.close();
  }
}

/**
 * A second site with a password, and a new member with a cataloger's role
 * on it alone (S-099's unlock page test), made straight in the throwaway
 * database as its owner: the site, the invitation accepted, the role, and
 * the site's password row as `setSitePassword` writes it (version 1, set by
 * the system manager). Made by the test itself, after the other specs'
 * people have their one site, so nobody else's landing page changes.
 */
export async function makeLockedSite(input: {
  readonly siteName: string;
  readonly email: string;
  readonly displayName: string;
  readonly sitePassword: string;
}): Promise<void> {
  const { databaseUrl, rootEmail, password } = seed();
  const db = openDatabase(databaseUrl, { max: 2 });
  const must = <T>(result: { ok: true; value: T } | { ok: false; issues: unknown }): T => {
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    return result.value;
  };
  try {
    const [place] = await db.rows<{ organization_id: OrganizationId; root: UserId }>(sql`
      SELECT o.id::text AS organization_id, u.id::text AS root
      FROM public.organizations o, public.users u WHERE u.email = ${rootEmail} LIMIT 1`);
    if (place === undefined) throw new Error("the seed has no organization or system manager");
    const organizationId = place.organization_id;
    const siteId = newSiteId();
    must(await insertSite(db, { id: siteId, organizationId, name: input.siteName }));
    const box: { token: string }[] = [];
    must(
      await createInvitation(
        db,
        { organizationId, email: input.email, invitedBy: place.root },
        (message) => {
          box.push(message);
          return Promise.resolve();
        },
      ),
    );
    const userId = must(
      await acceptInvitation(db, {
        token: box[0]?.token ?? "",
        organizationId,
        email: input.email,
        displayName: input.displayName,
        password,
      }),
    ).userId;
    must(
      await insertRoleAssignment(db, {
        id: crypto.randomUUID(),
        organizationId,
        userId,
        role: "cataloger",
        siteId,
        scope: null,
        grantedBy: place.root,
      }),
    );
    const stored = await hashPassword(input.sitePassword);
    await db.execute(sql`
      INSERT INTO public.site_passwords (organization_id, site_id, password_hash, version, set_by)
      VALUES (${organizationId}::uuid, ${siteId}::uuid, ${stored}, 1, ${place.root}::uuid)`);
  } finally {
    await db.close();
  }
}

/** From the home signing in leads to (T-204f) to the site's item records, by keyboard. */
export async function openItems(page: Page, siteName: string): Promise<void> {
  await expect(page.getByRole("heading", { level: 1, name: "What needs you today" })).toBeVisible();
  const link = page.getByRole("link", { name: "All item records" });
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Items", exact: true })).toBeVisible();
  await expect(page.getByText(`object on ${siteName}.`)).toBeVisible();
}

/**
 * Opens one of the sidebar's areas (T-204a) by keyboard; its pages are then
 * tabs across the top, in a navigation with the area's name.
 */
export async function openArea(page: Page, name: string): Promise<Locator> {
  // Settings is the cog in the top bar (S-3080).
  const place =
    name === "Settings"
      ? page.getByRole("banner")
      : page.getByRole("navigation", { name: "Oculus" });
  const link = place.getByRole("link", { name, exact: true });
  await expect(link).toBeVisible();
  await link.focus();
  await page.keyboard.press("Enter");
  // Settings has two rows of tabs of its own (S-3080).
  const tabs = page.getByRole("navigation", {
    name: name === "Settings" ? "All settings" : name,
    exact: true,
  });
  await expect(tabs).toBeVisible();
  return tabs;
}

/**
 * A new member of the seed's organization with roles on its site, made
 * straight in the throwaway database as its owner, for a test that needs its
 * own person: the seed's have one two-step set-up each, and the system
 * manager's ten recovery codes are shared by every spec that signs in as them.
 */
export async function makeMember(input: {
  readonly email: string;
  readonly displayName: string;
  readonly roles: readonly ("read_only" | "cataloger" | "donor_relations" | "site_manager")[];
}): Promise<void> {
  const { databaseUrl, rootEmail, password, siteName } = seed();
  const db = openDatabase(databaseUrl, { max: 2 });
  const must = <T>(result: { ok: true; value: T } | { ok: false; issues: unknown }): T => {
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    return result.value;
  };
  try {
    const [place] = await db.rows<{
      organization_id: OrganizationId;
      site_id: SiteId;
      root: UserId;
    }>(sql`
      SELECT s.organization_id::text AS organization_id, s.id::text AS site_id, u.id::text AS root
      FROM public.sites s, public.users u
      WHERE u.email = ${rootEmail} AND s.name = ${siteName} LIMIT 1`);
    if (place === undefined) throw new Error("the seed has no site or system manager");
    const box: { token: string }[] = [];
    must(
      await createInvitation(
        db,
        { organizationId: place.organization_id, email: input.email, invitedBy: place.root },
        (message) => {
          box.push(message);
          return Promise.resolve();
        },
      ),
    );
    const userId = must(
      await acceptInvitation(db, {
        token: box[0]?.token ?? "",
        organizationId: place.organization_id,
        email: input.email,
        displayName: input.displayName,
        password,
      }),
    ).userId;
    for (const role of input.roles) {
      must(
        await insertRoleAssignment(db, {
          id: crypto.randomUUID(),
          organizationId: place.organization_id,
          userId,
          role,
          siteId: place.site_id,
          scope: null,
          grantedBy: place.root,
        }),
      );
    }
  } finally {
    await db.close();
  }
}

/** Asks the staff API as the signed-in page does; throws on a refusal. */
export async function ask(
  page: Page,
  siteId: string,
  method: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Record<string, unknown>> {
  const answer = await page.evaluate(
    async ({ siteId, method, path, body, headers }) => {
      const me = (await (await fetch("/api/me")).json()) as { csrfToken: string };
      const file = typeof body === "string";
      const got = await fetch(path, {
        method,
        headers: {
          ...(body === undefined
            ? {}
            : { "content-type": file ? "application/octet-stream" : "application/json" }),
          "x-oculus-csrf": me.csrfToken,
          "x-oculus-site": siteId,
          ...headers,
        },
        body: file ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0)) : JSON.stringify(body),
      });
      return { status: got.status, text: await got.text() };
    },
    { siteId, method, path, body, headers },
  );
  expect(answer.status, `${method} ${path}: ${answer.text.slice(0, 500)}`).toBeLessThan(300);
  return answer.text === "" ? {} : (JSON.parse(answer.text) as Record<string, unknown>);
}

/** An invented PNG (a gradient) of a size, made here with zlib. */
export function gradientPng(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes: Buffer) => {
    let c = 0xffffffff;
    for (const b of bytes) c = (crcTable[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const typed = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(typed.length + 8);
    out.writeUInt32BE(data.length, 0);
    typed.copy(out, 4);
    out.writeUInt32BE(crc(typed), typed.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * (width * 3 + 1) + 1 + x * 3;
      rows[i] = Math.round((x / width) * 200) + 40;
      rows[i + 1] = Math.round((y / height) * 120) + 60;
      rows[i + 2] = 150;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Publishes the design, whatever the accessibility check asks about. It waits
 * for the server's answer: the words on the page may still be those of the
 * publish before.
 */
export async function publish(page: Page): Promise<void> {
  const press = async (name: string): Promise<number> => {
    const [answer] = await Promise.all([
      page.waitForResponse(
        (r) => r.request().method() === "POST" && r.url().endsWith("/design/publish"),
      ),
      page.getByRole("button", { name, exact: true }).click(),
    ]);
    return answer.status();
  };
  let status = await press("Publish");
  if (status === 409) status = await press("Publish anyway");
  expect(status).toBe(200);
  await expect(page.getByText("Published. The public site shows", { exact: false })).toBeVisible();
  // The public pages keep a site's look for up to two seconds (PUBLIC_LOOK_CACHE_MS,
  // S-113): a visitor sooner than that may still get the one before.
  await page.waitForTimeout(2_100);
}

/** Makes an exhibit from the list, as someone would; where its workspace is. */
export async function makeExhibit(page: Page, siteId: string, name: string): Promise<string> {
  await page.goto(`/sites/${siteId}/design/exhibits`);
  await page.getByRole("link", { name: "Create exhibit" }).click();
  await page.getByRole("textbox", { name: "Name of the exhibit" }).fill(name);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your opening page" })).toBeVisible();
  // The rest of the steps are the wizard's own test's: here they are left for later.
  const exhibit = new URL(page.url()).pathname.replace(/\/setup\/2$/, "");
  await page.goto(`${exhibit}/overview`);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return exhibit;
}

/** In the page builder, every setting of the part that is chosen: its Style and Advanced tabs too (S-3240). */
export async function moreChoices(page: Page): Promise<void> {
  await page.getByRole("button", { name: "More choices: size, spacing, colors" }).click();
}

/** In the page builder, what can be put on the page. */
export async function toElements(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "What to work on" })
    .getByRole("button", { name: "Elements", exact: true })
    .click();
}

/** A page of an exhibit saves by itself (S-2950): waits until what was just changed is saved. */
export async function savedInBuilder(page: Page): Promise<void> {
  await expect(page.locator(".pl-saved").getByText(/^Saved by itself, /)).toBeVisible();
}

/** An exhibit's Overview saves by itself (S-2950): waits until what was just changed is saved. */
export async function savedByItself(page: Page, part = "Name and description"): Promise<void> {
  const region = page.getByRole("region", { name: part });
  await expect(region.getByText(/^Saved by itself, /)).toBeVisible();
}

/** Moves an exhibit to the Trash, from the site, or with `place` from there, and erases it for good. */
export async function eraseExhibit(
  page: Page,
  siteId: string,
  name: string,
  place: "site" | "drafts" | "past" | "trash" = "site",
): Promise<void> {
  const list = `/sites/${siteId}/design/exhibits`;
  if (place !== "trash") {
    await page.goto(place === "site" ? list : `${list}?show=${place}`);
    await page.getByRole("button", { name: `Delete: ${name}`, exact: true }).click();
    await page.getByRole("button", { name: "Delete it" }).click();
    await expect(page.getByText(`${name} was deleted.`)).toBeVisible();
  }
  await page.goto(`${list}?show=trash`);
  await page.getByRole("button", { name: `Delete forever now: ${name}` }).click();
  await page.getByRole("button", { name: "Erase it for good" }).click();
  await expect(page.getByText(`${name} was erased for good.`)).toBeVisible();
}

/**
 * Presses a button that asks the server, and again after a minute when the
 * answer is "Too many tries": the phone check reads more than 600 times in a
 * minute, so the change itself can be refused, which the page says (S-3830).
 */
async function pressPatiently(page: Page, name: string, done: () => Promise<boolean>) {
  const button = page.getByRole("button", { name, exact: true });
  const refused = page.getByText(/Too many tries/);
  await button.click();
  await expect
    .poll(async () => (await done()) || (await refused.count()) > 0, { timeout: 15_000 })
    .toBe(true);
  if (await done()) return;
  await page.waitForTimeout(61_000);
  await button.click();
  await expect.poll(done, { timeout: 15_000 }).toBe(true);
}

/** Moves the exhibit open on its Publish tab, which isn't on the site, to the Trash, and empties that. */
export async function throwAway(page: Page, siteId: string): Promise<void> {
  await page.getByRole("button", { name: "Move to the Trash" }).click();
  await pressPatiently(page, "Move it to the Trash", () =>
    Promise.resolve(new URL(page.url()).pathname.endsWith("/design/exhibits")),
  );
  await page.goto(`/sites/${siteId}/design/exhibits?show=trash`);
  const erase = page.getByRole("button", { name: /^Delete forever now: / });
  await expect(erase.first()).toBeVisible();
  for (let left = await erase.count(); left > 0; left -= 1) {
    await erase.first().click();
    const erased = page.getByText(/was erased for good\./);
    await pressPatiently(page, "Erase it for good", async () => (await erased.count()) > 0);
    // The phone check reads more than 600 times in a minute, so the list's own
    // re-read can be refused: it says so, and the minute is waited out.
    const old = page.getByText(/This list couldn't be read again.*Too many tries/);
    await expect
      .poll(async () => (await erase.count()) === left - 1 || (await old.count()) > 0)
      .toBe(true);
    if ((await old.count()) > 0) {
      await page.waitForTimeout(61_000);
      await page.reload();
    }
    await expect(erase).toHaveCount(left - 1);
  }
  await expect(page.getByText("The Trash is empty.")).toBeVisible();
}

/** Uploads a picture in "Add a photo", with its description and that it may be shown (S-2760). */
export async function uploadIn(
  picker: Locator,
  file: { readonly name: string; readonly buffer: Buffer },
  shows: string,
  add = "Add to the page",
): Promise<void> {
  await picker.getByRole("tab", { name: "Upload a file" }).click();
  await picker
    .getByLabel(/Picture file/)
    .setInputFiles({ name: file.name, mimeType: "image/png", buffer: file.buffer });
  await picker.getByLabel(/What the picture shows/).fill(shows);
  await picker.getByLabel("May we show it?").selectOption("permission");
  await picker.getByRole("button", { name: add }).click();
  await expect(picker).toHaveCount(0);
}

/** An invented picture: a field, a barn and a sun, with the barn at `x`. */
export async function scene(
  browser: Browser,
  width: number,
  height: number,
  x: number,
  sky: string,
) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<body style="margin:0"><svg width="${String(width)}" height="${String(height)}"
    viewBox="0 0 100 75" preserveAspectRatio="xMidYMid slice"><rect width="100" height="75" fill="${sky}"/>
    <circle cx="82" cy="14" r="7" fill="#f3dfa2"/><path d="M0 48 Q30 40 60 47 T100 44 V75 H0Z" fill="#8a9a5b"/>
    <path d="M0 58 Q40 52 100 60 V75 H0Z" fill="#6d7d45"/><g transform="translate(${String(x)} 30)">
    <path d="M0 10 L10 0 L20 10 V26 H0Z" fill="#8c3b2a"/><rect x="7" y="14" width="6" height="12" fill="#f4eee0"/>
    </g></svg></body>`);
  const png = await page.screenshot({ type: "png" });
  await page.close();
  return png;
}

/** Adds a picture under Design's Pictures, saying what it shows and that it may be shown (S-2810). */
export async function addSitePicture(
  page: Page,
  design: string,
  file: { readonly name: string; readonly buffer: Buffer },
  shows: string,
): Promise<void> {
  await page.goto(`${design}/media`);
  await page.getByRole("button", { name: "Add pictures" }).click();
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles({ name: file.name, mimeType: "image/png", buffer: file.buffer });
  await page.getByRole("button", { name: `Say where it came from: ${file.name}` }).click();
  const asked = page.getByRole("dialog", { name: "Where it came from" });
  await asked.getByLabel(/What the picture shows/).fill(shows);
  await asked.getByLabel("May we show it?").selectOption("permission");
  await asked.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Done" })).toBeVisible();
  await page.getByRole("button", { name: "Back to the pictures" }).click();
  await expect(page.getByRole("button", { name: shows })).toBeVisible();
}

/** Design's Pages (S-2840): the built-in ones, one of them opened to arrange. */
export async function arrangePage(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "Built-in pages", exact: true }).click();
  await page.getByRole("link", { name: `Edit ${name}`, exact: true }).click();
}

/**
 * A picture of the page for people to look at. Late in a long run the
 * browser now and then answers "Unable to capture screenshot" for a page
 * that is fine (seen on main itself, 2026-12-29), so that answer alone is
 * asked again, a few times; any other fault, or a page that never can be
 * drawn, still fails.
 */
export async function picture(
  page: Page,
  options: { readonly path: string; readonly fullPage?: boolean },
): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      await page.screenshot(options);
      return;
    } catch (error) {
      if (tries === 5 || !String(error).includes("Unable to capture screenshot")) throw error;
      await page.waitForTimeout(1_000);
    }
  }
}
