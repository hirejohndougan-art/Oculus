/**
 * Deed scans (T-066b, D-130): the files kept with an accession (the signed
 * deed of gift, extra pages, letters with the donor) on the accession's
 * screen, and the "Deed of gift" panel on each item the accession produced.
 *
 * - **On the accession** (`AccessionScans`): the files (name as text only,
 *   size, the type Oculus found in the bytes, when, the virus scan pill),
 *   a Download link for each file the server will send, and a View link for
 *   plain images; "Add scans" uploads several files one after another (a
 *   file larger than the server takes is refused before it is sent);
 *   removing one is asked first, in the page. A scan is optional and
 *   changes neither the accession nor its deed status. Who may do what is
 *   the server's (D-130: `donors.view` to see, `donors.edit` to change);
 *   a refusal is said plainly.
 * - **On an item** (`DeedOfGiftPanel`): the deed status of the accession
 *   that produced it, a link to that accession, and its scans to download.
 *   Shown only to people who work with donors: for anyone else the server
 *   answers 403 and the panel isn't shown at all.
 *
 * These files are staff-only, always: never on a public site, the public
 * API, OAI-PMH or a share (D-130).
 */
import { useEffect, useRef, useState } from "react";
import { FileTrigger } from "react-aria-components";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText, uploadFile } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { ConfirmPanel } from "../records/controls";
import { ScanPill, scanPollMs, servable, sizeText, type ScanState } from "../records/FilesPanel";
import { whenText } from "../records/model";
import records from "../records/Records.module.css";
import { DeedPill } from "./shared";
import type { DeedStatus } from "./model";
import { DEED_STATUSES } from "./model";

export interface AccessionFileEntry {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly mediaType: string;
  readonly createdAt: string;
  readonly scan?: ScanState;
  readonly scanQueued?: boolean;
}

interface FileListReply {
  readonly files: readonly AccessionFileEntry[];
  readonly maxFileBytes: number | null;
}

export interface DeedOfGiftReply {
  readonly accession: {
    readonly id: string;
    readonly deedStatus: string | null;
    readonly files: readonly AccessionFileEntry[];
  } | null;
}

/** Plain images the server shows inline (by the sniffed type, never the name). */
const VIEWABLE = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

export const accessionFilesKey = (id: string) => ["accession", id, "files"] as const;
export const deedOfGiftKey = (recordId: string) => ["record", recordId, "deed-of-gift"] as const;

const fileUrl = (accessionId: string, fileId: string, what: "content" | "view") =>
  `/api/accessions/${encodeURIComponent(accessionId)}/files/${encodeURIComponent(fileId)}/${what}`;

function failureText(error: unknown): string {
  if (!(error instanceof ApiError)) return "It couldn't be uploaded. Try again.";
  switch (error.code) {
    case "payload_too_large":
    case "file_too_large":
      return "It is larger than this server takes.";
    case "too_large_to_scan":
      return "It is larger than the virus scanner accepts.";
    case "quota_exceeded":
      return "Your organization has used all its space for files.";
    case "disk_full":
      return "The server is running out of disk space. Ask whoever runs Oculus.";
    case "empty_file":
      return "The file is empty.";
    case "bad_file_name":
      return "Its name can't be kept: rename it and try again.";
    case "too_many_files":
      return "This accession already has as many files as it can keep.";
    case "not_permitted":
      return "You may look at this accession's scans but not change them.";
    case "files_unavailable":
      return "This server isn't set up to keep files.";
    default:
      return problemText(error);
  }
}

