/**
 * The refusal and loading notes the Donor links and Signed forms screens
 * share (S-076: ported from the intake screens' shared.tsx onto this set).
 */
import type { ReactNode } from "react";
import { ApiError, problemText } from "../api";
import { Note } from "../components/ui";
import frame from "../frame/Frame.module.css";
import { DONOR_ONLY } from "./AccessionList";
import { t } from "../i18n";

/** A screen's title with the reason it can't be shown. */
export function Refused(props: { readonly title: string; readonly error: unknown }) {
  return (
    <>
      <h1 className={frame.pageTitle}>{props.title}</h1>
      <Note tone="amber" alert>
        {props.error instanceof ApiError && props.error.status === 403
          ? DONOR_ONLY()
          : problemText(props.error)}
      </Note>
    </>
  );
}

export function Loading(): ReactNode {
  return <p role="status">{t("admin.accessions.refusal.loading")}</p>;
}
