// A site with a password (T-019d3, S-099) in a real browser against the
// built admin and a throwaway database, by keyboard: a person whose only
// site has a password signs in and gets its password page instead of the
// site; a wrong password is said on the field, which has the focus again;
// the right one opens the site. Siteimprove Alfa's rules run on the page as
// it first shows and with the wrong password marked; no CSP refusal or
// script error may happen on the way. Every name and password is invented.
import { expect, test } from "@playwright/test";
import { accessible, collectErrors, makeLockedSite, seed, signInAndSetUp } from "./helpers";

const SITE_NAME = "Invented locked room";
const SITE_PASSWORD = "harbor kettle orchard 1909";

test("a person enters a site's password to open it, and a wrong one is said on the field", async ({
  page,
}) => {
  const { password } = seed();
  const email = "locked.room@example.org";
  await makeLockedSite({
    siteName: SITE_NAME,
    email,
    displayName: "Di Invented",
    sitePassword: SITE_PASSWORD,
  });
  const errors = collectErrors(page);
  await signInAndSetUp(page, email, password);

  // Their only site: its password page, with the focus in the field.
  await expect(
    page.getByRole("heading", { level: 1, name: `${SITE_NAME} has a password` }),
  ).toBeVisible();
  const field = page.getByLabel("Site password");
  await expect(field).toBeFocused();
  await expect(page.getByRole("link", { name: "Item records" })).toHaveCount(0);
  await accessible(page, "A site's password page");

  // A wrong password: said on the field, which is marked and focused again.
  await page.keyboard.type("copper meadow ferry 1887");
  await page.keyboard.press("Enter");
  await expect(page.getByText("That isn't this site's password.")).toBeVisible();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleDescription(/That isn't this site's password\./);
  await accessible(page, "A site's password page: a wrong password");

  // Typing over it (the text is selected) and Enter: the site opens.
  await page.keyboard.type(SITE_PASSWORD);
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: SITE_NAME })).toBeVisible();
  await expect(page.getByRole("link", { name: "Item records" })).toBeVisible();
  await accessible(page, "A site opened with its password");
  expect(errors).toEqual([]);
});
