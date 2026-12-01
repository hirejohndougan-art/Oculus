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
        ? `${d.name} (a deed scan)`
        : `${d.name} (deed scan, accession ${d.accessionNumber})`,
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

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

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
  const reauth = useReauthenticated("To scan every file again");
  if (read.data === undefined) {
    return read.error === null ? <p role="status">Loading…</p> : <Problems error={read.error} />;
  }
  const { scanning, counts } = read.data;
  if (scanning && counts.infected > 0 && !quarantineShown) setQuarantineShown(true);
  return (
    <>
      <section className={records.panel} aria-labelledby="virus-scanning">
        <h2 id="virus-scanning" className={records.sectionTitle}>
          Virus scanning
        </h2>
        {scanning ? (
          <>
            <Note tone="green">
              Scanning is on. Every uploaded file is scanned for viruses before anyone can download
              or open it.
            </Note>
            <ul className={records.meta}>
              <li>{plural(counts.clean, "file is clean", "files are clean")}</li>
              {counts.rescanning > 0 ? (
                <li>
                  {plural(
                    counts.rescanning,
                    "clean file is waiting to be scanned again (it can still be opened)",
                    "clean files are waiting to be scanned again (they can still be opened)",
                  )}
                </li>
              ) : null}
              <li>
                {plural(
                  counts.pending,
                  "new file is waiting for its scan",
                  "new files are waiting for their scan",
                )}
              </li>
              {counts.unscanned > 0 ? (
                <li>
                  {plural(
                    counts.unscanned,
                    "file from before scanning was turned on isn't scanned yet (it can still be opened)",
                    "files from before scanning was turned on aren't scanned yet (they can still be opened)",
                  )}
                </li>
              ) : null}
              <li>
                {plural(
                  counts.failed,
                  "file couldn't be scanned yet (tried again later)",
                  "files couldn't be scanned yet (tried again later)",
                )}
              </li>
              {counts.tooLargeToScan > 0 ? (
                <li>
                  {plural(
                    counts.tooLargeToScan,
                    "file is too large to scan: it can still be opened, but it hasn't been scanned for viruses (added before scanning was turned on or before the scanner's limit was lowered)",
                    "files are too large to scan: they can still be opened, but they haven't been scanned for viruses (added before scanning was turned on or before the scanner's limit was lowered)",
                  )}
                </li>
              ) : null}
              {counts.failedTooLarge > 0 ? (
                <li>
                  {plural(
                    counts.failedTooLarge,
                    "new file was too large for the scanner and can't be opened (not tried again until the scanner's limit is raised and every file is scanned again)",
                    "new files were too large for the scanner and can't be opened (not tried again until the scanner's limit is raised and every file is scanned again)",
                  )}
                </li>
              ) : null}
              <li>
                {plural(
                  counts.infected,
                  "file holds a virus and is quarantined",
                  "files hold a virus and are quarantined",
                )}
              </li>
            </ul>
            <p className={records.meta}>
              After the scanner&rsquo;s virus signatures are updated, scan every file again.
              Quarantined files stay quarantined.
            </p>
            {queued === undefined ? null : (
              <div aria-live="polite">
                <Note tone="green">{plural(queued, "file", "files")} will be scanned again.</Note>
              </div>
            )}
            {rescan.error instanceof ApiError && rescan.error.code === "scanning_off" ? (
              <Note tone="amber" alert>
                Scanning was turned off on the server. Reload this page.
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
                Scan every file again
              </Button>
            </div>
            <ConfirmPanel
              isOpen={confirming}
              title="Scan every file again?"
              confirmLabel="Scan them again"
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
              <p>
                Every file of this organization is scanned again, a few at a time. Clean files can
                still be downloaded and opened while they wait. A file now found to hold a virus is
                quarantined, and no one can open it after that. Files that couldn&rsquo;t be scanned
                are tried again now.
              </p>
            </ConfirmPanel>
          </>
        ) : (
          <Note tone="amber">
            Scanning is off: uploaded files are not scanned for viruses. Whoever runs Oculus can
            turn it on by installing ClamAV and setting OCULUS_CLAMD_SOCKET (or OCULUS_CLAMD_HOST).
            {counts.infected > 0
              ? ` ${plural(counts.infected, "file found infected earlier stays", "files found infected earlier stay")} quarantined.`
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
  new Date(iso).toLocaleString("en-US", {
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
      setReleased(holders(item)[0] ?? "The file");
      setChosen(undefined);
      setReason("");
    },
    onSettled: async () => {
      await queries.invalidateQueries({ queryKey: FILE_SCANS_KEY });
    },
  });
  const reauth = useReauthenticated("To release a quarantined file");
  if (read.data === undefined) {
    return read.error === null ? <p role="status">Loading…</p> : <Problems error={read.error} />;
  }
  const failure = release.error instanceof ApiError ? release.error.code : undefined;
  const stale = failure === "not_quarantined" || failure === "scan_changed";
  return (
    <section className={records.panel} aria-labelledby="quarantined-files">
      <h2 id="quarantined-files" className={records.sectionTitle}>
        Quarantined files
      </h2>
      <p className={records.meta}>
        No one can download or open these files. If the scanner flagged one by mistake (a false
        positive), you can release it: it is scanned again, and can be opened only if that scan
        finds it clean. Ask whoever runs the scanner to update its signatures first, or it will find
        the same thing again.
      </p>
      {released === undefined ? null : (
        <div aria-live="polite">
          <Note tone="green">
            {released} was released and will be scanned again. It can be opened once the scan finds
            it clean.
          </Note>
        </div>
      )}
      {stale ? (
        <Note tone="amber" alert>
          {failure === "scan_changed"
            ? "The scanner found something else in this file since this page was loaded. Look at it again before releasing it."
            : "This file isn't quarantined any more."}
        </Note>
      ) : failure === "too_large_to_scan" ? (
        <Note tone="amber" alert>
          This file is larger than the virus scanner takes, so it couldn&rsquo;t be scanned again.
          It stays quarantined.
        </Note>
      ) : failure === "scanning_off" ? (
        <Note tone="amber" alert>
          Scanning was turned off on the server, so the file can&rsquo;t be scanned again. Reload
          this page.
        </Note>
      ) : (
        <Problems error={release.error} />
      )}
      {read.data.length === 0 ? (
        <p className={records.meta}>No file is quarantined.</p>
      ) : (
        <ul className={records.meta} aria-label="Quarantined files">
          {read.data.map((item) => (
            <li key={item.sha256}>
              <strong>{holders(item).join(", ") || "A stored file"}</strong>
              {unlisted(item) > 0
                ? ` and ${plural(unlisted(item), "other file", "other files")}`
                : ""}
              {`: the scanner found ${item.signature}, ${when(item.quarantinedAt)}. `}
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
                {`Release ${holders(item)[0] ?? "this file"}…`}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmPanel
        isOpen={chosen !== undefined}
        title="Release this file from quarantine?"
        confirmLabel="Release and scan again"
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
            setReasonError("Say why this is a false positive.");
            return;
          }
          // eslint-disable-next-line no-control-regex -- refusing control characters
          if (/[\u0000-\u001f\u007f-\u009f]/u.test(trimmed) || trimmed.length > REASON_MAX) {
            setReasonError(
              `Use one line of at most ${REASON_MAX.toLocaleString("en-US")} characters.`,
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
          {chosen === undefined ? "" : holders(chosen).join(", ")} will be scanned again. Until that
          scan finds it clean, no one can open it; if the scanner still finds {chosen?.signature},
          it is quarantined again. Your name and reason are recorded with the file&rsquo;s scan
          results.
        </p>
        <Field
          label="Why is this a false positive?"
          name="reason"
          value={reason}
          onChange={setReason}
          isRequired
          maxLength={REASON_MAX}
          error={reasonError}
          help="For example: the scanner's vendor confirmed it, or the file was checked another way."
        />
      </ConfirmPanel>
      {reauth.form}
    </section>
  );
}
