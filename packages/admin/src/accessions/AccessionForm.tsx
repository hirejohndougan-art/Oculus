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

const DAY_HELP = "A day written YYYY-MM-DD, such as 2026-11-30.";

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
      return "Not saved: your role doesn't include changing accessions (Donor relations does).";
    }
    if (error.status === 404) return "Not saved: this accession can't be found any more.";
    if (error.status === 409) {
      return "Not saved: something it names was changed or removed meanwhile. Check the donor and records and try again.";
    }
  }
  return `Not saved. ${problemText(error)}`;
}

/** `/accessions/new` and `/accessions/:accessionId`. */
export function AccessionScreen(props: { readonly isNew?: boolean }) {
  const { accessionId } = useParams();
  const isNew = props.isNew === true;
  const reply = useAccession(isNew ? undefined : accessionId);
  if (isNew) return <AccessionForm key="new" />;
  if (reply.error !== null) {
    const missing = reply.error instanceof ApiError && reply.error.status === 404;
    const refused = reply.error instanceof ApiError && reply.error.status === 403;
    return (
      <>
        <TextLink href="/accessions">← Accessions</TextLink>
        <h1 className={frame.pageTitle}>{missing ? "No such accession" : "Accession"}</h1>
        <Note tone="amber">
          {missing
            ? "There is no such accession you can see here."
            : refused
              ? DONOR_ONLY
              : problemText(reply.error)}
        </Note>
      </>
    );
  }
  if (reply.data === undefined) return <p role="status">Loading…</p>;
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
        const state: SavedState = { notice: "The accession is logged.", held: saved.nowHeld };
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
      setStatus({ tone: "green", text: "Saved." });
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
      setStatus({ tone: "amber", text: `It couldn't be reloaded. ${problemText(error)}` });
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
      text: "Showing the latest saved version. Your changes were discarded.",
    });
    setFocusOn("status");
  }

  const title =
    view === undefined ? "Log an accession" : `Accession ${view.accession.number.value}`;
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
          <TextLink href="/accessions">← Accessions</TextLink>
          <h1 className={frame.pageTitle}>{title}</h1>
          {view === undefined ? (
            <p className={frame.lead}>
              Log the arrival as a whole: a box of donated materials is one accession. You catalog
              the items inside later.
            </p>
          ) : (
            <p className={styles.meta}>
              {view.accession.sourceAgent.label} · Version {String(view.version)}{" "}
              <DeedPill status={view.accession.deedStatus} />
            </p>
          )}
        </div>
        {view === undefined ? null : (
          <div className={styles.actions}>
            <TextLink href={`/accessions/${view.accession.id}/deed`}>
              Deed of gift and files
            </TextLink>
            <TextLink href={`/accessions/${view.accession.id}/thank-you`}>
              Thank-you letter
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
              Someone else changed this accession since you opened it. Nothing was overwritten, and
              your changes here are not saved.
            </Note>
            <div className={styles.actions}>
              <Button variant="dark" onPress={() => void reload()}>
                Reload the latest version
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setConflict(false);
                }}
              >
                Keep my changes on screen
              </Button>
            </div>
            <p className={styles.meta}>
              Reloading discards your changes. To keep them, copy them first, reload, then make them
              again.
            </p>
          </div>
        ) : null}
        {issues.length === 0 ? null : (
          <div role="alert">
            <Note tone="amber">Not saved: fix these problems.</Note>
            <ul className={styles.issues} aria-label="Problems">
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
        <Section title="Donor">
          {knownDonors.length === 0 ? null : (
            <Pick
              label="Someone who has given before"
              value={knownDonors.some((d) => d.agentId === draft.sourceId) ? draft.sourceId : ""}
              options={[
                { id: "", label: "Choose one, or fill in below" },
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
            label="Find the donor in the catalog"
            want="agent"
            verb="Choose"
            onChoose={(hit) => {
              update({ sourceId: hit.recordId, sourceLabel: hit.title });
            }}
          />
          <TextInput
            label="Donor's name (required)"
            value={draft.sourceLabel}
            isRequired
            maxLength={500}
            onChange={(v) => {
              update({ sourceLabel: v });
            }}
            errors={errors.sourceLabel}
          />
          <TextInput
            label="Donor's agent record ID (required)"
            help="The donor, vendor or transferring body's record under Authorities."
            value={draft.sourceId}
            isRequired
            onChange={(v) => {
              update({ sourceId: v });
            }}
            errors={errors.source}
          />
        </Section>

        <Section title="When and how">
          <TextInput
            label="Accession number (required)"
            value={draft.numberValue}
            isRequired
            onChange={(v) => {
              update({ numberValue: v });
            }}
            errors={errors.number}
          />
          {types.data === undefined ? (
            <TextInput
              label="Number type"
              help="The identifier type's key, such as accession_number."
              value={draft.numberType}
              onChange={(v) => {
                update({ numberType: v });
              }}
            />
          ) : (
            <Pick
              label="Number type"
              value={numberType}
              options={typeOptions}
              onChange={(v) => {
                update({ numberType: v });
              }}
            />
          )}
          <TextInput
            label="Date received (required)"
            help={DAY_HELP}
            value={draft.receivedOn}
            isRequired
            onChange={(v) => {
              update({ receivedOn: v });
            }}
            errors={errors.receivedOn}
          />
          <Pick
            label="How it was acquired"
            value={draft.method}
            options={METHODS.map((m) => ({ id: m, label: METHOD_LABELS[m] ?? m }))}
            onChange={(v) => {
              update({ method: v });
            }}
            errors={errors.method}
          />
        </Section>

        <Section title="Materials">
          <TextInput
            className={styles.wide}
            label="Description of the materials (required)"
            help="Describe the whole group as it arrived."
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

        <Section title="Restrictions">
          <Pick
            label="Access restriction"
            help="Holds the records back from the public site while it is in force."
            value={draft.restrictionKind}
            options={[
              { id: "", label: "None" },
              { id: "closed_until", label: "Closed until a date" },
              { id: "staff_and_researchers", label: "Staff and researchers only" },
            ]}
            onChange={(v) => {
              update({ restrictionKind: v as AccessionDraft["restrictionKind"] });
            }}
            errors={errors.restriction}
          />
          {draft.restrictionKind === "closed_until" ? (
            <TextInput
              label="Closed until (required)"
              help={`Nothing from this accession will be published before then. ${DAY_HELP}`}
              value={draft.closedUntil}
              isRequired
              onChange={(v) => {
                update({ closedUntil: v });
              }}
            />
          ) : null}
          <TextInput
            className={styles.wide}
            label="Notes about restrictions"
            help="What the donor asked for, in their words. Notes hold nothing back."
            multiline
            value={draft.restrictions}
            maxLength={4000}
            onChange={(v) => {
              update({ restrictions: v });
            }}
            errors={errors.restrictions}
          />
        </Section>

        <Section title="Deed of gift">
          <Pick
            label="Deed status"
            help="A missing or unsigned deed holds the records back from the public site."
            value={draft.deedStatus}
            options={DEED_STATUSES.map((s) => ({ id: s, label: DEED_LABELS[s] ?? s }))}
            onChange={(v) => {
              update({ deedStatus: v });
            }}
            errors={errors.deedStatus}
          />
          {draft.deedStatus === "signed" ? (
            <TextInput
              label="Signed on"
              help={`If known. ${DAY_HELP}`}
              value={draft.deedSignedOn}
              onChange={(v) => {
                update({ deedSignedOn: v });
              }}
              errors={errors.deedSignedOn}
            />
          ) : null}
        </Section>

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Records cataloged from it</legend>
          <p className={styles.meta}>
            The objects, archival units and digital assets cataloged from this accession, by their
            record IDs.
          </p>
          {errors.records === undefined ? null : (
            <p className={styles.issues}>{errors.records.join(" ")}</p>
          )}
          {draft.records.map((r, n) => (
            <div key={n} className={styles.grid}>
              <TextInput
                label={`Record ${String(n + 1)} ID`}
                value={r.recordId}
                onChange={(v) => {
                  update({
                    records: draft.records.map((x, i) => (i === n ? { ...x, recordId: v } : x)),
                  });
                }}
              />
              <TextInput
                label={`Record ${String(n + 1)} name`}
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
                  Remove record {String(n + 1)}
                </Button>
              </div>
            </div>
          ))}
          <div className={styles.grid}>
            <CatalogPicker
              label="Find a record cataloged from it"
              want="record"
              verb="Add"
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
              Add a record by its ID
            </Button>
          </div>
        </fieldset>

        <Section title="Staff note">
          <TextInput
            className={styles.wide}
            label="Note"
            multiline
            value={draft.note}
            maxLength={4000}
            onChange={(v) => {
              update({ note: v });
            }}
            errors={errors.note}
          />
        </Section>

        <Note tone="blue">Accessions and donors are staff only: none of this is ever public.</Note>
        <div className={styles.actions}>
          <Button type="submit" variant="primary" isDisabled={busy}>
            {view === undefined ? "Save accession" : "Save changes"}
          </Button>
        </div>
      </form>

      <ConfirmPanel
        isOpen={blocker.state === "blocked"}
        title="Leave without saving?"
        confirmLabel="Leave and discard my changes"
        cancelLabel="Stay on this accession"
        danger
        onCancel={() => {
          blocker.reset?.();
        }}
        onConfirm={() => {
          blocker.proceed?.();
        }}
      >
        <p>You have changes to this accession that are not saved.</p>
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
