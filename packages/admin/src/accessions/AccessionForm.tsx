/**
 * Log an accession, or change one (mockup Log an accession, T-073b): one
 * form in the wizard's order (donor; when and how; materials;
 * restrictions; deed of gift; records cataloged from it). The server
 * checks everything (D-156): its problems show beside the fields and in a
 * summary that takes the focus; a stale version (412) is said in words and
 * nothing is overwritten. When a save holds published records back, the
 * screen offers to withdraw them (HeldBack.tsx); it never does so by
 * itself.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useBlocker, useLocation, useNavigate, useParams } from "react-router";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import people from "../people/People.module.css";
import { isSessionEnding, useUnsavedChanges } from "../idle/unsaved";
import { ConfirmPanel, TextInput } from "../records/controls";
import { issuesIn, type Issue } from "../records/model";
import styles from "../records/Records.module.css";
import { DONOR_ONLY, DeedPill } from "./AccessionList";
import { CatalogPicker } from "./CatalogPicker";
import { HeldBack } from "./HeldBack";
import {
  DEED_LABELS,
  DEED_STATUSES,
  METHODS,
  METHOD_LABELS,
  accessionInput,
  draftOf,
  emptyDraft,
  errorsByField,
  type AccessionDraft,
  type AccessionView,
  type SavedAccession,
} from "./model";
import {
  ACCESSIONS_KEY,
  DONORS_KEY,
  accessionKey,
  createAccession,
  readAccession,
  updateAccession,
  useAccession,
  useDonors,
  useIdentifierTypes,
} from "./queries";
import { t } from "../i18n";
import { UseWizard } from "../wizard/AreaWizards";

const DAY_HELP = () => t("admin.accessions.accession_form.a_day_written_yyyy_mm_dd");

/** What a new accession's screen hands the saved one's (router state). */
export interface SavedState {
  readonly notice?: string;
  readonly held?: readonly string[];
}

/** A labelled native pick list, with the server's problems under it. */
function Pick(props: {
  readonly label: string;
  readonly value: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
  readonly onChange: (value: string) => void;
  readonly errors?: readonly string[] | undefined;
  readonly help?: string;
}) {
  const id = useId();
  const invalid = props.errors !== undefined && props.errors.length > 0;
  const described = [props.help === undefined ? "" : `${id}-help`, invalid ? `${id}-error` : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={people.label}>
      <label htmlFor={id}>{props.label}</label>
      <select
        id={id}
        className={people.select}
        value={props.value}
        aria-invalid={invalid ? true : undefined}
        {...(described === "" ? {} : { "aria-describedby": described })}
        onChange={(event) => {
          props.onChange(event.target.value);
        }}
      >
        {props.options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {props.help === undefined ? null : (
        <span id={`${id}-help`} className={styles.meta}>
          {props.help}
        </span>
      )}
      {invalid ? (
        <span id={`${id}-error`} className={styles.issues}>
          {props.errors.join(" ")}
        </span>
      ) : null}
    </div>
  );
}

function Section(props: { readonly title: string; readonly children: ReactNode }) {
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{props.title}</legend>
      <div className={styles.grid}>{props.children}</div>
    </fieldset>
  );
}

function saveFailure(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) {
      return t("admin.accessions.accession_form.not_saved_your_role_doesn_t");
    }
    if (error.status === 404)
      return t("admin.accessions.accession_form.not_saved_this_accession_can_t");
    if (error.status === 409) {
      return t("admin.accessions.accession_form.not_saved_something_it_names_was");
    }
  }
  return t("admin.accessions.accession_form.not_saved_problem", { problem: problemText(error) });
}

