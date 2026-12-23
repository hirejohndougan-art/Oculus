/**
 * Settings › Templates › one template › Starter link fields (S-376, D-371):
 * the admin's button for `planStarterLinks` and `addStarterLinks`. A
 * template made before the starter item template gained its record-link
 * fields (Creator, Place and Related items, each a link to another record)
 * can take them here.
 *
 * The screen only shows the server's plan (`GET
 * /api/templates/:key/starter-links`, which writes nothing) and sends back
 * the plan's template version (`POST`). The add only adds: no field, value
 * or Dublin Core entry is removed or changed and no record is saved. The
 * server refuses a template changed since the plan (`version_conflict`),
 * which is explained here with a way to plan again. The add wants a recent
 * sign-in (S-060a), asked for in the page. Who: system managers; the server
 * checks `catalog.definitions` itself.
 *
 * Text from the server is shown as text by React, never as HTML.
 */
import { useState } from "react";
import { useOutletContext, useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { ConfirmPanel } from "../records/controls";
import records from "../records/Records.module.css";
import { useReauthenticated } from "../people/Reauth";
import { Problems, type SettingsContext } from "./Settings";
import { TEMPLATE_KEY, issuesOf } from "./templateForm";
import { t } from "../i18n";
import { tx } from "../tx";

/** The three starter fields' labels, as core's `STARTER_LINK_FIELDS` has them. */
export const STARTER_LINK_LABELS: Readonly<Record<string, string>> = {
  get creator_agent() {
    return t("admin.settings.starter_links.creator_linked_record");
  },
  get place_link() {
    return t("admin.settings.starter_links.place_linked_record");
  },
  get related_items() {
    return t("admin.settings.starter_links.related_items");
  },
};

export interface StarterLinksPlan {
  readonly templateKey: string;
  readonly templateVersion: number;
  readonly fieldsToAdd: readonly string[];
  readonly fieldsInTheWay: readonly string[];
  readonly fieldsHeld: readonly string[];
  readonly mappingToAdd: readonly { readonly field: string; readonly term: string }[];
  readonly unmappedFields: readonly string[];
  readonly mappingStored: boolean;
}

export interface StarterLinksAdded {
  readonly templateKey: string;
  readonly templateVersion: number;
  readonly fieldsAdded: readonly string[];
  readonly mappingAdded: readonly { readonly field: string; readonly term: string }[];
}

const fieldName = (key: string): string => STARTER_LINK_LABELS[key] ?? key;

const planKey = (organizationId: string, key: string) =>
  ["starter-links", organizationId, key] as const;

/** The add's body: the template version the plan showed, nothing else. */
export const addBody = (plan: StarterLinksPlan): { expectedTemplateVersion: number } => ({
  expectedTemplateVersion: plan.templateVersion,
});

/** Whether the plan has anything to add. */
export const addsAnything = (plan: StarterLinksPlan): boolean =>
  plan.fieldsToAdd.length > 0 || plan.mappingToAdd.length > 0;

/** Settings › Templates › one template › Starter link fields. */
export function StarterLinksScreen() {
  const { me } = useOutletContext<SettingsContext>();
  const { key = "" } = useParams();
  const known = TEMPLATE_KEY.test(key);
  const [added, setAdded] = useState<StarterLinksAdded>();
  const [problem, setProblem] = useState<unknown>();
  const plan = useQuery({
    queryKey: planKey(me.organizationId, key),
    queryFn: () => api<StarterLinksPlan>(`/api/templates/${key}/starter-links`),
    enabled: known,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  const back = (
    <TextLink href={`/settings/templates/${key}`}>
      {t("admin.settings.starter_links.back_to_the_template")}
    </TextLink>
  );
  const refusedWith =
    plan.error instanceof ApiError ? issuesOf(plan.error.body).map((i) => i.code) : [];
  if (
    !known ||
    (plan.error instanceof ApiError && plan.error.status === 404) ||
    refusedWith.includes("unknown_template")
  ) {
    return (
      <Note tone="amber">
        {tx("admin.settings.starter_links.there_is_no_template_with_that", {
          organizationName: me.organizationName,
          link: (
            <TextLink href="/settings/templates">
              {t("admin.settings.starter_links.back_to_the_templates")}
            </TextLink>
          ),
        })}
      </Note>
    );
  }
  if (plan.error instanceof ApiError && plan.error.code === "not_permitted") {
    return (
      <Note tone="amber">
        {tx("admin.settings.starter_links.only_system_managers_can_add_the", { back })}
      </Note>
    );
  }
  if (refusedWith.includes("not_item_template")) {
    return (
      <Note tone="blue">
        {tx("admin.settings.starter_links.the_starter_link_fields_are_for", { back })}
      </Note>
    );
  }
  if (plan.data === undefined) {
    return plan.error === null ? (
      <p role="status">{t("admin.settings.starter_links.loading")}</p>
    ) : (
      <Problems error={plan.error} />
    );
  }
  return (
    <AddForm
      key={`${key}-${String(plan.data.templateVersion)}-${String(plan.dataUpdatedAt)}`}
      organizationId={me.organizationId}
      plan={plan.data}
      added={added}
      onAdded={setAdded}
      problem={problem}
      onProblem={setProblem}
    />
  );
}

function FieldList(props: { readonly title: string; readonly keys: readonly string[] }) {
  if (props.keys.length === 0) return null;
  return (
    <>
      <dt>{props.title}</dt>
      <dd>{props.keys.map(fieldName).join(", ")}</dd>
    </>
  );
}

function AddForm(props: {
  readonly organizationId: string;
  readonly plan: StarterLinksPlan;
  readonly added: StarterLinksAdded | undefined;
  readonly onAdded: (added: StarterLinksAdded | undefined) => void;
  /** Kept above the form, which is made again for the new plan after an add. */
  readonly problem: unknown;
  readonly onProblem: (problem: unknown) => void;
}) {
  const { organizationId, plan, problem, added } = props;
  const queries = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const reauth = useReauthenticated(
    t("admin.settings.starter_links.to_add_the_starter_link_fields"),
  );
  const key = plan.templateKey;
  const conflict = problem instanceof ApiError && problem.code === "version_conflict";
  const partial =
    problem instanceof ApiError && issuesOf(problem.body).some((i) => i.code === "fields_added");
  const problemLines =
    problem instanceof ApiError && !conflict ? issuesOf(problem.body).map((i) => i.message) : [];

  function planAgain() {
    props.onProblem(undefined);
    void queries.invalidateQueries({ queryKey: planKey(organizationId, key) });
  }

  async function add() {
    props.onProblem(undefined);
    props.onAdded(undefined);
    try {
      await reauth.run(async () => {
        setBusy(true);
        try {
          const done = await api<StarterLinksAdded>(`/api/templates/${key}/starter-links`, {
            body: addBody(plan),
          });
          props.onAdded(done);
          setAsking(false);
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setAsking(false);
          props.onProblem(error);
        } finally {
          setBusy(false);
        }
        // Planned again after a refusal too: part of it may have been saved.
        await queries.invalidateQueries({ queryKey: planKey(organizationId, key) });
        await queries.invalidateQueries({ queryKey: ["system-template", organizationId, key] });
        await queries.invalidateQueries({ queryKey: ["dublin-core", organizationId, key] });
      });
    } catch (error) {
      props.onProblem(error);
    }
  }

  const nothing =
    !addsAnything(plan) &&
    plan.fieldsInTheWay.length === 0 &&
    plan.fieldsHeld.length === 0 &&
    plan.unmappedFields.length === 0;

  return (
    <>
      <div className={records.layout}>
        <div className={records.panel}>
          <div>
            <TextLink href={`/settings/templates/${key}`}>
              {"← "}
              {t("admin.settings.starter_links.back_to_the_template")}
            </TextLink>
            <h2 className={records.sectionTitle}>
              {t("admin.settings.starter_links.starter_link_fields_for_key", { key })}
            </h2>
            <p className={records.meta}>
              {t("admin.settings.starter_links.the_starter_item_template_has")}
            </p>
            <p className={records.meta}>
              {t("admin.settings.starter_links.template_version_template_version", {
                templateVersion: plan.templateVersion,
              })}
            </p>
          </div>

          <div aria-live="polite">
            {added === undefined ? null : (
              <Note tone="green">
                {t("admin.settings.starter_links.done")}
                {added.fieldsAdded.length === 0
                  ? t("admin.settings.starter_links.no_field_needed_adding")
                  : ` ${t("admin.settings.starter_links.fields_added_fields_added", { fieldsAdded: added.fieldsAdded.map(fieldName).join(", ") })}`}
                {added.mappingAdded.length === 0
                  ? ""
                  : ` ${t("admin.settings.starter_links.dublin_core_gained_mapping_added", { mappingAdded: added.mappingAdded.map((e) => t("admin.settings.starter_links.field_as_term", { field: fieldName(e.field), term: e.term })).join(", ") })}`}
              </Note>
            )}
          </div>
          {conflict ? (
            <div role="alert">
              <Note tone="amber">
                {t("admin.settings.starter_links.the_template_was_changed_after")}{" "}
                <Button variant="link" onPress={planAgain}>
                  {t("admin.settings.starter_links.plan_again")}
                </Button>
              </Note>
            </div>
          ) : problem === undefined ? null : (
            <div role="alert">
              <Note tone="amber">
                {partial
                  ? t("admin.settings.starter_links.the_fields_were_added_but")
                  : problemText(problem)}
                {problemLines.length === 0 ? null : (
                  <ul className={records.issues}>
                    {problemLines.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                )}
              </Note>
            </div>
          )}

          {nothing ? (
            <Note tone="blue">
              {t("admin.settings.starter_links.nothing_to_add_this_template")}
            </Note>
          ) : (
            <section aria-labelledby="starter-links-plan">
              <h3 id="starter-links-plan" className={records.sectionTitle}>
                {t("admin.settings.starter_links.the_template")}
              </h3>
              <dl>
                <FieldList
                  title={t("admin.settings.starter_links.fields_to_add")}
                  keys={plan.fieldsToAdd}
                />
                <FieldList
                  title={t("admin.settings.starter_links.dublin_core_entries_to_add")}
                  keys={plan.mappingToAdd.map((e) => e.field)}
                />
                <FieldList
                  title={t("admin.settings.starter_links.held_records_still_hold_values")}
                  keys={plan.fieldsHeld}
                />
                <FieldList
                  title={t("admin.settings.starter_links.left_alone_a_field_of")}
                  keys={plan.fieldsInTheWay}
                />
                <FieldList
                  title={t("admin.settings.starter_links.public_but_not_in_dublin")}
                  keys={plan.unmappedFields}
                />
              </dl>
              {plan.mappingStored ? null : (
                <Note tone="amber">
                  {t("admin.settings.starter_links.this_template_has_no_dublin")}{" "}
                  <TextLink href={`/settings/templates/${key}/dublin-core`}>
                    {t("admin.settings.starter_links.dublin_core")}
                  </TextLink>
                </Note>
              )}
            </section>
          )}
        </div>

        <div className={records.panel}>
          <h3 className={records.sectionTitle}>{t("admin.settings.starter_links.add")}</h3>
          <div className={records.actions}>
            <Button
              variant="primary"
              isDisabled={busy || asking || !addsAnything(plan)}
              onPress={() => {
                props.onProblem(undefined);
                setAsking(true);
              }}
            >
              {t("admin.settings.starter_links.add_the_starter_link_fields")}
            </Button>
            <TextLink href={`/settings/templates/${key}`}>
              {t("admin.settings.starter_links.back_to_the_template")}
            </TextLink>
          </div>
          <ConfirmPanel
            isOpen={asking}
            title={t("admin.settings.starter_links.add_the_starter_link_fields_2")}
            confirmLabel={t("admin.settings.starter_links.add_them")}
            busy={busy}
            onConfirm={() => {
              void add();
            }}
            onCancel={() => {
              reauth.cancel();
              setAsking(false);
            }}
          >
            <p>
              {plan.fieldsToAdd.length === 0
                ? t("admin.settings.starter_links.the_template_has_every_field")
                : t("admin.settings.starter_links.the_template_gains_n_public_fields", {
                    fieldsToAdd: plan.fieldsToAdd.length,
                    fieldsToAdd2: plan.fieldsToAdd.map(fieldName).join(", "),
                  })}
            </p>
            {plan.mappingToAdd.length === 0 ? null : (
              <p>
                {t("admin.settings.starter_links.dublin_core_gains_mapping_to_add", {
                  mappingToAdd: plan.mappingToAdd
                    .map((e) =>
                      t("admin.settings.starter_links.field_as_term", {
                        field: fieldName(e.field),
                        term: e.term,
                      }),
                    )
                    .join(", "),
                })}
              </p>
            )}
          </ConfirmPanel>
        </div>
      </div>
      {reauth.form}
    </>
  );
}
