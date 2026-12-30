/**
 * "Leave without saving?" for Design's forms that are saved with a button
 * (S-1947): Pages, News, Events, Theme settings and Google. In the same way
 * as the record editor: asked in the app when another screen is opened, by
 * the browser on closing or reloading, and the idle warning and signing out
 * know of it. One per screen: the router holds back for one at a time.
 */
import { useContext, useEffect } from "react";
import { createPortal } from "react-dom";
import { useBlocker } from "react-router";
import { KeptPromptPlace } from "../frame/kept";
import { isSessionEnding, useUnsavedChanges } from "../idle/unsaved";
import { t } from "../i18n";
import { ConfirmPanel } from "../records/controls";

export function AskBeforeLeaving(props: { readonly unsaved: boolean }) {
  const { unsaved } = props;
  // In sight even while the screen waits hidden behind a site's password page (S-099).
  const place = useContext(KeptPromptPlace);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      unsaved && !isSessionEnding() && currentLocation.pathname !== nextLocation.pathname,
  );
  useUnsavedChanges(unsaved);
  useEffect(() => {
    if (!unsaved) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [unsaved]);
  const ask = (
    <ConfirmPanel
      isOpen={blocker.state === "blocked"}
      title={t("admin.frame.frame.leave_without_saving")}
      confirmLabel={t("admin.frame.frame.leave_and_lose_my_changes")}
      cancelLabel={t("admin.frame.frame.stay_here")}
      danger
      onCancel={() => {
        blocker.reset?.();
      }}
      onConfirm={() => {
        blocker.proceed?.();
      }}
    >
      <p>{t("admin.frame.frame.changes_here_aren_t_saved")}</p>
    </ConfirmPanel>
  );
  return place === null ? ask : createPortal(ask, place);
}
