// System settings (T-048a) in a real browser against the built admin and a
// throwaway database, by keyboard: the system manager signs in, opens System
// settings from the sidebar, adds a site, sets and removes its password
// (T-019d3), opens the templates and one
// template's fields and its Dublin Core mapping (T-050e), the ID number
// types and a new one (T-047a), the organization's roles and a new one
// (T-041g1), the record types and a new one's form (T-047b2), the sign-in
// rules, Publishing (S-085a) and the time zone (T-034g).
// Siteimprove Alfa's rules run on
// each screen; no CSP refusal or script error may happen on the way.
import { expect, test, type Page } from "@playwright/test";
import { accessible, collectErrors, openSidebarGroup, seed, signInRoot } from "./helpers";

// System settings' pages are tabs in five category tabs (S-562, D-540): a
// category's tab opens its first page, and each page is a tab of its row.
async function press(page: Page, name: string, role: "button" | "link" | "tab" = "button") {
  const control = page.getByRole(role, { name, exact: true });
  if (role === "button") await expect(control).toBeEnabled();
  await control.focus();
  await page.keyboard.press("Enter");
}

test("a system manager adds a site and reads the templates and the sign-in rules", async ({
  page,
}) => {
  const { siteName } = seed();
  const errors = collectErrors(page);
  await signInRoot(page);
  await expect(page.getByRole("heading", { level: 1, name: siteName })).toBeVisible();

  // The site's Design page (T-084a2b2): the system manager sees the link; its
  // tabs are read by the accessibility rules once the page has loaded.
  await openSidebarGroup(page, "review");
  await press(page, "Design", "link");
  await expect(page.getByRole("heading", { level: 1, name: `Design: ${siteName}` })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Design" });
  await expect(tabs).toBeVisible();
  await expect(page.getByText("Loading…")).toHaveCount(0);
  await accessible(page, "Design: Themes");
  await press(page, "Theme settings", "link");
  await expect(page.getByRole("link", { name: "Theme settings", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await accessible(page, "Design: Theme settings");

  // Sites.
  // The Settings cog by the account's name goes straight to System settings
  // for a system manager (S-349: a link, no longer a menu).
  await press(page, "Settings", "link");
  await expect(page.getByRole("heading", { level: 1, name: "System settings" })).toBeVisible();
  await expect(page.getByRole("cell", { name: siteName, exact: true })).toBeVisible();
  await accessible(page, "System settings: Sites");
  await page.getByLabel("Site name").focus();
  await page.keyboard.type("Invented reading room");
  await press(page, "Add site");
  await expect(page.getByText("Added the site “Invented reading room”")).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "Invented reading room", exact: true }),
  ).toBeVisible();
  await accessible(page, "System settings: a site added");

  // A site's password (T-019d3): set, then removed again, by keyboard.
  await press(page, "Set password of Invented reading room");
  await expect(page.getByLabel("New password for Invented reading room")).toBeFocused();
  await accessible(page, "System settings: a site's password form");
  await page.keyboard.type("harbor kettle orchard 1909");
  await page.getByLabel("The same password again").focus();
  await page.keyboard.type("harbor kettle orchard 1909");
  await press(page, "Save password");
  await expect(page.getByText(/Password saved/)).toBeVisible();
  await accessible(page, "System settings: a site's password saved");
  await press(page, "Remove the password of Invented reading room");
  await accessible(page, "System settings: removing a site's password");
  await press(page, "Remove password");
  await expect(page.getByText(/Password removed/)).toBeVisible();

  // Templates, and one template's fields.
  await press(page, "Templates", "tab");
  await expect(page.getByRole("heading", { name: /^Templates of / })).toBeVisible();
  await accessible(page, "System settings: Templates");
  await page.getByRole("table").getByRole("link").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("list", { name: "Fields" })).toBeVisible();
  await accessible(page, "System settings: a template");

  // The template's Dublin Core mapping.
  await press(page, "Dublin Core mapping", "link");
  await expect(page.getByRole("heading", { name: /^Dublin Core for / })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save mapping" })).toBeVisible();
  await accessible(page, "System settings: a template's Dublin Core mapping");

  // ID number types (T-047a): the list, then a new staff-only type.
  await press(page, "ID numbers", "tab");
  await expect(page.getByRole("heading", { name: /^ID number types of / })).toBeVisible();
  await accessible(page, "System settings: ID numbers");
  await press(page, "+ New ID number type", "link");
  await page.getByLabel("Key").focus();
  await page.keyboard.type("invented_box");
  await page.getByLabel("Name").focus();
  await page.keyboard.type("Invented box label");
  await accessible(page, "System settings: a new ID number type");
  await press(page, "Create ID number type");
  await expect(page.getByRole("heading", { name: "Invented box label" })).toBeVisible();
  await expect(page.getByText("Key invented_box")).toBeVisible();

  // The organization's own roles (T-041g1): the list, a new one by
  // keyboard, then the role and its delete section.
  await press(page, "People and access", "tab");
  await press(page, "Custom roles", "tab");
  await expect(page.getByRole("heading", { name: /^Custom roles of / })).toBeVisible();
  await accessible(page, "System settings: Custom roles");
  await press(page, "+ New custom role", "link");
  await page.getByLabel("Key").focus();
  await page.keyboard.type("invented_helper");
  await page.getByLabel("Name").focus();
  await page.keyboard.type("Invented helper");
  await page.getByRole("checkbox", { name: "See records" }).focus();
  await page.keyboard.press("Space");
  await accessible(page, "System settings: a new role");
  await press(page, "Make the role");
  await expect(page.getByRole("heading", { name: "Invented helper" })).toBeVisible();
  await expect(page.getByText("Nobody holds this role.")).toBeVisible();
  await accessible(page, "System settings: a role");

  // Record types (T-047b2): the list, then a new type's form, left without
  // saving (a new type would show in the other tests' record screens).
  await press(page, "Sites and records", "tab");
  await press(page, "Record types", "tab");
  await expect(page.getByRole("heading", { name: /^Record types of / })).toBeVisible();
  await accessible(page, "System settings: Record types");
  await press(page, "+ New record type", "link");
  await page.getByLabel("Key").focus();
  await page.keyboard.type("invented-lantern");
  await page.getByLabel("Name").focus();
  await page.keyboard.type("Invented lantern slide");
  // The template for the kind, chosen by keyboard.
  await page.getByRole("button", { name: /Starts from template/ }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Create record type" })).toBeEnabled();
  await accessible(page, "System settings: a new record type");
  await press(page, "Back to the record types", "link");
  await expect(page.getByRole("heading", { name: "Leave without saving?" })).toBeVisible();
  await accessible(page, "System settings: leaving a new record type");
  await press(page, "Leave and discard my changes");
  await expect(page.getByRole("heading", { name: /^Record types of / })).toBeVisible();

  // The sign-in rules.
  await press(page, "People and access", "tab");
  await press(page, "Sign-in rules", "tab");
  await expect(page.getByLabel("Sign out after this many minutes unused")).toHaveValue("30");
  await accessible(page, "System settings: Sign-in rules");

  // Publishing: the review step, off at first; the question before it is
  // turned on (S-085a). Cancelled: other tests publish straight from a draft.
  await press(page, "Public sites", "tab");
  await press(page, "Publishing", "tab");
  await expect(page.getByText("The review step is off.", { exact: false })).toBeVisible();
  await accessible(page, "System settings: Publishing");
  await press(page, "Turn the review step on");
  await expect(page.getByRole("button", { name: "Turn it on" })).toBeVisible();
  await accessible(page, "System settings: Publishing, turning the review step on");
  await press(page, "Cancel");
  await expect(page.getByRole("button", { name: "Turn the review step on" })).toBeEnabled();

  // Time zone (T-034g): the organization's zone and its day; a name that
  // can't be one refused in the page; the question before a change.
  // Cancelled: the other tests' records keep the day they were made with.
  await press(page, "System", "tab");
  await press(page, "Time zone", "tab");
  await expect(page.getByText(/^The time zone is UTC\. Today is .+ there\.$/)).toBeVisible();
  await accessible(page, "System settings: Time zone");
  await page.getByLabel("New time zone").focus();
  await page.keyboard.type("Chicago");
  await press(page, "Change the time zone");
  await expect(page.getByText(/Type a time zone as an area and a place/)).toBeVisible();
  await accessible(page, "System settings: Time zone, a name refused");
  await page.getByLabel("New time zone").fill("America/Chicago");
  await press(page, "Change the time zone");
  await expect(
    page.getByRole("heading", { name: "Change the time zone to America/Chicago?" }),
  ).toBeVisible();
  await accessible(page, "System settings: Time zone, the question before a change");
  await press(page, "Cancel");
  await expect(page.getByRole("button", { name: "Change the time zone" })).toBeEnabled();

  expect(errors).toEqual([]);
});
