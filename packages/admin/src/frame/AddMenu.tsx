/**
 * The top bar's Add button (T-204a, D-980): everything a person may start or
 * bring in from here, in one menu on every page. Nothing for someone who may
 * add nothing.
 */
import { useNavigate } from "react-router";
import { Button as AriaButton, Menu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
import { t } from "../i18n";
import type { NavEntry } from "./SidebarNav";
import styles from "./Frame.module.css";

export function AddMenu(props: { readonly links: readonly NavEntry[] }) {
  const navigate = useNavigate();
  if (props.links.length === 0) return null;
  return (
    <MenuTrigger>
      <AriaButton className={styles.addButton} aria-label={t("frame.nav.add")}>
        <span className={styles.addMark} aria-hidden="true" />
        <span className={styles.addWord}>{t("frame.nav.add")}</span>
      </AriaButton>
      <Popover className={styles.popover} placement="bottom end">
        <Menu
          className={styles.menu}
          onAction={(key) => {
            void navigate(String(key));
          }}
        >
          {props.links.map((link) => (
            <MenuItem key={link.to} id={link.to} className={styles.menuItem}>
              {link.label}
            </MenuItem>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