/** The files' table: shared by the accession's screen and an item's panel. */
function ScanTable(props: {
  readonly accessionId: string;
  readonly files: readonly AccessionFileEntry[];
  readonly caption: string;
  readonly onRemove?: (file: AccessionFileEntry) => void;
  readonly busy?: boolean;
}) {
  return (
    <div className={records.tableWrap}>
      <table className={records.table}>
        <caption>{props.caption}</caption>
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Size</th>
            <th scope="col">Type</th>
            <th scope="col">Added</th>
            <th scope="col">Virus scan</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {props.files.map((f) => (
            <tr key={f.id}>
              <td>{f.name}</td>
              <td>{sizeText(f.size)}</td>
              <td>{f.mediaType}</td>
              <td>{whenText(f.createdAt)}</td>
              <td>
                <ScanPill scan={f.scan} />
              </td>
              <td>
                <div className={records.fileActions}>
                  {servable(f) ? (
                    <>
                      <a
                        className={records.downloadLink}
                        href={fileUrl(props.accessionId, f.id, "content")}
                        download
                      >
                        Download {f.name}
                      </a>
                      {VIEWABLE.has(f.mediaType) ? (
                        <a
                          className={records.downloadLink}
                          href={fileUrl(props.accessionId, f.id, "view")}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          View {f.name}
                        </a>
                      ) : null}
                    </>
                  ) : (
                    <span className={records.meta}>
                      {f.scan === "infected"
                        ? "Quarantined: can't be downloaded"
                        : "Download once the scan is done"}
                    </span>
                  )}
                  {props.onRemove === undefined ? null : (
                    <Button
                      variant="link"
                      isDisabled={props.busy === true}
                      onPress={() => {
                        props.onRemove?.(f);
                      }}
                    >
                      Remove {f.name}
                    </Button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The scans kept with an accession, with upload and remove (T-066b). */
export function AccessionScans(props: { readonly accessionId: string }) {
  const { accessionId } = props;
  const queries = useQueryClient();
  const listUrl = `/api/accessions/${encodeURIComponent(accessionId)}/files`;
  const list = useQuery({
    queryKey: accessionFilesKey(accessionId),
    queryFn: () => api<FileListReply>(listUrl),
    refetchOnWindowFocus: false,
  });
  // While scans are due, read again on a timer, marked background (D-098).
  const pollMs = scanPollMs(list.data?.files ?? []);
  const [polls, setPolls] = useState(0);
  useEffect(() => {
    if (pollMs === undefined) return;
    const timer = setTimeout(() => {
      api<FileListReply>(listUrl, { background: true })
        .then((reply) => {
          queries.setQueryData(accessionFilesKey(accessionId), reply);
        })
        .catch(() => undefined)
        .finally(() => {
          setPolls((n) => n + 1);
        });
    }, pollMs);
    return () => {
      clearTimeout(timer);
    };
  }, [pollMs, polls, list.dataUpdatedAt, queries, accessionId, listUrl]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [notice, setNotice] = useState<{ tone: "amber" | "green"; text: string }>();
  const [removing, setRemoving] = useState<AccessionFileEntry>();
  const [removeBusy, setRemoveBusy] = useState(false);
  const cancel = useRef<AbortController | undefined>(undefined);

  async function send(selected: readonly File[]) {
    const max = list.data?.maxFileBytes ?? null;
    setBusy(true);
    setNotice(undefined);
    const problems: string[] = [];
    let added = 0;
    for (const file of selected) {
      if (max !== null && file.size > max) {
        problems.push(`${file.name}: it is larger than this server takes (${sizeText(max)}).`);
        continue;
      }
      if (file.size === 0) {
        problems.push(`${file.name}: the file is empty.`);
        continue;
      }
      const controller = new AbortController();
      cancel.current = controller;
      setStatus(`Uploading ${file.name}…`);
      try {
        await uploadFile(listUrl, file, { signal: controller.signal });
        added++;
      } catch (error) {
        if (error instanceof ApiError && error.code === "cancelled") {
          problems.push(`${file.name}: cancelled.`);
          break;
        }
        problems.push(`${file.name}: ${failureText(error)}`);
      } finally {
        cancel.current = undefined;
      }
    }
    await queries.invalidateQueries({ queryKey: accessionFilesKey(accessionId) });
    setStatus(added > 0 ? `${String(added)} added.` : "");
    if (problems.length > 0) {
      setNotice({ tone: "amber", text: `Not added: ${problems.join(" ")}` });
    }
    setBusy(false);
  }

  async function remove(file: AccessionFileEntry) {
    setRemoveBusy(true);
    try {
      await api(`${listUrl}/${encodeURIComponent(file.id)}`, { method: "DELETE" });
      setNotice({ tone: "green", text: `Removed ${file.name}.` });
      await queries.invalidateQueries({ queryKey: accessionFilesKey(accessionId) });
    } catch (error) {
      setNotice({ tone: "amber", text: `${file.name} wasn't removed. ${failureText(error)}` });
    } finally {
      setRemoveBusy(false);
      setRemoving(undefined);
    }
  }

  const files = list.data?.files ?? [];
  return (
    <section className={records.panel} aria-labelledby="deed-scans-title">
      <h2 id="deed-scans-title" className={records.sectionTitle}>
        Deed of gift and other scans
      </h2>
      <p className={records.meta}>
        The signed deed, extra pages and letters with the donor. A scan is optional. These files are
        for staff only and are never shown on the public sites.
      </p>
      <div className={records.actions}>
        <FileTrigger
          allowsMultiple
          onSelect={(selected) => {
            if (selected === null || busy) return;
            void send([...selected]);
          }}
        >
          <Button variant="secondary" isDisabled={busy}>
            Add scans
          </Button>
        </FileTrigger>
        {busy ? (
          <Button
            variant="secondary"
            onPress={() => {
              cancel.current?.abort();
            }}
          >
            Cancel upload
          </Button>
        ) : null}
      </div>
      <p role="status" className={records.meta}>
        {status}
      </p>
      {notice === undefined ? null : (
        <Note tone={notice.tone} alert={notice.tone === "amber"}>
          {notice.text}
        </Note>
      )}
      <ConfirmPanel
        isOpen={removing !== undefined}
        title={`Remove ${removing?.name ?? "this scan"}?`}
        confirmLabel="Remove the scan"
        danger
        busy={removeBusy}
        onCancel={() => {
          setRemoving(undefined);
        }}
        onConfirm={() => {
          if (removing !== undefined) void remove(removing);
        }}
      >
        <p>
          It is taken off this accession. The deed status doesn&rsquo;t change. Its copy on the
          server is deleted once nothing uses it.
        </p>
      </ConfirmPanel>
      {list.isPending ? (
        <p role="status">Loading the scans…</p>
      ) : list.isError ? (
        <Note tone="amber" alert>
          The scans couldn&rsquo;t be loaded. {problemText(list.error)}
        </Note>
      ) : files.length === 0 ? (
        <p className={records.empty}>No scans yet.</p>
      ) : (
        <>
          {files.some((f) => f.scan === "not_scanned") ? (
            <Note tone="amber">
              These files have not been scanned for viruses: this server has no virus scanner set
              up. Open them only if you trust where they came from.
            </Note>
          ) : null}
          <ScanTable
            accessionId={accessionId}
            files={files}
            caption="Scans kept with this accession"
            busy={busy || removeBusy}
            onRemove={(f) => {
              setNotice(undefined);
              setRemoving(f);
            }}
          />
        </>
      )}
    </section>
  );
}

const isDeedStatus = (value: string | null): value is DeedStatus =>
  value !== null && (DEED_STATUSES as readonly string[]).includes(value);

/**
 * The item's "Deed of gift" panel (T-066b): the deed of the accession that
 * produced the record. Nothing at all for people the server refuses (403:
 * they don't work with donors) or when it can't be read.
 */
export function DeedOfGiftPanel(props: { readonly recordId: string; readonly siteId: string }) {
  const read = useQuery({
    queryKey: deedOfGiftKey(props.recordId),
    queryFn: () =>
      api<DeedOfGiftReply>(`/api/records/${encodeURIComponent(props.recordId)}/deed-of-gift`, {
        site: props.siteId,
      }),
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (read.data === undefined) return null;
  const accession = read.data.accession;
  return (
    <section className={records.panel} aria-labelledby="deed-of-gift-title">
      <h2 id="deed-of-gift-title" className={records.sectionTitle}>
        Deed of gift
      </h2>
      {accession === null ? (
        <p className={records.meta}>
          No accession names this record, so there is no deed of gift for it here.
        </p>
      ) : (
        <>
          <p className={records.meta}>
            {isDeedStatus(accession.deedStatus) ? (
              <>
                Deed: <DeedPill status={accession.deedStatus} />{" "}
              </>
            ) : (
              "No deed status is recorded. "
            )}
            <TextLink href={`/intake/accessions/${accession.id}`}>Open the accession</TextLink>
          </p>
          {accession.files.length === 0 ? (
            <p className={records.empty}>No scan of the deed is kept.</p>
          ) : (
            <ScanTable
              accessionId={accession.id}
              files={accession.files}
              caption="Scans kept with the accession"
            />
          )}
        </>
      )}
    </section>
  );
}
