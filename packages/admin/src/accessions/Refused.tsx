/**
 * A Donor relations screen's title with why it can't be shown (T-067d2,
 * T-067f3): a refusal in plain words, as the Intake screens said it.
 */
import { ApiError, problemText } from "../api";
import { Note } from "../components/ui";
import frame from "../frame/Frame.module.css";

export function Refused(props: { readonly title: string; readonly error: unknown }) {
  return (
    <>
      <h1 className={frame.pageTitle}>{props.title}</h1>
      <Note tone="amber" alert>
        {props.error instanceof ApiError && props.error.status === 403
          ? "Donor links and signed forms are for people with the Donor relations role, and for managers."
          : problemText(props.error)}
      </Note>
    </>
  );
}
