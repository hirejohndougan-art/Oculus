/** What the server says about its own settings, as checks ("Check my setup" and Health). */
import { t } from "../i18n";

export interface SetupFacts {
  readonly secretKeySet: boolean;
  readonly previousSecretKeySet: boolean;
  readonly publicReaderSet: boolean;
  readonly mailAvailable: boolean;
  readonly systemManagers: number;
  readonly organizationName: string;
  /** The organization's postal address and contact email, null when not given (T-189b). */
  readonly contactAddress?: string | null;
  readonly contactEmail?: string | null;
  /** When a system manager finished the setup, or null (T-189b). */
  readonly setupFinishedAt?: string | null;
}

export type CheckState = "passed" | "warning" | "failed";

export interface SetupCheck {
  readonly key: string;
  readonly label: string;
  readonly state: CheckState;
  readonly detail: string;
  readonly fix?: string;
}

/** The server's own facts as checks (the host check's come with their own words). */
export function factChecks(facts: SetupFacts): readonly SetupCheck[] {
  const out: SetupCheck[] = [
    {
      key: "secret-key",
      label: t("setup.secret_key"),
      state: facts.secretKeySet ? "passed" : "failed",
      detail: t(facts.secretKeySet ? "setup.secret_key_ok" : "setup.secret_key_missing"),
    },
    {
      key: "public-reader",
      label: t("setup.public_reader"),
      state: facts.publicReaderSet ? "passed" : "failed",
      detail: t(facts.publicReaderSet ? "setup.public_reader_ok" : "setup.public_reader_missing"),
    },
    {
      key: "email",
      label: t("setup.email"),
      state: facts.mailAvailable ? "passed" : "warning",
      detail: t(facts.mailAvailable ? "setup.email_ok" : "setup.email_missing"),
    },
  ];
  if (facts.previousSecretKeySet) {
    out.push({
      key: "old-key",
      label: t("setup.old_key"),
      state: "warning",
      detail: t("setup.old_key_set"),
    });
  }
  return out;
}
