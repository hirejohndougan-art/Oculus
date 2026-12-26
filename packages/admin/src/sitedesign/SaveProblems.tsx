/** A design save the server refused, in words, with a way on when someone else saved first. */
import { useState } from "react";
import { ApiError } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { Problems } from "../settings/Settings";

/** Whether a save was refused because someone else saved first (or chose the first theme). */
export function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.status === 412;
}

/**
 * A save's refusal. A version conflict says so and offers the other
 * person's version (the house pattern, System settings); everything else
 * is `Problems`'s wording.
 */
export function SaveProblems(props: {
  readonly error: unknown;
  /** Reads the other person's version; rejects when it can't be read. */
  readonly onReload: () => Promise<void>;
}) {
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  if (!isConflict(props.error)) return <Problems error={props.error} />;
  return (
    <div role="alert">
      <Note tone="amber">{t("admin.sitedesign.site_design.someone_else_changed_this_while")}</Note>
      {state === "failed" ? (
        <Note tone="amber">{t("admin.sitedesign.site_design.their_version_couldn_t_be")}</Note>
      ) : null}
      <Button
        variant="secondary"
        isDisabled={state === "loading"}
        onPress={() => {
          setState("loading");
          props.onReload().catch(() => {
            // Still here (the refusal stands): say so, with the button to try again.
            setState("failed");
          });
        }}
      >
        {t("admin.sitedesign.site_design.load_their_version")}
      </Button>
    </div>
  );
}
