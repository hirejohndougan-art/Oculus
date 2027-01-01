// The loan screens in a real browser against a throwaway database (S-129):
// the loan book, the overdue, due and unexplained lists, a whole loan out
// and in with every form its page opens, their printed papers, one item's
// move wizard, and the same loan as a reader sees it (restricted, D-196),
// with Siteimprove Alfa's rules on each at desktop width, and the page's fit
// on a phone. Every person, place and record here is invented.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  accessible,
  ask,
  collectErrors,
  makeMember,
  openItems,
  seed,
  signInAndSetUp,
} from "./helpers";
import { measure } from "./measure";

const SHOTS = join("test-results", "loans");
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 360, height: 780 };

/** The day `days` from today, as the server writes one. */
function day(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

/** Alfa at both widths, and nothing sticking out or too small to tap on the phone. */
async function check(page: Page, screen: string): Promise<void> {
  await expect(page.getByText("Loading…")).toHaveCount(0);
  const file = screen.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  mkdirSync(SHOTS, { recursive: true });
  await accessible(page, screen);
  await page.screenshot({ path: join(SHOTS, `${file}.png`), fullPage: true });
  await page.setViewportSize(PHONE);
  // From the top: a form that took the focus leaves the page part way down,
  // with a button half under the bar that stays at the top.
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await accessible(page, `${screen}, on a phone`);
  expect(await measure(page), `${screen}, on a phone`).toEqual([]);
  await page.screenshot({ path: join(SHOTS, `${file}-phone.png`), fullPage: true });
  await page.setViewportSize(DESKTOP);
}

test("the loan screens pass the accessibility rules, whole and restricted", async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  await page.setViewportSize(DESKTOP);
  const errors = collectErrors(page);
  const { siteName, password } = seed();
  // Someone who looks after loans and may keep a borrowed item: no system manager.
  await makeMember({
    email: "loan-keeper@example.org",
    displayName: "Kit Invented",
    roles: ["cataloger", "donor_relations"],
  });
  await signInAndSetUp(page, "loan-keeper@example.org", password);
  await openItems(page, siteName);
  const siteId = /\/sites\/([^/?#]+)/.exec(page.url())?.[1] ?? "";
  const post = (path: string, body: unknown, version?: number) =>
    ask(
      page,
      siteId,
      "POST",
      path,
      body,
      version === undefined ? {} : { "if-match": `"v${String(version)}"` },
    );
  const record = async (record: Record<string, unknown>) =>
    ((await post("/api/records", { record: { fields: {}, ...record } })).record as { id: string })
      .id;
  const object = (title: string) => record({ kind: "object", title, templateKey: "object" });
  const agent = (title: string) =>
    record({ kind: "agent", agentType: "organization", title, templateKey: "agent" });
  const place = async (location: Record<string, unknown>) =>
    ((await post("/api/storage/locations", { location })).location as { id: string }).id;

  const museum = await agent("Invented Coastal Museum");
  const club = await agent("Invented Railroad Club");
  const lantern = await object("Invented loan lantern");
  const map = await object("Invented loan map");
  const clock = await object("Invented borrowed clock");
  const shelf = await place({ kind: "storage", name: "Invented loan room", level: 0 });
  const hall = await place({ kind: "external", name: "Invented museum hall", agentId: museum });
  for (const recordId of [lantern, map]) {
    await post("/api/storage/moves", {
      move: { recordId, locationId: shelf, movedOn: day(-90), reason: "placement" },
    });
  }
  const loan = async (fields: Record<string, unknown>) =>
    (
      (
        await post("/api/loans", {
          loan: { beginOn: day(-60), status: "agreed", statusOn: day(-61), ...fields },
        })
      ).loan as { id: string }
    ).id;
  // A loan out past its end, one item away and one never sent; a loan in due
  // soon; and a loan_out no loan explains.
  const out = await loan({
    direction: "out",
    number: "LO-E2E-1",
    agentId: museum,
    endOn: day(-5),
    purpose: "An invented exhibition",
    valuation: { amount: "2500.00", currency: "USD" },
    insurance: "Invented Mutual policy 77",
    terms: "Keep it dry",
    items: [{ recordId: lantern }, { recordId: map }],
  });
  await post(
    `/api/loans/${out}/moves`,
    { move: { recordId: lantern, locationId: hall, movedOn: day(-50) } },
    1,
  );
  const borrowed = await loan({
    direction: "in",
    number: "LI-E2E-1",
    agentId: club,
    endOn: day(20),
    items: [{ recordId: clock, lenderNumber: "RC-9" }],
  });
  await post(
    `/api/loans/${borrowed}/moves`,
    { move: { recordId: clock, locationId: shelf, movedOn: day(-50) } },
    1,
  );
  await post("/api/accessions", {
    accession: {
      number: { type: "accession_number", value: "2026.E2E" },
      sourceAgent: { recordId: club, label: "Invented Railroad Club" },
      receivedOn: day(-3),
      method: "gift",
      materials: "One invented clock",
      deedStatus: "missing",
      records: [{ recordId: clock, label: "Invented borrowed clock" }],
    },
  });
  await post("/api/storage/moves", {
    move: { recordId: map, locationId: hall, movedOn: day(-2), reason: "loan_out" },
  });

  // The lists.
  await page.goto("/loans");
  await expect(page.getByRole("link", { name: "LO-E2E-1" })).toBeVisible();
  await check(page, "Loan book");
  await page.goto("/loans/overdue");
  await expect(page.getByRole("link", { name: "LO-E2E-1" })).toBeVisible();
  await expect(page.getByRole("cell", { name: /Invented loan lantern/ })).toBeVisible();
  await check(page, "Overdue loans");
  await page.goto("/loans/due");
  await expect(page.getByRole("link", { name: "LI-E2E-1" })).toBeVisible();
  await check(page, "Loans due back soon");
  await page.goto("/loans/unexplained");
  await expect(page.getByText("Invented loan map")).toBeVisible();
  await check(page, "Unexplained moves");
  await page.goto("/loans/agreement-wording");
  await expect(page.getByRole("textbox").first()).toBeVisible();
  await check(page, "Loan agreement wording");

  // The whole loan out, then each form it opens, by keyboard.
  await page.goto(`/loans/${out}`);
  await expect(page.getByRole("heading", { level: 1, name: "Loan LO-E2E-1" })).toBeVisible();
  await expect(page.getByText("2500.00 USD")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Record Invented loan lantern going back" }),
  ).toBeVisible();
  await check(page, "A loan out");
  await page.getByRole("button", { name: "Show history" }).press("Enter");
  await expect(page.getByRole("list", { name: "Saved versions, oldest first" })).toBeVisible();
  await page.getByRole("button", { name: "Extend this loan" }).press("Enter");
  // The form takes the focus, so a keyboard goes on from its first field.
  await expect(page.getByRole("heading", { name: "Extend this loan" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("The loan now ends")).toBeFocused();
  await check(page, "Extending a loan out");
  // A refusal is announced, in words.
  await page.getByLabel("The loan now ends").fill(day(-10));
  await page.getByRole("button", { name: "Extend the loan" }).press("Enter");
  await expect(page.getByRole("alert")).toContainText("ends later than the loan does now");
  await check(page, "A refused extension");
  await page.getByLabel("The loan now ends").fill(day(60));
  await page.getByRole("button", { name: "Extend the loan" }).press("Enter");
  await expect(page.getByText(/^Saved: this loan now ends/)).toBeFocused();
  await expect(page.getByRole("button", { name: "Extend this loan" })).toBeVisible();
  await page.getByRole("button", { name: "Renew this loan" }).press("Enter");
  await expect(page.getByLabel("The new loan's number")).toBeVisible();
  await check(page, "Renewing a loan out");
  for (const [paper, name] of [
    ["agreement", "Loan agreement"],
    ["receipt", "Loan receipt"],
  ] as const) {
    await page.goto(`/loans/${out}/${paper}`);
    await expect(page.getByRole("cell", { name: "Invented loan lantern" })).toBeVisible();
    await check(page, name);
  }

  // One item's move opens the wizard at that item.
  await page.goto(`/loans/${out}`);
  await page.getByRole("link", { name: "Record Invented loan lantern going back" }).press("Enter");
  await expect(page.getByText("LO-E2E-1, Invented Coastal Museum")).toBeVisible();
  await check(page, "Recording a return, which loan");
  for (const step of ["which items", "condition", "where", "the day", "how it traveled"]) {
    await page.getByRole("button", { name: "Next" }).press("Enter");
    if (step === "where") {
      await page.getByRole("textbox", { name: /Find the place/ }).fill("Invented loan");
      await page.getByRole("button", { name: "Invented loan room" }).press("Enter");
    }
    await check(page, `Recording a return, ${step}`);
  }
  await page.getByRole("button", { name: "Next" }).press("Enter");
  await expect(page.getByRole("button", { name: "Record the items going back" })).toBeVisible();
  await check(page, "Recording a return, the review");
  for (const wizard of ["add-loan", "add-borrow", "loan-send", "loan-receive"]) {
    await page.goto(`/sites/${siteId}/wizards/${wizard}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Next" })).toBeVisible();
    await check(page, `The ${wizard} wizard`);
  }

  // The loan in: what is here can be kept by its accession, or renewed.
  await page.goto(`/loans/${borrowed}`);
  await page.getByRole("button", { name: "Keep Invented borrowed clock for good" }).press("Enter");
  await expect(page.getByRole("button", { name: /Which accession is it kept by/ })).toBeVisible();
  await check(page, "Keeping a borrowed item");
  await page.getByRole("button", { name: "Renew this loan" }).press("Enter");
  await page.getByLabel("The new loan's number").fill("LI-E2E-2");
  await page.getByLabel("The new loan ends").fill(day(400));
  await page.getByRole("button", { name: "Renew the loan" }).press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Loan LI-E2E-2" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Carried on from loan LI-E2E-1" })).toBeVisible();
  await check(page, "A renewed loan");
  expect(errors).toEqual([]);

  // A reader: the same loan, restricted, with nothing to do on it.
  const reader = await browser.newContext({ viewport: DESKTOP });
  const theirs = await reader.newPage();
  const theirErrors = collectErrors(theirs);
  await makeMember({
    email: "loan-reader@example.org",
    displayName: "Rae Invented",
    roles: ["read_only"],
  });
  await signInAndSetUp(theirs, "loan-reader@example.org", password);
  await openItems(theirs, siteName);
  await theirs.goto("/loans");
  await expect(theirs.getByText("Restricted view").first()).toBeVisible();
  await check(theirs, "Loan book, restricted");
  await theirs.goto(`/loans/${out}`);
  await expect(theirs.getByRole("heading", { level: 1, name: "Loan LO-E2E-1" })).toBeVisible();
  await expect(theirs.getByRole("cell", { name: "Invented loan lantern" })).toBeVisible();
  const shown = await theirs.content();
  for (const secret of ["2500.00", "Invented Mutual", "Keep it dry", "Invented Coastal Museum"]) {
    expect(shown).not.toContain(secret);
  }
  await expect(theirs.getByRole("button", { name: /Extend|Renew|Keep|Mark/ })).toHaveCount(0);
  await check(theirs, "A restricted loan");
  expect(theirErrors).toEqual([]);
  await reader.close();
});
