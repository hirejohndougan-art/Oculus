/**
 * "Sign out without saving?" (S-2013): signing out, or going to another
 * organization's site, ends this session. With changes on the screen that
 * aren't saved the frame asks here first, while they can still be saved: the
 * editor's own question would come only once the session had ended.
 */
import { ConfirmPanel } from "../records/controls";
import { t } from "../i18n";

export default function AskLeaving(props: {
  readonly signingOut: boolean;
  readonly onLeave: () => void;
  readonly onStay: () => void;
}) {
  return (
    <ConfirmPanel
      isOpen
      title={
        props.signingOut
          ? t("admin.frame.frame.sign_out_without_saving")
          : t("admin.frame.frame.leave_without_saving")
      }
      confirmLabel={
        props.signingOut
          ? t("admin.frame.frame.sign_out_and_lose_my_changes")
          : t("admin.frame.frame.leave_and_lose_my_changes")
      }
      cancelLabel={t("admin.frame.frame.stay_here")}
      danger
      onCancel={props.onStay}
      onConfirm={props.onLeave}
    >
      <p>{t("admin.frame.frame.changes_here_aren_t_saved")}</p>
    </ConfirmPanel>
  );
}
