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

/** The three starter fields' labels, as core's `STARTER_LINK_FIELDS` has them. */
export const STARTER_LINK_LABELS: Readonly<Record<string, string>> = {
  creator_agent: "Creator (linked record)",
  place_link: "Place (linked record)",
  related_items: "Related items",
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
  const back = <TextLink href={`/settings/templates/${key}`}>Back to the template</TextLink>;
  const refusedWith =
    plan.error instanceof ApiError ? issuesOf(plan.error.body).map((i) => i.code) : [];
  if (
    !known ||
    (plan.error instanceof ApiError && plan.error.status === 404) ||
    refusedWith.includes("unknown_template")
  ) {
    return (
      <Note tone="amber">
        There is no template with that key in {me.organizationName}.{" "}
        <TextLink href="/settings/templates">Back to the templates</TextLink>
      </Note>
    );
  }
  if (plan.error instanceof ApiError && plan.error.code === "not_permitted") {
    return <Note tone="amber">Only system managers can add the starter link fields. {back}</Note>;
  }
  if (refusedWith.includes("not_item_template")) {
    return (
      <Note tone="blue">
        The starter link fields are for templates of objects, archival units or digital assets, and
        this template is for something else. {back}
      </Note>
    );
  }
  if (plan.data === undefined) {
    return plan.error === null ? <p role="status">Loading…</p> : <Problems error={plan.error} />;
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
  const reauth = useReauthenticated("To add the starter link fields to this template");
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
            <TextLink href={`/settings/templates/${key}`}>← Back to the template</TextLink>
            <h2 className={records.sectionTitle}>Starter link fields for {key}</h2>
            <p className={records.meta}>
              The starter item template has three public fields that link to other records: Creator
              (a person or organization), Place and Related items. This adds the ones this template
              lacks, after its last public field, and adds them to Dublin Core where no record holds
              a value yet. Nothing is removed or changed, and no record is saved. A link shows on a
              public site only when the record it names is published on that site; the plain text
              Creator and Place fields stay as they are.
            </p>
            <p className={records.meta}>Template version {plan.templateVersion}</p>
          </div>

          <div aria-live="polite">
            {added === undefined ? null : (
              <Note tone="green">
                Done.
                {added.fieldsAdded.length === 0
                  ? " No field needed adding."
                  : ` Fields added: ${added.fieldsAdded.map(fieldName).join(", ")}.`}
                {added.mappingAdded.length === 0
                  ? ""
                  : ` Dublin Core gained ${added.mappingAdded.map((e) => `${fieldName(e.field)} as ${e.term}`).join(", ")}.`}
              </Note>
            )}
          </div>
          {conflict ? (
            <div role="alert">
              <Note tone="amber">
                The template was changed after this plan was made, so nothing was added.{" "}
                <Button variant="link" onPress={planAgain}>
                  Plan again
                </Button>
              </Note>
            </div>
          ) : problem === undefined ? null : (
            <div role="alert">
              <Note tone="amber">
                {partial
                  ? "The fields were added, but their Dublin Core entries were not. Run it again to finish."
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
              Nothing to add: this template has the starter link fields already.
            </Note>
          ) : (
            <section aria-labelledby="starter-links-plan">
              <h3 id="starter-links-plan" className={records.sectionTitle}>
                The template
              </h3>
              <dl>
                <FieldList title="Fields to add" keys={plan.fieldsToAdd} />
                <FieldList
                  title="Dublin Core entries to add (fields no record holds a value in yet)"
                  keys={plan.mappingToAdd.map((e) => e.field)}
                />
                <FieldList
                  title="Held: records still hold values under an older field of that name, so a person settles it in the template editor"
                  keys={plan.fieldsHeld}
                />
                <FieldList
                  title="Left alone: a field of that name is staff-only or of another kind"
                  keys={plan.fieldsInTheWay}
                />
                <FieldList
                  title="Public but not in Dublin Core yet: map them yourself in Dublin Core settings"
                  keys={plan.unmappedFields}
                />
              </dl>
              {plan.mappingStored ? null : (
                <Note tone="amber">
                  This template has no Dublin Core mapping yet, so its records aren&apos;t shown on
                  any public site. No Dublin Core entries are added; set up the mapping first if you
                  want them.{" "}
                  <TextLink href={`/settings/templates/${key}/dublin-core`}>Dublin Core</TextLink>
                </Note>
              )}
            </section>
          )}
        </div>

        <div className={records.panel}>
          <h3 className={records.sectionTitle}>Add</h3>
          <div className={records.actions}>
            <Button
              variant="primary"
              isDisabled={busy || asking || !addsAnything(plan)}
              onPress={() => {
                props.onProblem(undefined);
                setAsking(true);
              }}
            >
              Add the starter link fields
            </Button>
            <TextLink href={`/settings/templates/${key}`}>Back to the template</TextLink>
          </div>
          <ConfirmPanel
            isOpen={asking}
            title="Add the starter link fields?"
            confirmLabel="Add them"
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
                ? "The template has every field already."
                : `The template gains ${String(plan.fieldsToAdd.length)} public ${plan.fieldsToAdd.length === 1 ? "field" : "fields"}: ${plan.fieldsToAdd.map(fieldName).join(", ")}.`}
            </p>
            {plan.mappingToAdd.length === 0 ? null : (
              <p>
                Dublin Core gains{" "}
                {plan.mappingToAdd.map((e) => `${fieldName(e.field)} as ${e.term}`).join(", ")}.
              </p>
            )}
          </ConfirmPanel>
        </div>
      </div>
      {reauth.form}
    </>
  );
}
