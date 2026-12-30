/** Why an invitation wasn't sent, in plain words (the invite screen and the team wizard). */
import { ApiError, problemText } from "../api";
import { t } from "../i18n";

export function inviteProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return problemText(error);
  switch (error.code) {
    case "already_member":
      return t("admin.people.invite_problem.that_person_is_already_in_this");
    case "already_invited":
      return t("people.invite.already_invited");
    case "invalid": {
      // The role it carries (S-473), in the server's words.
      const issues = Array.isArray(error.body.issues)
        ? (error.body.issues as { path?: unknown; message?: unknown }[])
        : [];
      const role = issues.find((i) => Array.isArray(i.path) && i.path[0] === "grant");
      if (typeof role?.message === "string") return role.message;
      return t("admin.people.invite_problem.that_isn_t_an_email_address");
    }
    case "not_permitted":
      return t("admin.people.invite_problem.only_system_managers_can_invite_people");
    case "delivery_failed":
    case "delivery_failed_may_be_pending":
      return t("admin.people.invite_problem.the_email_couldn_t_be_sent");
    case "delivery_unavailable":
      return t("admin.people.invite_problem.oculus_can_t_send_email_yet");
    case "superseded":
      return t("admin.people.invite_problem.a_newer_invitation_to_that_address");
    default:
      return problemText(error);
  }
}
