/**
 * The frame of the sign-in screens: the falling artifact icons (T-124) fill
 * the whole screen behind a rounded card in the middle (John, 2026-12-04)
 * holding the Oculus wordmark, the screen's heading and one plain sentence
 * about it, then the form.
 */
import type { ReactNode } from "react";
import { t } from "../i18n";
import { FallingIcons } from "../icons/FallingIcons";
import styles from "./AuthLayout.module.css";

export function AuthLayout(props: {
  readonly title: string;
  readonly intro: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <a className={styles.skip} href="#main">
        {t("auth.skip")}
      </a>
      <div className={styles.picture} aria-hidden="true">
        <FallingIcons />
      </div>
      <main id="main" className={styles.panel} tabIndex={-1}>
        <div className={styles.column}>
          <div className={styles.brand}>
            <span className={styles.wordmark}>
              <span className={styles.icon} aria-hidden="true" />
              Oculus
            </span>
            <span className={styles.tagline}>{t("auth.tagline")}</span>
          </div>
          <h1 className={styles.title}>{props.title}</h1>
          <p className={styles.intro}>{props.intro}</p>
          {props.children}
        </div>
      </main>
    </div>
  );
}

export const authStyles = styles;
