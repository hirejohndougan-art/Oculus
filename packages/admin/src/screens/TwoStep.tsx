/**
 * The person's own two-step sign-in in the frame (`/two-step`, T-104d,
 * D-220): moving from emailed codes to an authenticator app when the rule
 * offers it, and setting one up from the account for someone with none
 * (S-318, D-380). When wrong codes were typed for the account, it says so
 * first, and when (S-2200): the notification's "Look at it" leads here.
 */
import { useOutletContext } from "react-router";
import { Note } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { t } from "../i18n";
import { timeText } from "../notifications/words";
import { TwoStepScreen } from "./MoveToAuthenticator";

export function TwoStep() {
  const { me } = useOutletContext<FrameContext>();
  const wrong = me.secondStepAlerts;
  return (
    <>
      {wrong === undefined || wrong.recent === 0 || wrong.lastAt === null ? null : (
        <Note tone="amber">
          {t("two_step.wrong_codes", { recent: wrong.recent, when: timeText(wrong.lastAt) })}
        </Note>
      )}
      <TwoStepScreen
        move={me.twoStepMove}
        setUp={me.twoStepSetUp ?? []}
        linkRequired={me.twoStepSetUpLinkRequired === true}
      />
    </>
  );
}
