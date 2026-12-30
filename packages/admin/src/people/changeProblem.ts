/** Why a change to a person was refused, in plain words (their page and the team wizard). */
import { ApiError, problemText } from "../api";
import { t } from "../i18n";

export function changeProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return problemText(error);
  switch (error.code) {
    case "not_permitted":
      return t("admin.people.person.you_can_t_make_that_change");
    case "not_found":
      return t("admin.people.person.that_person_or_role_isn_t");
    case "last_system_manager":
      return t("admin.people.person.this_is_the_last_active_system");
    case "already_asked":
      return t("admin.people.person.that_has_been_asked_for_already");
    case "removal_closed":
      return t("admin.people.person.that_request_was_confirmed_cancelled_or");
    case "second_manager_required":
      return t("admin.people.person.another_system_manager_must_confirm_disabling");
    case "ask_another_system_manager":
      return t("people.grant.needs_second");
    case "no_second_system_manager":
      return t("people.grant.only_one");
    case "cannot_remove":
      return t("admin.people.person.the_first_account_is_always_a");
    case "already_granted":
      return t("admin.people.person.they_already_have_that_role_there");
    case "invalid_code":
      return t("admin.people.person.that_code_isn_t_right_use");
    case "delivery_failed":
    case "delivery_failed_may_be_pending":
      return t("admin.people.person.the_email_couldn_t_be_sent");
    case "delivery_unavailable":
      return t("admin.people.person.oculus_can_t_send_email_yet");
    case "account_disabled":
      return t("admin.people.person.the_account_is_disabled_enable_it");
    case "invalid": {
      const issues = error.body.issues;
      const first = Array.isArray(issues)
        ? (issues[0] as { message?: unknown } | undefined)
        : undefined;
      return typeof first?.message === "string"
        ? first.message
        : t("admin.people.person.check_the_form_and_try_again");
    }
    default:
      return problemText(error);
  }
}
