/**
 * The rights statements and licenses explained (T-112): what each one
 * means, in plain words, with a link to the issuer's full definition. Shown
 * under the rights pick list in the record editor ("What do these mean?")
 * and beside each choice in the site's rights settings.
 *
 * And `useRightsChoices`: which choices a site hides (`GET
 * /api/sites/:id/rights-choices`), so the record editor offers only the
 * others. While it loads, or if it can't be read, every choice is offered.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { type RightsChoice, rightsChoice } from "./rightsChoices";
import styles from "./RightsGuide.module.css";
import { t } from "../i18n";
import { tx } from "../tx";

export interface RightsChoicesState {
  readonly hidden: readonly string[];
  readonly version: number;
  readonly canChange: boolean;
}

export function rightsChoicesKey(siteId: string) {
  return ["site", siteId, "rights-choices"] as const;
}

/** The site's rights choices (which it hides), read once and shared. */
export function useRightsChoices(siteId: string | undefined) {
  return useQuery({
    queryKey: rightsChoicesKey(siteId ?? ""),
    queryFn: () =>
      api<RightsChoicesState>(`/api/sites/${encodeURIComponent(siteId ?? "")}/rights-choices`),
    enabled: siteId !== undefined && siteId !== "",
    staleTime: 60_000,
  });
}

/** A link to the issuer's page, opened in a new tab. */
export function OfficialLink(props: { readonly choice: RightsChoice }) {
  return (
    <a href={props.choice.page} target="_blank" rel="noreferrer noopener">
      {tx("admin.records.rights_guide.full_definition_span_opens_in_a", {
        span: (
          <span className="visually-hidden">
            {" "}
            {t("admin.records.rights_guide.of_choice", { choice: props.choice.label })}
          </span>
        ),
      })}
    </a>
  );
}

/** What the chosen value means, under the pick list. */
export function ChosenRights(props: { readonly uri: string }) {
  const choice = rightsChoice(props.uri);
  if (choice === undefined) return null;
  return (
    <p className={styles.chosen} aria-live="polite">
      {choice.meaning} <OfficialLink choice={choice} />
    </p>
  );
}

/** "What do these mean?": every offered choice, grouped, with its meaning. */
export function RightsGuide(props: { readonly choices: readonly RightsChoice[] }) {
  const groups = [
    "RightsStatements.org",
    t("admin.records.rights_guide.creative_commons"),
  ] as const;
  return (
    <details className={styles.guide}>
      <summary>{t("admin.records.rights_guide.what_do_these_mean")}</summary>
      {groups.map((group) => {
        const inGroup = props.choices.filter((c) => c.group === group);
        if (inGroup.length === 0) return null;
        return (
          <section key={group} aria-label={group}>
            <p className={styles.group}>{group}</p>
            <ul className={styles.list}>
              {inGroup.map((c) => (
                <li key={c.uri}>
                  <span className={styles.name}>{c.label}.</span> {c.meaning}{" "}
                  <OfficialLink choice={c} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </details>
  );
}
