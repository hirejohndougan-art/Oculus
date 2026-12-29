/**
 * The files a spreadsheet's rows name (T-116): the person chooses them (or
 * their folder), sees which names were found and which weren't, and once
 * the rows are saved adds each file to its record, as a batch upload does.
 * A record that already has a file of that name is left with the one it has.
 */
import { useMemo, useState } from "react";
import { FileTrigger } from "react-aria-components";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { addDigitizedEvent, addFileTo, patiently, type MadeScan } from "../records/addFile";
import { cannotAdd } from "../records/FilesPanel";
import { useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";
import type { FileRow } from "./sheetApi";
import { matchSheetFiles } from "./matchFiles";

const MAX_LISTED = 50;

export function SheetFiles(props: {
  readonly siteId: string;
  /** The rows that name files: as planned, or once saved with their records. */
  readonly rows: readonly FileRow[];
  /** True once the rows are saved, so their files can go. */
  readonly saved: boolean;
  /** True when the records were there before (an update): a "digitized" event is added. */
  readonly existing: boolean;
  /** The template the rows use, used for their scans too when it allows them. */
  readonly templateKey: string;
}) {
  const { siteId, rows, saved, existing } = props;
  const templates = useTemplates(siteId);
  const [files, setFiles] = useState<readonly File[]>([]);
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const [had, setHad] = useState(0);
  const [failed, setFailed] = useState<readonly { row: number; name: string; why: string }[]>([]);
  const [scans, setScans] = useState<ReadonlyMap<string, MadeScan>>(new Map());
  const [sending, setSending] = useState<string>();
  const match = useMemo(() => matchSheetFiles(rows, files), [rows, files]);
  const named = rows.reduce((n, r) => n + (r.files?.length ?? 0), 0);
  if (named === 0) return null;

  const scanTemplates = (templates.data ?? []).filter((x) =>
    x.template.appliesTo.includes("digital_asset"),
  );
  const scanTemplate = (scanTemplates.find((x) => x.key === props.templateKey) ?? scanTemplates[0])
    ?.key;
  const id = (s: { readonly recordId?: string; readonly name: string }) =>
    `${s.recordId ?? ""}\u0000${s.name.toLowerCase()}`;
  // A name two rows (or one row twice) give the same record goes once (S-1733).
  const left = [
    ...new Map(
      match.sends
        .filter((s) => s.recordId !== undefined && !done.has(id(s)))
        .map((s) => [id(s), s] as const),
    ).values(),
  ];

  async function send() {
    if (scanTemplate === undefined || sending !== undefined) return;
    const sent = new Set(done);
    const made = new Map(scans);
    const problems: { row: number; name: string; why: string }[] = [];
    const evented = new Set<string>();
    const titles = new Map<string, ReadonlySet<string>>();
    let already = had;
    /** The largest file the server takes: told with a record's scans, new ones' once. */
    let max: number | null | undefined;
    for (const one of left) {
      const { recordId, file, name, row } = one;
      if (recordId === undefined) continue;
      setSending(file.name);
      const fail = (why: string) => {
        problems.push({ row, name, why });
        setFailed([...problems]);
      };
      if (existing ? !titles.has(recordId) : titles.size === 0) {
        try {
          const reply = await patiently(() =>
            api<{ scans: { title: string }[]; maxFileBytes?: number | null }>(
              `/api/records/${encodeURIComponent(recordId)}/scans`,
              { site: siteId },
            ),
          );
          titles.set(recordId, new Set(reply.scans.map((s) => s.title.toLowerCase())));
          max = reply.maxFileBytes;
        } catch (error) {
          if (existing) {
            // Which files it has isn't known: adding one now could add it twice (S-1733).
            fail(problemText(error));
            continue;
          }
          titles.set(recordId, new Set());
        }
      }
      const resumed = made.get(id(one));
      if (
        resumed === undefined &&
        titles.get(recordId)?.has(file.name.trim().toLowerCase()) === true
      ) {
        sent.add(id(one));
        already += 1;
        continue;
      }
      const why = cannotAdd(file, max);
      if (why !== undefined) {
        fail(why);
        continue;
      }
      const added = await addFileTo(recordId, file, { siteId, scanTemplate, scan: resumed });
      if (!added.ok) {
        if (added.scan !== undefined) made.set(id(one), added.scan);
        fail(added.message);
        continue;
      }
      made.delete(id(one));
      sent.add(id(one));
      setDone(new Set(sent));
      if (existing && !evented.has(recordId)) {
        evented.add(recordId);
        await addDigitizedEvent(
          recordId,
          t("admin.sheets.sheet_files.files_added_from_a_spreadsheet"),
        );
      }
    }
    setDone(sent);
    setHad(already);
    setScans(made);
    setFailed(problems);
    setSending(undefined);
  }

  const names = (
    list: readonly { readonly row: number; readonly name: string }[],
    label: string,
  ) =>
    list.length === 0 ? null : (
      <>
        <p>{label}</p>
        <ul aria-label={label}>
          {list.slice(0, MAX_LISTED).map((m) => (
            <li key={`${String(m.row)} ${m.name}`}>
              {t("sheet.row", { row: m.row })}: {m.name}
            </li>
          ))}
        </ul>
      </>
    );

  return (
    <section aria-labelledby="sheet-files">
      <h2 id="sheet-files" className={styles.sectionTitle}>
        {t("admin.sheets.files.title")}
      </h2>
      <p className={styles.meta}>{t("admin.sheets.files.intro", { count: named })}</p>
      <div className={styles.actions}>
        <FileTrigger
          allowsMultiple
          onSelect={(chosen) => {
            if (chosen !== null) setFiles([...chosen]);
          }}
        >
          <Button variant="secondary" isDisabled={sending !== undefined}>
            {t("admin.sheets.files.choose")}
          </Button>
        </FileTrigger>
        <FileTrigger
          acceptDirectory
          onSelect={(chosen) => {
            if (chosen !== null) setFiles([...chosen]);
          }}
        >
          <Button variant="secondary" isDisabled={sending !== undefined}>
            {t("admin.sheets.files.choose_folder")}
          </Button>
        </FileTrigger>
      </div>
      {files.length === 0 ? null : (
        <div role="status">
          <p>{t("admin.sheets.files.found", { found: match.sends.length, named })}</p>
          {names(match.missing, t("admin.sheets.files.missing"))}
          {names(match.twice, t("admin.sheets.files.twice"))}
          {match.unused.length === 0 ? null : (
            <p>{t("admin.sheets.files.unused", { count: match.unused.length })}</p>
          )}
        </div>
      )}
      {scanTemplate === undefined && !templates.isPending ? (
        <Note tone="amber">{t("admin.sheets.files.no_template")}</Note>
      ) : null}
      {saved && left.length > 0 ? (
        <Button
          variant="primary"
          isDisabled={sending !== undefined || scanTemplate === undefined}
          onPress={() => {
            void send();
          }}
        >
          {t("admin.sheets.files.send", { count: left.length })}
        </Button>
      ) : null}
      {!saved && match.sends.length > 0 ? (
        <p className={styles.meta}>{t("admin.sheets.files.after_save")}</p>
      ) : null}
      {sending === undefined ? null : (
        <p role="status">{t("admin.sheets.files.sending", { name: sending })}</p>
      )}
      {done.size === 0 || sending !== undefined ? null : (
        <Note tone="green">{t("admin.sheets.files.sent", { count: done.size - had, had })}</Note>
      )}
      {failed.length === 0 ? null : (
        <Note tone="amber" alert>
          {failed
            .slice(0, MAX_LISTED)
            .map((f) => `${t("sheet.row", { row: f.row })}, ${f.name}: ${f.why}`)
            .join(" ")}
        </Note>
      )}
    </section>
  );
}
