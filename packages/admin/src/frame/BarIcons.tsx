/**
 * The top bar's settings cog and Help, beside the account's button (S-3080,
 * John, 2026-12-28). The cog goes straight to settings, and is there only for
 * people with settings to open. Help, for everyone, lists the guides
 * (HelpGuides.tsx).
 */
import { Suspense } from "react";
import { Link } from "react-router";
import { Button, MenuTrigger, Popover } from "react-aria-components";
import { t } from "../i18n";
import styles from "./Frame.module.css";
import { lazyPart } from "../lazyScreen";

const Guides = lazyPart(() => import("./HelpGuides"));

export function SettingsCog(props: { readonly to: string; readonly current: boolean }) {
  return (
    <Link
      className={`${styles.barIcon} ${styles.cog}`}
      to={props.to}
      aria-label={t("frame.settings")}
      title={t("frame.settings")}
      {...(props.current ? { "aria-current": "true" as const } : {})}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <g fill="currentColor">
          {[0, 45, 90, 135].map((turn) => (
            <rect
              key={turn}
              x="10"
              y="1.5"
              width="4"
              height="21"
              rx="1"
              transform={`rotate(${String(turn)} 12 12)`}
            />
          ))}
          <circle cx="12" cy="12" r="7.5" />
        </g>
        <circle cx="12" cy="12" r="3.2" fill="var(--surface)" />
      </svg>
    </Link>
  );
}

export function HelpMenu(props: { readonly systemAdmin: boolean }) {
  return (
    <MenuTrigger>
      <Button className={styles.barIcon} aria-label={t("frame.help")}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path
            d="M9.2 9.4a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1-1.5 2.1"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="12" cy="17.2" r="1.3" fill="currentColor" />
        </svg>
      </Button>
      <Popover className={styles.popover} placement="bottom end">
        <Suspense fallback={<p role="status">{t("frame.loading")}</p>}>
          <Guides systemAdmin={props.systemAdmin} />
        </Suspense>
      </Popover>
    </MenuTrigger>
  );
}
