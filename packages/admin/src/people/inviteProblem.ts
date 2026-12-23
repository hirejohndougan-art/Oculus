/** Why an invitation wasn't sent, in plain words (the invite screen and the team wizard). */
import { ApiError, problemText } from "../api";

export function inviteProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return problemText(error);
  switch (error.code) {
    case "already_member":
      return "That person is already in this organization.";
    case "invalid": {
      // The role it carries (S-473), in the server's words.
      const issues = Array.isArray(error.body.issues)
        ? (error.body.issues as { path?: unknown; message?: unknown }[])
        : [];
      const role = issues.find((i) => Array.isArray(i.path) && i.path[0] === "grant");
      if (typeof role?.message === "string") return role.message;
      return "That isn't an email address Oculus accepts.";
    }
    case "not_permitted":
      return "Only system managers can invite people.";
    case "delivery_failed":
    case "delivery_failed_may_be_pending":
      return "The email couldn't be sent, so the invitation was withdrawn. Try again.";
    case "delivery_unavailable":
      return "Oculus can't send email yet, so nobody can be invited.";
    case "superseded":
      return "A newer invitation to that address was sent meanwhile; that one works.";
    default:
      return problemText(error);
  }
}
