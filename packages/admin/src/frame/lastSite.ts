/**
 * The site the person last had open, for this page's life (S-931c): loans,
 * donations, intakes and the team belong to the organization, so their
 * screens name no site, but a wizard is kept on one. It opens on the site
 * the person was just working on, not simply their first.
 */
let last: string | undefined;

export function rememberSite(siteId: string): void {
  last = siteId;
}
export function lastSite(): string | undefined {
  return last;
}
