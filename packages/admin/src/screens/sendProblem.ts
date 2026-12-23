import { ApiError, problemText } from "../api";
import { t } from "../i18n";

/** What a refused send says (T-104c). */
export function sendProblem(error: unknown): string {
  if (error instanceof ApiError && error.status === 429) {
    const wait = Number(error.body.retryAfterSeconds ?? 30);
    return t("auth.setup.retry_wait", { seconds: Math.max(1, Math.ceil(wait)) });
  }
  if (error instanceof ApiError && error.code === "mail_failed") {
    return t("auth.setup.mail_failed");
  }
  return problemText(error);
}
