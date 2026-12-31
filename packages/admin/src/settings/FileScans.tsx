/**
 * Settings › Virus scanning (S-040, D-113): whether this server scans
 * uploaded files for viruses, how many of the organization's files are in
 * each state, and "Scan every file again", which a system manager uses
 * after the scanner's virus signatures were updated: confirmed in the page
 * first, saying what will happen, then a recent sign-in is asked for. Scanning is set up where Oculus runs (`OCULUS_CLAMD_*`), not
 * here: without it the screen says plainly that files are not scanned.
 *
 * Quarantined files (S-040a, D-124): each quarantined file with what the
 * scanner found and when, and "Release…" for one the scanner wrongly
 * flagged: the system manager says why (kept with the scan results), confirms,
 * signs in again if asked, and the file is scanned afresh; it can be opened
 * only once that scan finds it clean, and is quarantined again if the
 * scanner still finds something. Only while scanning is on.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "../api";
import { Button, Field, Note } from "../components/ui";
import { ConfirmPanel } from "../records/controls";
import records from "../records/Records.module.css";
import { useReauthenticated } from "../people/Reauth";
import { Problems } from "./Settings";
import { adminLanguage, t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";

interface ScanStatus {
  readonly scanning: boolean;
  readonly counts: {
    readonly pending: number;
    readonly clean: number;
    readonly infected: number;
    readonly failed: number;
    readonly failedTooLarge: number;
    readonly tooLargeToScan: number;
    readonly unscanned: number;
    readonly rescanning: number;
  };
}

export const FILE_SCANS_KEY = ["file-scans"] as const;
export const QUARANTINED_KEY = ["file-scans", "quarantined"] as const;

interface Quarantined {
  readonly sha256: string;
  readonly signature: string;
  readonly quarantinedAt: string;
  readonly size: number;
  readonly fileCount: number;
  readonly files: readonly {
    readonly fileId: string;
    readonly recordId: string;
    readonly name: string;
  }[];
  /** Deed scans holding it (S-111); absent from a server before S-111. */
  readonly deedScanCount?: number;
  readonly deedScans?: readonly {
    readonly fileId: string;
    readonly accessionId: string;
    readonly accessionNumber: string | null;
    readonly name: string;
  }[];
  /** Other stored things holding it (a site's logo and the like). */
  readonly otherCount?: number;
}

/** What holds a quarantined content, as people read it: file names, then deed scans by accession. */
function holders(item: Quarantined): string[] {
  return [
    ...item.files.map((f) => f.name),
    ...(item.deedScans ?? []).map((d) =>
      d.accessionNumber === null
        ? t("admin.settings.file_scans.name_a_deed_scan", { name: d.name })
        : t("admin.settings.file_scans.name_deed_scan_accession_accession_number", {
            name: d.name,
            accessionNumber: d.accessionNumber,
          }),
    ),
  ];
}

/** How many holders aren't named in the list. */
function unlisted(item: Quarantined): number {
  return (
    item.fileCount -
    item.files.length +
    (item.deedScanCount ?? 0) -
    (item.deedScans?.length ?? 0) +
    (item.otherCount ?? 0)
  );
}

/** The longest reason the server keeps (D-124). */
const REASON_MAX = 1000;

