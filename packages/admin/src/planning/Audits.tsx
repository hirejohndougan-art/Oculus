/**
 * A site's audits (S-633, D-680): a sample drawn at random or chosen by
 * hand, each record marked right or wrong by someone whose work it isn't
 * (the server refuses anyone else), and each thing found wrong followed
 * until it is fixed, before or after the audit is finished.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { csvCell } from "../accessions/printoutData";
import { api } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import { downloadCsv } from "../inventories/report";
import { RecordPicker, type Picked } from "../records/RecordPicker";
import styles from "../records/Records.module.css";
import { PickedList } from "../uses/parts";
import {
  AUDIT_AREAS,
  numberOf,
  of,
  type Audit,
  type AuditCheck,
  type AuditList,
  type AuditView,
} from "./model";
import { PLANNING_KEY, PlanningForm, Waiting, problemOf, type FormField } from "./parts";

const enc = encodeURIComponent;
const AUDITS = "/api/collection-audits";

const countsOf = (a: Audit) =>
  t("planning.audit.counts", {
    pending: a.pending,
    right: a.right,
    discrepancies: a.discrepancies,
    open: a.open,
  });

/** An audit's sample as CSV, CRLF line ends, cells safe in a spreadsheet program. */
export function auditCsv(view: AuditView): string {
  const lines = [
    [
      t("planning.csv.title"),
      t("planning.csv.record"),
      t("planning.audit.outcome"),
      t("planning.audit.finding"),
      t("planning.audit.checked_by"),
      t("planning.audit.fixed_on"),
      t("planning.audit.fix_note"),
    ],
    ...view.checks.map((c) => [
      c.title ?? t("planning.deleted"),
      c.recordId,
      t(`planning.outcome.${c.outcome}`),
      c.finding,
      c.checkedBy ?? "",
      c.fixedOn ?? "",
      c.fix,
    ]),
  ];
  return lines.map((cells) => cells.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

function StartAudit(props: {
  readonly siteId: string;
  readonly onStarted: (id: string) => void;
  readonly onCancel: () => void;
}) {
  const [picked, setPicked] = useState<readonly Picked[]>([]);
  const fields: FormField[] = [
    { key: "title", label: t("planning.audit.name"), max: 200, required: true },
    {
      key: "area",
      label: t("planning.audit.area"),
      help: t("planning.audit.area_help"),
      options: AUDIT_AREAS.map((a) => ({ id: a, label: t(`planning.area.${a}`) })),
    },
    { key: "scope", label: t("planning.audit.scope"), max: 2_000, multiline: true, required: true },
    {
      key: "sampleSize",
      label: t("planning.audit.sample_size"),
      help: t("planning.audit.sample_help"),
      max: 3,
      hidden: () => picked.length > 0,
    },
  ];
  return (
    <PlanningForm
      title={t("planning.audit.add")}
      fields={fields}
      start={{ area: "location", sampleSize: "20" }}
      actions={[
        {
          label: t("planning.audit.start"),
          send: async (v) => {
            const made = await api<AuditView>(AUDITS, {
              method: "POST",
              body: {
                siteId: props.siteId,
                audit: {
                  title: of(v, "title"),
                  area: of(v, "area"),
                  scope: of(v, "scope"),
                  ...(picked.length > 0
                    ? { recordIds: picked.map((p) => p.id) }
                    : { sampleSize: numberOf(of(v, "sampleSize")) }),
                },
              },
            });
            props.onStarted(made.audit.id);
          },
        },
      ]}
      onDone={() => undefined}
      onCancel={props.onCancel}
    >
      <RecordPicker
        label={t("planning.audit.choose")}
        siteId={props.siteId}
        kinds={["object", "archival_unit"]}
        value={undefined}
        onChange={(p) => {
          if (p !== undefined && !picked.some((x) => x.id === p.id)) setPicked([...picked, p]);
        }}
      />
      <PickedList
        items={picked}
        none={t("planning.audit.at_random")}
        onRemove={(id) => {
          setPicked(picked.filter((p) => p.id !== id));
        }}
      />
    </PlanningForm>
  );
}

function CheckLine(props: {
  readonly siteId: string;
  readonly view: AuditView;
  readonly check: AuditCheck;
  readonly onSaved: () => void;
}) {
  const { check, view } = props;
  const [open, setOpen] = useState<"wrong" | "fix">();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const name = check.title ?? t("planning.deleted");
  const url = `${AUDITS}/${enc(view.audit.id)}/records/${enc(check.recordId)}`;
  const say = (body: Record<string, unknown>) => api(`${url}/check`, { method: "POST", body });
  const done = () => {
    setOpen(undefined);
    props.onSaved();
  };
  async function mark(outcome: "right" | "pending") {
    setBusy(true);
    setProblem(undefined);
    try {
      await say({ outcome });
      done();
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }
  const checking = view.mayEdit && view.audit.finishedOn === null;
  return (
    <li>
      <p>
        {check.title === null ? (
          name
        ) : (
          <TextLink href={`/sites/${props.siteId}/records/${check.recordId}`}>{name}</TextLink>
        )}
        {" · "}
        <strong>{t(`planning.outcome.${check.outcome}`)}</strong>
        {check.checkedBy === null
          ? ""
          : ` · ${t("planning.by", { when: localDayOf(check.checkedAt ?? ""), who: check.checkedBy })}`}
      </p>
      {check.finding === "" ? null : <p>{check.finding}</p>}
      {check.fixedOn === null ? null : (
        <p>
          {t("planning.audit.fixed", { when: check.fixedOn, who: check.fixedBy ?? "" })}
          {check.fix === "" ? "" : ` ${check.fix}`}
        </p>
      )}
      <div className={styles.actions}>
        {checking && check.outcome === "pending" ? (
          <>
            <Button
              variant="secondary"
              isDisabled={busy}
              aria-label={t("planning.audit.mark_right", { what: name })}
              onPress={() => void mark("right")}
            >
              {t("planning.outcome.right")}
            </Button>
            <Button
              variant="secondary"
              expanded={open === "wrong"}
              aria-label={t("planning.audit.mark_wrong", { what: name })}
              onPress={() => {
                setOpen(open === "wrong" ? undefined : "wrong");
              }}
            >
              {t("planning.outcome.discrepancy")}
            </Button>
          </>
        ) : null}
        {checking && check.outcome !== "pending" && check.fixedOn === null ? (
          <Button
            variant="link"
            isDisabled={busy}
            aria-label={t("planning.audit.undo", { what: name })}
            onPress={() => void mark("pending")}
          >
            {t("planning.audit.undo_short")}
          </Button>
        ) : null}
        {view.mayEdit && check.outcome === "discrepancy" && check.fixedOn === null ? (
          <Button
            variant="secondary"
            expanded={open === "fix"}
            aria-label={t("planning.audit.mark_fixed", { what: name })}
            onPress={() => {
              setOpen(open === "fix" ? undefined : "fix");
            }}
          >
            {t("planning.audit.mark_fixed_short")}
          </Button>
        ) : null}
      </div>
      <div aria-live="polite">
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
      </div>
      {open === "wrong" ? (
        <PlanningForm
          title={t("planning.audit.mark_wrong", { what: name })}
          fields={[
            {
              key: "finding",
              label: t("planning.audit.finding"),
              max: 2_000,
              multiline: true,
              required: true,
            },
          ]}
          start={{}}
          actions={[
            {
              label: t("planning.save"),
              send: (v) => say({ outcome: "discrepancy", finding: of(v, "finding") }),
            },
          ]}
          onDone={done}
        />
      ) : null}
      {open === "fix" ? (
        <PlanningForm
          title={t("planning.audit.mark_fixed", { what: name })}
          fields={[
            { key: "fixedOn", label: t("planning.audit.fixed_on"), max: 10, required: true },
            { key: "fix", label: t("planning.audit.fix_note"), max: 2_000, multiline: true },
          ]}
          start={{ fixedOn: view.today }}
          actions={[
            {
              label: t("planning.save"),
              send: (v) =>
                api(`${url}/fix`, {
                  method: "POST",
                  body: { fixedOn: of(v, "fixedOn"), fix: of(v, "fix") },
                }),
            },
          ]}
          onDone={done}
        />
      ) : null}
    </li>
  );
}

function OneAudit(props: {
  readonly siteId: string;
  readonly auditId: string;
  readonly onBack: () => void;
}) {
  const queries = useQueryClient();
  const read = useQuery({
    queryKey: [...PLANNING_KEY, "audit", props.auditId],
    queryFn: () => api<AuditView>(`${AUDITS}/${enc(props.auditId)}`),
  });
  const view = read.data;
  if (view === undefined) return <Waiting error={read.error} />;
  const { audit } = view;
  const onSaved = () => {
    void queries.invalidateQueries({ queryKey: PLANNING_KEY });
  };
  return (
    <>
      <div className={styles.actions}>
        <Button variant="link" onPress={props.onBack}>
          {t("planning.audit.back")}
        </Button>
      </div>
      <section className={styles.panel} aria-labelledby="planning-audit">
        <h2 id="planning-audit" className={styles.sectionTitle}>
          {audit.title}
        </h2>
        <p className={styles.meta}>
          {t(`planning.area.${audit.area}`)}
          {" · "}
          {audit.sample === "random"
            ? t("planning.audit.random_of", {
                count: view.checks.length,
                from: audit.sampledFrom ?? 0,
              })
            : t("planning.audit.chosen", { count: view.checks.length })}
          {" · "}
          {audit.finishedOn === null
            ? t("planning.audit.started_by", { who: audit.startedBy })
            : t("planning.finished", { when: audit.finishedOn })}
        </p>
        <p style={{ whiteSpace: "pre-line" }}>{audit.scope}</p>
        <p role="status">{countsOf(audit)}</p>
        {audit.findings === "" ? null : (
          <p style={{ whiteSpace: "pre-line" }}>
            <strong>{t("planning.audit.findings")}</strong> {audit.findings}
          </p>
        )}
        {view.mayEdit && audit.finishedOn === null ? (
          audit.pending > 0 ? (
            <Note tone="blue">{t("planning.audit.own_work")}</Note>
          ) : (
            <PlanningForm
              title={t("planning.audit.finish")}
              fields={[
                {
                  key: "findings",
                  label: t("planning.audit.findings"),
                  max: 5_000,
                  multiline: true,
                },
              ]}
              start={{}}
              actions={[
                {
                  label: t("planning.audit.finish"),
                  send: (v) =>
                    api(`${AUDITS}/${enc(audit.id)}/finish`, {
                      method: "POST",
                      body: { findings: of(v, "findings"), expectedVersion: audit.version },
                    }),
                },
              ]}
              onDone={onSaved}
            />
          )
        ) : null}
        <Button
          variant="secondary"
          onPress={() => {
            downloadCsv(auditCsv(view), `audit-${view.today}.csv`);
          }}
        >
          {t("planning.download")}
        </Button>
      </section>
      <section className={styles.panel} aria-labelledby="planning-sample">
        <h2 id="planning-sample" className={styles.sectionTitle}>
          {t("planning.audit.sample")}
        </h2>
        <ul className={styles.parts} aria-label={t("planning.audit.sample")}>
          {view.checks.map((check) => (
            <CheckLine
              key={check.recordId}
              siteId={props.siteId}
              view={view}
              check={check}
              onSaved={onSaved}
            />
          ))}
        </ul>
      </section>
    </>
  );
}

export function Audits(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<string>();
  const list = useQuery({
    queryKey: [...PLANNING_KEY, "audits", siteId],
    queryFn: () => api<AuditList>(`${AUDITS}?siteId=${enc(siteId)}`),
  });
  if (opened !== undefined) {
    return (
      <OneAudit
        siteId={siteId}
        auditId={opened}
        onBack={() => {
          setOpened(undefined);
        }}
      />
    );
  }
  const data = list.data;
  if (data === undefined) return <Waiting error={list.error} />;
  return (
    <>
      <p className={styles.lead}>{t("planning.audit.lead")}</p>
      {!data.mayEdit ? null : adding ? (
        <StartAudit
          siteId={siteId}
          onStarted={(id) => {
            setAdding(false);
            setOpened(id);
            void queries.invalidateQueries({ queryKey: PLANNING_KEY });
          }}
          onCancel={() => {
            setAdding(false);
          }}
        />
      ) : (
        <div className={styles.actions}>
          <Button
            onPress={() => {
              setAdding(true);
            }}
          >
            {t("planning.audit.add")}
          </Button>
        </div>
      )}
      {data.audits.length === 0 ? (
        <p className={styles.meta}>{t("planning.audit.none")}</p>
      ) : (
        <ul className={styles.parts} aria-label={t("planning.tab.audits")}>
          {data.audits.map((a) => (
            <li key={a.id}>
              <Button
                variant="link"
                onPress={() => {
                  setOpened(a.id);
                }}
              >
                {a.title}
              </Button>
              <br />
              <span className={styles.meta}>
                {a.finishedOn === null
                  ? t("planning.audit.under_way")
                  : t("planning.finished", { when: a.finishedOn })}
                {" · "}
                {countsOf(a)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