/** `/accessions/new` and `/accessions/:accessionId`. */
export function AccessionScreen(props: { readonly isNew?: boolean }) {
  const { accessionId } = useParams();
  const isNew = props.isNew === true;
  const reply = useAccession(isNew ? undefined : accessionId);
  if (isNew) {
    return (
      <>
        <UseWizard job="add-donation" />
        <AccessionForm key="new" />
      </>
    );
  }
  if (reply.error !== null) {
    const missing = reply.error instanceof ApiError && reply.error.status === 404;
    const refused = reply.error instanceof ApiError && reply.error.status === 403;
    return (
      <>
        <TextLink href="/accessions">
          {"← "}
          {t("admin.accessions.accession_form.accessions")}
        </TextLink>
        <h1 className={frame.pageTitle}>
          {missing
            ? t("admin.accessions.accession_form.no_such_accession")
            : t("admin.accessions.accession_form.accession")}
        </h1>
        <Note tone="amber">
          {missing
            ? t("admin.accessions.accession_form.there_is_no_such_accession")
            : refused
              ? DONOR_ONLY()
              : problemText(reply.error)}
        </Note>
      </>
    );
  }
  if (reply.data === undefined)
    return <p role="status">{t("admin.accessions.accession_form.loading")}</p>;
  return <AccessionForm key={reply.data.accession.id} view={reply.data} />;
}

