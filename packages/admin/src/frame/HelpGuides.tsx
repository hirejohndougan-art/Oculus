/**
 * What the Help button lists (S-3080): the guides, which are pages on Oculus's
 * project site, each opened in a new tab. Loaded when Help is first opened.
 */
import { useNavigate } from "react-router";
import { Menu, MenuItem, Separator } from "react-aria-components";
import { t } from "../i18n";
import styles from "./Frame.module.css";

const GUIDE = "https://github.com/hirejohndougan-art/Oculus/blob/main/docs/guide";

export default function HelpGuides(props: { readonly systemAdmin: boolean }) {
  const navigate = useNavigate();
  const guides = [
    ["staff/signing-in-and-cataloging.md", t("help.cataloging")],
    ["staff/publishing-review-and-history.md", t("help.publishing")],
    ["staff/collections.md", t("frame.nav.area.collections")],
    ["staff/accessions-donors-and-deeds.md", t("frame.nav.area.donors")],
    ["staff/the-public-site-design.md", t("frame.nav.area.public")],
    ["staff/the-page-builder.md", t("help.builder")],
    ["staff/working-with-claude.md", t("help.claude")],
  ] as const;
  const item = (path: string, label: string) => (
    <MenuItem
      key={path}
      id={path}
      className={`${styles.menuItem} ${styles.helpItem}`}
      href={`${GUIDE}/${path}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      {label}
    </MenuItem>
  );
  return (
    <Menu className={styles.menu} aria-label={t("frame.help")}>
      <MenuItem
        id="report"
        className={`${styles.menuItem} ${styles.helpItem}`}
        onAction={() => {
          // Where they were, for them to keep or change on the form.
          const place = document.querySelector("main h1")?.textContent.trim().slice(0, 200) ?? "";
          void navigate("/tickets/new", { state: { place } });
        }}
      >
        {t("tickets.report")}
      </MenuItem>
      <MenuItem
        id="tickets"
        className={`${styles.menuItem} ${styles.helpItem}`}
        onAction={() => {
          void navigate("/tickets");
        }}
      >
        {t("tickets.title")}
      </MenuItem>
      <Separator className={styles.separator} />
      <MenuItem id="note" className={styles.menuInfo} isDisabled>
        {t("help.new_tab")}
      </MenuItem>
      <Separator className={styles.separator} />
      {guides.map(([path, label]) => item(path, label))}
      {item("staff/README.md", t("help.all"))}
      {props.systemAdmin ? item("admin/README.md", t("help.managers")) : null}
    </Menu>
  );
}
