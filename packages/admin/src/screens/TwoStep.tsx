/**
 * The person's own two-step sign-in in the frame (`/two-step`, T-104d,
 * D-220): moving from emailed codes to an authenticator app when the rule
 * offers it, and setting one up from the account for someone with none
 * (S-318, D-380).
 */
import { useOutletContext } from "react-router";
import type { FrameContext } from "../frame/Frame";
import { TwoStepScreen } from "./MoveToAuthenticator";

export function TwoStep() {
  const { me } = useOutletContext<FrameContext>();
  return (
    <TwoStepScreen
      move={me.twoStepMove}
      setUp={me.twoStepSetUp ?? []}
      linkRequired={me.twoStepSetUpLinkRequired === true}
    />
  );
}
