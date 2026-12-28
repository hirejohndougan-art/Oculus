/**
 * Design › Page templates › Fields shown (T-082c, D-164, D-026): for each
 * of the organization's record templates, a Shown switch for each of its
 * public fields. Turning one off leaves that field out of everything this
 * site's public pages send; nothing here can show a staff-only field (the
 * server never lists them), and the rights statement always shows. Saved
 * as a draft (`PUT /api/sites/:id/design/field-display`, D-149) over the
 * live toggles (`GET /api/sites/:id/field-display`) and published with the
 * rest of the design. Every value is plain text.
 */
import { useEffect, useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { useSaved } from "./saved";
import { saveDraftPart, useDraftStart } from "./draftStart";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import type {
  FieldDisplayDraftView,
  FieldDisplayTemplate,
  SiteDesignDraft,
  SiteFieldDisplay,
  SiteFieldDisplayView,
} from "./types";
import { t } from "../i18n";

export function siteFieldDisplayKey(siteId: string) {
  return ["site", siteId, "field-display"] as const;
}

function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

/** The toggles as the server takes them: each template's hidden keys, sorted, none empty. */
export function fieldDisplayOf(
  hidden: Readonly<Record<string, ReadonlySet<string>>>,
): SiteFieldDisplay {
  const out: Record<string, string[]> = {};
  for (const key of Object.keys(hidden).sort()) {
    const keys = [...(hidden[key] ?? [])].sort();
    if (keys.length > 0) out[key] = keys;
  }
  return { hidden: out };
}

export function FieldDisplay(props: {
  readonly siteId: string;
  readonly draft: FieldDisplayDraftView | null;
  /** Told the names of the details shown, of the kind of item last changed (S-2830). */
  readonly onSeen?: (fields: readonly string[]) => void;
}) {
  const live = useQuery({
    queryKey: siteFieldDisplayKey(props.siteId),
    queryFn: () =>
      api<SiteFieldDisplayView>(`/api/sites/${encodeURIComponent(props.siteId)}/field-display`),
  });
  if (live.data === undefined) {
    return live.error === null ? (
      <p role="status">{t("admin.sitedesign.field_display.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(live.error)}
      </Note>
    );
  }
  const start = props.draft?.display ?? live.data.display;
  return (
    <Form
      // A publish starts the form again from what is live.
      key={String(live.data.version)}
      siteId={props.siteId}
      draft={props.draft}
      live={live.data.version}
      start={start}
      templates={live.data.templates}
      onSeen={props.onSeen}
    />
  );
}

function Form(props: {
  readonly siteId: string;
  readonly draft: FieldDisplayDraftView | null;
  readonly live: number;
  readonly start: SiteFieldDisplay;
  readonly templates: readonly FieldDisplayTemplate[];
  readonly onSeen: ((fields: readonly string[]) => void) | undefined;
}) {
  const { siteId, draft } = props;
  const queries = useQueryClient();
  const from = useDraftStart(draft, props.live);
  const [hidden, setHidden] = useState<Record<string, ReadonlySet<string>>>(() =>
    Object.fromEntries(
      Object.entries(props.start.hidden).map(([key, keys]) => [key, new Set(keys)]),
    ),
  );
  const { saved, changed, sent, done } = useSaved();
  const save = useMutation({
    mutationFn: async (body: SiteFieldDisplay) => {
      const reply = await saveDraftPart<{ fieldDisplay: FieldDisplayDraftView }>(
        siteId,
        "field-display",
        body,
        from.start,
      );
      from.saved(reply.fieldDisplay);
      queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
        draft: { theme: null, ...old?.draft, fieldDisplay: reply.fieldDisplay },
      }));
      return reply.fieldDisplay;
    },
  });
  const shown = props.templates.filter((t) => t.fields.length > 0);
  // The kind of item drawn beside: one with rights, as every item has, not a person's page.
  const isItem = (one: FieldDisplayTemplate) => one.fields.some((field) => !field.hideable);
  const [last, setLast] = useState((shown.find(isItem) ?? shown[0])?.key);
  const { onSeen } = props;
  const seen = shown.find((one) => one.key === last);
  useEffect(() => {
    onSeen?.(
      (seen?.fields ?? [])
        .filter((field) => !(hidden[seen?.key ?? ""]?.has(field.key) ?? false))
        .map((field) => field.label),
    );
  }, [onSeen, seen, hidden]);

  function toggle(template: string, field: string, show: boolean) {
    changed();
    if (shown.some((one) => one.key === template && isItem(one))) setLast(template);
    setHidden((old) => {
      const next = new Set(old[template] ?? []);
      if (show) next.delete(field);
      else next.add(field);
      return { ...old, [template]: next };
    });
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    sent();
    save.mutate(fieldDisplayOf(hidden), {
      onSuccess: () => {
        done();
      },
    });
  }

  return (
    <form className={records.panel} aria-labelledby="fields-title" onSubmit={submit}>
      <h2 id="fields-title" className={records.sectionTitle}>
        {t("admin.sitedesign.field_display.fields_shown")}
      </h2>
      <p className={records.meta}>{t("admin.sitedesign.field_display.turn_a_field_off_to")}</p>
      {shown.length === 0 ? (
        <Note tone="blue">{t("admin.sitedesign.field_display.no_template_has_a_public")}</Note>
      ) : (
        shown.map((template) => (
          <fieldset key={template.key} className={records.fieldset}>
            <legend className={records.legend}>{template.label}</legend>
            <div className={settings.checks}>
              {template.fields.map((field) => (
                <CheckboxField
                  key={field.key}
                  isSelected={!(hidden[template.key]?.has(field.key) ?? false)}
                  isDisabled={!field.hideable}
                  onChange={(show) => {
                    toggle(template.key, field.key, show);
                  }}
                >
                  <CheckboxButton className={settings.check}>
                    <span className={settings.box} aria-hidden="true" />
                    {field.hideable
                      ? field.label
                      : t("admin.sitedesign.field_display.field_always_shown", {
                          field: field.label,
                        })}
                  </CheckboxButton>
                </CheckboxField>
              ))}
            </div>
          </fieldset>
        ))
      )}
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">{t("admin.sitedesign.field_display.fields_saved_in_the_draft")}</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending || shown.length === 0}>
          {t("admin.sitedesign.field_display.save_fields_shown")}
        </Button>
      </div>
    </form>
  );
}