function AccessionForm(props: { readonly view?: AccessionView }) {
  const queries = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const arrived = (location.state ?? {}) as SavedState;
  const types = useIdentifierTypes();
  const donors = useDonors();
  const [view, setView] = useState(props.view);
  const [draft, setDraft] = useState<AccessionDraft>(() =>
    props.view === undefined ? emptyDraft("accession_number") : draftOf(props.view.accession),
  );
  // What the form held when it was opened, saved or reloaded: anything
  // else is unsaved (T-073c2).
  const [start, setStart] = useState<AccessionDraft>(draft);
  const dirty = JSON.stringify(draft) !== JSON.stringify(start);
  const leaving = useRef(false);
  // Leaving with unsaved changes: ask in the app; the browser asks on reload.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      !leaving.current &&
      !isSessionEnding() &&
      currentLocation.pathname !== nextLocation.pathname,
  );
  // The idle warning says these changes will be lost (T-062, D-098).
  useUnsavedChanges(dirty);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty]);
  const [issues, setIssues] = useState<readonly Issue[]>([]);
  const [status, setStatus] = useState<
    { tone: "green" | "amber" | "blue"; text: string } | undefined
  >(() =>
    arrived.notice === undefined ? undefined : { tone: "green" as const, text: arrived.notice },
  );
  const [held, setHeld] = useState<{ key: number; ids: readonly string[] } | undefined>(() =>
    arrived.held !== undefined && arrived.held.length > 0
      ? { key: 0, ids: arrived.held }
      : undefined,
  );
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  // What the new accession's save handed over is shown once: a reload of
  // the page mustn't offer the withdrawals again.
  const handedOver = arrived.notice !== undefined || arrived.held !== undefined;
  useEffect(() => {
    if (handedOver) {
      void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const summaryRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  // Where the focus goes after a save: the problems, or what happened.
  const [focusRequest, setFocusRequest] = useState<{ on: "summary" | "status"; n: number }>();
  const setFocusOn = (on: "summary" | "status") => {
    setFocusRequest((now) => ({ on, n: (now?.n ?? 0) + 1 }));
  };
  useEffect(() => {
    if (focusRequest?.on === "summary") summaryRef.current?.focus();
    if (focusRequest?.on === "status") statusRef.current?.focus();
  }, [focusRequest]);

  // The number's type: one of the organization's staff-only types. A new
  // accession takes "accession_number" when the organization has it, or
  // else its first staff-only type.
  const staffTypes = (types.data ?? []).filter((t) => t.public !== true);
  const numberType =
    view === undefined &&
    staffTypes.length > 0 &&
    !staffTypes.some((t) => t.key === draft.numberType)
      ? (staffTypes[0]?.key ?? draft.numberType)
      : draft.numberType;

  const errors = errorsByField(issues);
  const update = (change: Partial<AccessionDraft>) => {
    setDraft((d) => ({ ...d, ...change }));
  };
  const knownDonors = donors.data?.donors ?? [];

  async function save(event: { preventDefault: () => void }) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setStatus(undefined);
    setIssues([]);
    setConflict(false);
    const input = accessionInput({ ...draft, numberType });
    try {
      if (view === undefined) {
        const saved = await createAccession(input);
        queries.setQueryData<AccessionView>(accessionKey(saved.accession.id), viewOf(saved));
        await queries.invalidateQueries({ queryKey: ACCESSIONS_KEY });
        await queries.invalidateQueries({ queryKey: DONORS_KEY });
        const state: SavedState = {
          notice: t("admin.accessions.accession_form.the_accession_is_logged"),
          held: saved.nowHeld,
        };
        leaving.current = true;
        await navigate(`/accessions/${saved.accession.id}`, { replace: true, state });
        return;
      }
      const saved = await updateAccession(view.accession.id, input, view.version);
      setView(viewOf(saved));
      setDraft(draftOf(saved.accession));
      setStart(draftOf(saved.accession));
      queries.setQueryData<AccessionView>(accessionKey(saved.accession.id), viewOf(saved));
      await queries.invalidateQueries({ queryKey: ACCESSIONS_KEY });
      await queries.invalidateQueries({ queryKey: DONORS_KEY });
      setStatus({ tone: "green", text: t("admin.accessions.accession_form.saved") });
      setHeld(
        saved.nowHeld.length > 0 ? { key: (held?.key ?? 0) + 1, ids: saved.nowHeld } : undefined,
      );
      if (saved.nowHeld.length === 0) setFocusOn("status");
    } catch (error) {
      if (error instanceof ApiError && error.status === 412) {
        setConflict(true);
        setFocusOn("summary");
        return;
      }
      const found = error instanceof ApiError ? issuesIn(error.body) : [];
      if (error instanceof ApiError && error.status === 422 && found.length > 0) {
        setIssues(found);
        setFocusOn("summary");
      } else {
        setStatus({ tone: "amber", text: saveFailure(error) });
        setFocusOn("status");
      }
    } finally {
      setBusy(false);
    }
  }

  async function reload() {
    if (view === undefined) return;
    let fresh: AccessionView;
    try {
      fresh = await readAccession(view.accession.id);
    } catch (error) {
      setStatus({
        tone: "amber",
        text: t("admin.accessions.accession_form.it_couldn_t_be_reloaded_problem", {
          problem: problemText(error),
        }),
      });
      setFocusOn("status");
      return;
    }
    queries.setQueryData<AccessionView>(accessionKey(fresh.accession.id), fresh);
    setView(fresh);
    setDraft(draftOf(fresh.accession));
    setStart(draftOf(fresh.accession));
    setConflict(false);
    setIssues([]);
    setStatus({
      tone: "blue",
      text: t("admin.accessions.accession_form.showing_the_latest_saved_version_your"),
    });
    setFocusOn("status");
  }

  const title =
    view === undefined
      ? t("admin.accessions.accession_form.log_an_accession")
      : t("admin.accessions.accession_form.accession_number", {
          number: view.accession.number.value,
        });
  const typeOptions = [
    ...staffTypes.map((t) => ({ id: t.key, label: t.label })),
    ...(staffTypes.some((t) => t.key === numberType)
      ? []
      : [{ id: numberType, label: numberType }]),
  ];

  return (
    <>
      <div className={styles.header}>
        <div>
          <TextLink href="/accessions">
            {"← "}
            {t("admin.accessions.accession_form.accessions")}
          </TextLink>
          <h1 className={frame.pageTitle}>{title}</h1>
          {view === undefined ? (
            <p className={frame.lead}>
              {t("admin.accessions.accession_form.log_the_arrival_as_a")}
            </p>
          ) : (
            <p className={styles.meta}>
              {t("admin.accessions.accession_form.source_agent_version_version", {
                sourceAgent: view.accession.sourceAgent.label,
                version: view.version,
              })}{" "}
              <DeedPill status={view.accession.deedStatus} />
            </p>
          )}
        </div>
        {view === undefined ? null : (
          <div className={styles.actions}>
            <TextLink href={`/accessions/${view.accession.id}/deed`}>
              {t("admin.accessions.accession_form.deed_of_gift_and_files")}
            </TextLink>
            <TextLink href={`/accessions/${view.accession.id}/thank-you`}>
              {t("admin.accessions.accession_form.thank_you_letter")}
            </TextLink>
          </div>
        )}
      </div>

      <div ref={statusRef} tabIndex={-1} aria-live="polite">
        {status === undefined ? null : (
          <Note tone={status.tone} alert={status.tone === "amber"}>
            {status.text}
          </Note>
        )}
      </div>
      {held === undefined ? null : (
        <HeldBack key={held.key} recordIds={held.ids} links={view?.accession.records ?? []} />
      )}

      <div ref={summaryRef} tabIndex={-1}>
        {conflict ? (
          <div className={styles.panel} role="alert">
            <Note tone="amber">
              {t("admin.accessions.accession_form.someone_else_changed_this_accession")}
            </Note>
            <div className={styles.actions}>
              <Button variant="dark" onPress={() => void reload()}>
                {t("admin.accessions.accession_form.reload_the_latest_version")}
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setConflict(false);
                }}
              >
                {t("admin.accessions.accession_form.keep_my_changes_on_screen")}
              </Button>
            </div>
            <p className={styles.meta}>
              {t("admin.accessions.accession_form.reloading_discards_your_changes_to")}
            </p>
          </div>
        ) : null}
        {issues.length === 0 ? null : (
          <div role="alert">
            <Note tone="amber">
              {t("admin.accessions.accession_form.not_saved_fix_these_problems")}
            </Note>
            <ul
              className={styles.issues}
              aria-label={t("admin.accessions.accession_form.problems")}
            >
              {issues.map((i, n) => (
                <li key={`${String(n)}:${i.code}`}>{i.message}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <form
        className={styles.panel}
        aria-label={title}
        onSubmit={(event) => void save(event)}
        noValidate
      >
        <Section title={t("admin.accessions.accession_form.donor")}>
          {knownDonors.length === 0 ? null : (
            <Pick
              label={t("admin.accessions.accession_form.someone_who_has_given_before")}
              value={knownDonors.some((d) => d.agentId === draft.sourceId) ? draft.sourceId : ""}
              options={[
                { id: "", label: t("admin.accessions.accession_form.choose_one_or_fill_in_below") },
                ...knownDonors.map((d) => ({ id: d.agentId, label: d.label })),
              ]}
              onChange={(id) => {
                const donor = knownDonors.find((d) => d.agentId === id);
                if (donor !== undefined)
                  update({ sourceId: donor.agentId, sourceLabel: donor.label });
              }}
            />
          )}
          <CatalogPicker
            label={t("admin.accessions.accession_form.find_the_donor_in_the")}
            want="agent"
            verb={t("admin.accessions.accession_form.choose")}
            onChoose={(hit) => {
              update({ sourceId: hit.recordId, sourceLabel: hit.title });
            }}
          />
          <TextInput
            label={t("admin.accessions.accession_form.donor_s_name_required")}
            value={draft.sourceLabel}
            isRequired
            maxLength={500}
            onChange={(v) => {
              update({ sourceLabel: v });
            }}
            errors={errors.sourceLabel}
          />
          <TextInput
            label={t("admin.accessions.accession_form.donor_s_agent_record_id")}
            help={t("admin.accessions.accession_form.the_donor_vendor_or_transferring")}
            value={draft.sourceId}
            isRequired
            onChange={(v) => {
              update({ sourceId: v });
            }}
            errors={errors.source}
          />
        </Section>

        <Section title={t("admin.accessions.accession_form.when_and_how")}>
          <TextInput
            label={t("admin.accessions.accession_form.accession_number_required")}
            value={draft.numberValue}
            isRequired
            onChange={(v) => {
              update({ numberValue: v });
            }}
            errors={errors.number}
          />
          {types.data === undefined ? (
            <TextInput
              label={t("admin.accessions.accession_form.number_type")}
              help={t("admin.accessions.accession_form.the_identifier_type_s_key")}
              value={draft.numberType}
              onChange={(v) => {
                update({ numberType: v });
              }}
            />
          ) : (
            <Pick
              label={t("admin.accessions.accession_form.number_type")}
              value={numberType}
              options={typeOptions}
              onChange={(v) => {
                update({ numberType: v });
              }}
            />
          )}
          <TextInput
            label={t("admin.accessions.accession_form.date_received_required")}
            help={DAY_HELP()}
            value={draft.receivedOn}
            isRequired
            onChange={(v) => {
              update({ receivedOn: v });
            }}
            errors={errors.receivedOn}
          />
          <Pick
            label={t("admin.accessions.accession_form.how_it_was_acquired")}
            value={draft.method}
            options={METHODS.map((m) => ({ id: m, label: METHOD_LABELS[m] ?? m }))}
            onChange={(v) => {
              update({ method: v });
            }}
            errors={errors.method}
          />
        </Section>

        <Section title={t("admin.accessions.accession_form.authority")}>
          <TextInput
            label={t("admin.accessions.accession_form.authorised_by")}
            help={t("admin.accessions.accession_form.authorised_by_help")}
            value={draft.authorisedBy}
            maxLength={200}
            onChange={(v) => {
              update({ authorisedBy: v });
            }}
            errors={errors.authorisedBy}
          />
          <TextInput
            label={t("admin.accessions.accession_form.authorised_on")}
            help={t("admin.accessions.accession_form.if_known_day_help", { DAY_HELP: DAY_HELP() })}
            value={draft.authorisedOn}
            maxLength={10}
            onChange={(v) => {
              update({ authorisedOn: v });
            }}
            errors={errors.authorisedOn}
          />
          <TextInput
            className={styles.wide}
            label={t("admin.accessions.accession_form.funding")}
            help={t("admin.accessions.accession_form.funding_help")}
            multiline
            value={draft.funding}
            maxLength={1000}
            onChange={(v) => {
              update({ funding: v });
            }}
            errors={errors.funding}
          />
        </Section>

        <Section title={t("admin.accessions.accession_form.materials")}>
          <TextInput
            className={styles.wide}
            label={t("admin.accessions.accession_form.description_of_the_materials_required")}
            help={t("admin.accessions.accession_form.describe_the_whole_group_as")}
            multiline
            value={draft.materials}
            isRequired
            maxLength={4000}
            onChange={(v) => {
              update({ materials: v });
            }}
            errors={errors.materials}
          />
        </Section>

        <Section title={t("admin.accessions.accession_form.restrictions")}>
          <Pick
            label={t("admin.accessions.accession_form.access_restriction")}
            help={t("admin.accessions.accession_form.holds_the_records_back_from")}
            value={draft.restrictionKind}
            options={[
              { id: "", label: t("admin.accessions.accession_form.none") },
              {
                id: "closed_until",
                label: t("admin.accessions.accession_form.closed_until_a_date"),
              },
              {
                id: "staff_and_researchers",
                label: t("admin.accessions.accession_form.staff_and_researchers_only"),
              },
            ]}
            onChange={(v) => {
              update({ restrictionKind: v as AccessionDraft["restrictionKind"] });
            }}
            errors={errors.restriction}
          />
          {draft.restrictionKind === "closed_until" ? (
            <TextInput
              label={t("admin.accessions.accession_form.closed_until_required")}
              help={t("admin.accessions.accession_form.nothing_from_this_accession_will_be", {
                DAY_HELP: DAY_HELP(),
              })}
              value={draft.closedUntil}
              isRequired
              onChange={(v) => {
                update({ closedUntil: v });
              }}
            />
          ) : null}
          <TextInput
            className={styles.wide}
            label={t("admin.accessions.accession_form.notes_about_restrictions")}
            help={t("admin.accessions.accession_form.what_the_donor_asked_for")}
            multiline
            value={draft.restrictions}
            maxLength={4000}
            onChange={(v) => {
              update({ restrictions: v });
            }}
            errors={errors.restrictions}
          />
        </Section>

        <Section title={t("admin.accessions.accession_form.deed_of_gift")}>
          <Pick
            label={t("admin.accessions.accession_form.deed_status")}
            help={t("admin.accessions.accession_form.a_missing_or_unsigned_deed")}
            value={draft.deedStatus}
            options={DEED_STATUSES.map((s) => ({ id: s, label: DEED_LABELS[s] ?? s }))}
            onChange={(v) => {
              update({ deedStatus: v });
            }}
            errors={errors.deedStatus}
          />
          {draft.deedStatus === "signed" ? (
            <TextInput
              label={t("admin.accessions.accession_form.signed_on")}
              help={t("admin.accessions.accession_form.if_known_day_help", {
                DAY_HELP: DAY_HELP(),
              })}
              value={draft.deedSignedOn}
              onChange={(v) => {
                update({ deedSignedOn: v });
              }}
              errors={errors.deedSignedOn}
            />
          ) : null}
        </Section>

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>
            {t("admin.accessions.accession_form.records_cataloged_from_it")}
          </legend>
          <p className={styles.meta}>
            {t("admin.accessions.accession_form.the_objects_archival_units_and")}
          </p>
          {errors.records === undefined ? null : (
            <p className={styles.issues}>{errors.records.join(" ")}</p>
          )}
          {draft.records.map((r, n) => (
            <div key={n} className={styles.grid}>
              <TextInput
                label={t("admin.accessions.accession_form.record_n_id", { n: n + 1 })}
                value={r.recordId}
                onChange={(v) => {
                  update({
                    records: draft.records.map((x, i) => (i === n ? { ...x, recordId: v } : x)),
                  });
                }}
              />
              <TextInput
                label={t("admin.accessions.accession_form.record_n_name", { n: n + 1 })}
                value={r.label}
                maxLength={500}
                onChange={(v) => {
                  update({
                    records: draft.records.map((x, i) => (i === n ? { ...x, label: v } : x)),
                  });
                }}
              />
              <div className={styles.actions}>
                <Button
                  variant="link"
                  onPress={() => {
                    update({ records: draft.records.filter((_, i) => i !== n) });
                  }}
                >
                  {t("admin.accessions.accession_form.remove_record_n", { n: n + 1 })}
                </Button>
              </div>
            </div>
          ))}
          <div className={styles.grid}>
            <CatalogPicker
              label={t("admin.accessions.accession_form.find_a_record_cataloged_from")}
              want="record"
              verb={t("admin.accessions.accession_form.add")}
              onChoose={(hit) => {
                setDraft((d) =>
                  d.records.some((r) => r.recordId === hit.recordId)
                    ? d
                    : {
                        ...d,
                        records: [...d.records, { recordId: hit.recordId, label: hit.title }],
                      },
                );
              }}
            />
          </div>
          <div className={styles.actions}>
            <Button
              variant="secondary"
              onPress={() => {
                update({ records: [...draft.records, { recordId: "", label: "" }] });
              }}
            >
              {t("admin.accessions.accession_form.add_a_record_by_its")}
            </Button>
          </div>
        </fieldset>

        <Section title={t("admin.accessions.accession_form.staff_note")}>
          <TextInput
            className={styles.wide}
            label={t("admin.accessions.accession_form.note")}
            multiline
            value={draft.note}
            maxLength={4000}
            onChange={(v) => {
              update({ note: v });
            }}
            errors={errors.note}
          />
        </Section>

        <Note tone="blue">
          {t("admin.accessions.accession_form.accessions_and_donors_are_staff")}
        </Note>
        <div className={styles.actions}>
          <Button type="submit" variant="primary" isDisabled={busy}>
            {view === undefined
              ? t("admin.accessions.accession_form.save_accession")
              : t("admin.accessions.accession_form.save_changes")}
          </Button>
        </div>
      </form>

      <ConfirmPanel
        isOpen={blocker.state === "blocked"}
        title={t("admin.accessions.accession_form.leave_without_saving")}
        confirmLabel={t("admin.accessions.accession_form.leave_and_discard_my_changes")}
        cancelLabel={t("admin.accessions.accession_form.stay_on_this_accession")}
        danger
        onCancel={() => {
          blocker.reset?.();
        }}
        onConfirm={() => {
          blocker.proceed?.();
        }}
      >
        <p>{t("admin.accessions.accession_form.you_have_changes_to_this")}</p>
      </ConfirmPanel>
    </>
  );
}

function viewOf(saved: SavedAccession): AccessionView {
  return {
    accession: saved.accession,
    version: saved.version,
    createdAt: saved.createdAt,
    updatedAt: saved.updatedAt,
  };
}