export function FileScanSettings() {
  const queries = useQueryClient();
  const [queued, setQueued] = useState<number>();
  const [confirming, setConfirming] = useState(false);
  // Once shown, the quarantined files stay for the visit: releasing the
  // last one drops the count to none, and its "was released" note (or a
  // stale screen's) must not vanish with the panel.
  const [quarantineShown, setQuarantineShown] = useState(false);
  const read = useQuery({
    queryKey: FILE_SCANS_KEY,
    queryFn: () => api<ScanStatus>("/api/system/file-scans"),
  });
  const rescan = useMutation({
    mutationFn: () =>
      api<{ queued: number }>("/api/system/file-scans/rescan", { method: "POST", body: {} }),
    onSuccess: async (reply) => {
      setQueued(reply.queued);
      await queries.invalidateQueries({ queryKey: FILE_SCANS_KEY });
    },
  });
  const reauth = useReauthenticated(t("admin.settings.file_scans.to_scan_every_file_again"));
  if (read.data === undefined) {
    return read.error === null ? (
      <p role="status">{t("admin.settings.file_scans.loading")}</p>
    ) : (
      <Problems error={read.error} />
    );
  }
  const { scanning, counts } = read.data;
  if (scanning && counts.infected > 0 && !quarantineShown) setQuarantineShown(true);
  return (
    <>
      <section className={records.panel} aria-labelledby="virus-scanning">
        <SettingsTitle id="virus-scanning" className={records.sectionTitle}>
          {t("admin.settings.file_scans.virus_scanning")}
        </SettingsTitle>
        {scanning ? (
          <>
            <Note tone="green">{t("admin.settings.file_scans.scanning_is_on_every_uploaded")}</Note>
            <ul className={records.meta}>
              <li>{t("admin.settings.file_scans.n_files_are_clean", { clean: counts.clean })}</li>
              {counts.rescanning > 0 ? (
                <li>
                  {t("admin.settings.file_scans.n_clean_files_are_waiting_to", {
                    rescanning: counts.rescanning,
                  })}
                </li>
              ) : null}
              <li>
                {t("admin.settings.file_scans.n_new_files_are_waiting_for", {
                  pending: counts.pending,
                })}
              </li>
              {counts.unscanned > 0 ? (
                <li>
                  {t("admin.settings.file_scans.n_files_from_before_scanning_was", {
                    unscanned: counts.unscanned,
                  })}
                </li>
              ) : null}
              <li>
                {t("admin.settings.file_scans.n_files_couldn_t_be_scanned", {
                  failed: counts.failed,
                })}
              </li>
              {counts.tooLargeToScan > 0 ? (
                <li>
                  {t("admin.settings.file_scans.n_files_are_too_large_to", {
                    tooLargeToScan: counts.tooLargeToScan,
                  })}
                </li>
              ) : null}
              {counts.failedTooLarge > 0 ? (
                <li>
                  {t("admin.settings.file_scans.n_new_files_were_too_large", {
                    failedTooLarge: counts.failedTooLarge,
                  })}
                </li>
              ) : null}
              <li>
                {t("admin.settings.file_scans.n_files_hold_a_virus_and", {
                  infected: counts.infected,
                })}
              </li>
            </ul>
            <p className={records.meta}>
              {t("admin.settings.file_scans.after_the_scanner_s_virus")}
            </p>
            {queued === undefined ? null : (
              <div aria-live="polite">
                <Note tone="green">
                  {t("admin.settings.file_scans.n_files_will_be_scanned_again", { queued })}
                </Note>
              </div>
            )}
            {rescan.error instanceof ApiError && rescan.error.code === "scanning_off" ? (
              <Note tone="amber" alert>
                {t("admin.settings.file_scans.scanning_was_turned_off_on")}
              </Note>
            ) : (
              <Problems error={rescan.error} />
            )}
            <div className={records.actions}>
              <Button
                variant="secondary"
                isDisabled={rescan.isPending || confirming}
                onPress={() => {
                  setQueued(undefined);
                  setConfirming(true);
                }}
              >
                {t("admin.settings.file_scans.scan_every_file_again")}
              </Button>
            </div>
            <ConfirmPanel
              isOpen={confirming}
              title={t("admin.settings.file_scans.scan_every_file_again_2")}
              confirmLabel={t("admin.settings.file_scans.scan_them_again")}
              busy={rescan.isPending}
              onCancel={() => {
                setConfirming(false);
              }}
              onConfirm={() => {
                setConfirming(false);
                void reauth
                  .run(async () => {
                    await rescan.mutateAsync();
                  })
                  .catch(() => undefined);
              }}
            >
              <p>{t("admin.settings.file_scans.every_file_of_this_organization")}</p>
            </ConfirmPanel>
          </>
        ) : (
          <Note tone="amber">
            {t("admin.settings.file_scans.scanning_is_off_uploaded_files")}
            {counts.infected > 0
              ? ` ${t("admin.settings.file_scans.n_files_found_infected_earlier_stay", { infected: counts.infected })}`
              : ""}
          </Note>
        )}
      </section>
      {scanning && (counts.infected > 0 || quarantineShown) ? <QuarantinedFiles /> : null}
      {reauth.form}
    </>
  );
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(adminLanguage(), {
    dateStyle: "medium",
    timeStyle: "short",
  });

/** The quarantined files, and releasing a false positive (S-040a). */
function QuarantinedFiles() {
  const queries = useQueryClient();
  const [chosen, setChosen] = useState<Quarantined>();
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string>();
  const [released, setReleased] = useState<string>();
  const read = useQuery({
    queryKey: QUARANTINED_KEY,
    queryFn: () =>
      api<{ quarantined: Quarantined[] }>("/api/system/file-scans/quarantined").then(
        (r) => r.quarantined,
      ),
  });
  const release = useMutation({
    mutationFn: (item: Quarantined) =>
      api<{ released: true }>("/api/system/file-scans/release", {
        method: "POST",
        body: { sha256: item.sha256, signature: item.signature, reason: reason.trim() },
      }),
    onSuccess: (_reply, item) => {
      setReleased(holders(item)[0] ?? t("admin.settings.file_scans.the_file"));
      setChosen(undefined);
      setReason("");
    },
    onSettled: async () => {
      await queries.invalidateQueries({ queryKey: FILE_SCANS_KEY });
    },
  });
  const reauth = useReauthenticated(t("admin.settings.file_scans.to_release_a_quarantined_file"));
  if (read.data === undefined) {
    return read.error === null ? (
      <p role="status">{t("admin.settings.file_scans.loading")}</p>
    ) : (
      <Problems error={read.error} />
    );
  }
  const failure = release.error instanceof ApiError ? release.error.code : undefined;
  const stale = failure === "not_quarantined" || failure === "scan_changed";
  return (
    <section className={records.panel} aria-labelledby="quarantined-files">
      <h2 id="quarantined-files" className={records.sectionTitle}>
        {t("admin.settings.file_scans.quarantined_files")}
      </h2>
      <p className={records.meta}>{t("admin.settings.file_scans.no_one_can_download_or")}</p>
      {released === undefined ? null : (
        <div aria-live="polite">
          <Note tone="green">
            {t("admin.settings.file_scans.released_was_released_and_will_be", { released })}
          </Note>
        </div>
      )}
      {stale ? (
        <Note tone="amber" alert>
          {failure === "scan_changed"
            ? t("admin.settings.file_scans.the_scanner_found_something_else")
            : t("admin.settings.file_scans.this_file_isn_t_quarantined")}
        </Note>
      ) : failure === "too_large_to_scan" ? (
        <Note tone="amber" alert>
          {t("admin.settings.file_scans.this_file_is_larger_than")}
        </Note>
      ) : failure === "scanning_off" ? (
        <Note tone="amber" alert>
          {t("admin.settings.file_scans.scanning_was_turned_off_on_2")}
        </Note>
      ) : (
        <Problems error={release.error} />
      )}
      {read.data.length === 0 ? (
        <p className={records.meta}>{t("admin.settings.file_scans.no_file_is_quarantined")}</p>
      ) : (
        <ul className={records.meta} aria-label={t("admin.settings.file_scans.quarantined_files")}>
          {read.data.map((item) => (
            <li key={item.sha256}>
              <strong>
                {holders(item).join(", ") || t("admin.settings.file_scans.a_stored_file")}
              </strong>
              {unlisted(item) > 0
                ? ` ${t("admin.settings.file_scans.and_n_other_files", { item: unlisted(item) })}`
                : ""}
              {`: ${t("admin.settings.file_scans.the_scanner_found_signature_quarantined_at", { signature: item.signature, quarantinedAt: when(item.quarantinedAt) })} `}
              <Button
                variant="link"
                isDisabled={release.isPending}
                onPress={() => {
                  setReleased(undefined);
                  release.reset();
                  setReason("");
                  setReasonError(undefined);
                  setChosen(item);
                }}
              >
                {t("admin.settings.file_scans.release_value", {
                  value: holders(item)[0] ?? t("admin.settings.file_scans.this_file"),
                })}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmPanel
        isOpen={chosen !== undefined}
        title={t("admin.settings.file_scans.release_this_file_from_quarantine")}
        confirmLabel={t("admin.settings.file_scans.release_and_scan_again")}
        danger
        busy={release.isPending}
        onCancel={() => {
          setChosen(undefined);
        }}
        onConfirm={() => {
          const item = chosen;
          if (item === undefined) return;
          const trimmed = reason.trim();
          if (trimmed === "") {
            setReasonError(t("admin.settings.file_scans.say_why_this_is_a_false"));
            return;
          }
          // eslint-disable-next-line no-control-regex -- refusing control characters
          if (/[\u0000-\u001f\u007f-\u009f]/u.test(trimmed) || trimmed.length > REASON_MAX) {
            setReasonError(
              t("admin.settings.file_scans.use_one_line_of_at_most", {
                REASON_MAX: REASON_MAX.toLocaleString("en-US"),
              }),
            );
            return;
          }
          setReasonError(undefined);
          void reauth
            .run(async () => {
              await release.mutateAsync(item);
            })
            .catch(() => undefined);
        }}
      >
        <p>
          {t("admin.settings.file_scans.what_will_be_scanned_again_until", {
            what: chosen === undefined ? "" : holders(chosen).join(", "),
            signature: chosen?.signature,
          })}
        </p>
        <Field
          label={t("admin.settings.file_scans.why_is_this_a_false")}
          name="reason"
          value={reason}
          onChange={setReason}
          isRequired
          maxLength={REASON_MAX}
          error={reasonError}
          help={t("admin.settings.file_scans.for_example_the_scanner_s")}
        />
      </ConfirmPanel>
      {reauth.form}
    </section>
  );
}
