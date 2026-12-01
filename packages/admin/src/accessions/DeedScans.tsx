/**
 * Deed scans (T-066b, D-130, on T-073b's screens): the files kept with an
 * accession (the signed deed of gift, extra pages, letters with the donor)
 * on the accession's deed screen, and the "Deed of gift" panel on each item
 * the accession produced.
 *
 * - **On the accession's deed** (`AccessionScans`, in `DeedScreen`): the
 *   files (name as text only, size, the type Oculus found in the bytes,
 *   when, the virus scan pill), a Download link for each file the server
 *   will send and a View link for plain images; "Add files" uploads several
 *   one after another with no If-Match or site header (a file larger than
 *   the server takes, or an empty one, is refused before it is sent);
 *   removing one is asked first, in the page. A scan is optional and
 *   changes neither the accession nor its deed status. Who may do what is
 *   the server's (D-130: `donors.view` to see, `donors.edit` to change);
 *   a refusal is said plainly.
 * - **On an item** (`DeedOfGiftPanel`, in the record editor): the deed
 *   status of the accession that produced it, a link to that accession's
 *   deed, and its scans to download. Shown only to people who work with
 *   donors: for anyone else the server answers 403 and the panel isn't
 *   rendered at all, so the screen doesn't even say there is a deed.
 *
 * These files are staff-only, always: never on a public site, the public
 * API, OAI-PMH or a share (D-130).
 */
import { useEffect, useRef, useState } from "react";
import { FileTrigger } from "react-aria-components";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, problemText, uploadFile } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { ConfirmPanel } from "../records/controls";
import { ScanPill, scanPollMs, servable, sizeText } from "../records/FilesPanel";
import { whenText } from "../records/model";
import styles from "../records/Records.module.css";
import { DeedPill } from "./AccessionList";
import { dayText, type AccessionFileEntry } from "./model";
import {
  accessionFileUrl,
  accessionFilesKey,
  accessionFilesPath,
  deedOfGiftKey,
  listAccessionFiles,
  readDeedOfGift,
  removeAccessionFile,
} from "./queries";

/** Plain images the server shows inline (by the sniffed type, never the name). */
const VIEWABLE = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

/** What stands in for the links of a file the server won't send. */
function withheldText(file: AccessionFileEntry): string {
  if (file.scan === "infected") return "Quarantined: can't be downloaded";
  if (file.scan === "failed") return "Download once a scan succeeds";
  return "Download once the scan is done";
}

function uploadFailure(error: unknown): string {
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
      return "Your role doesn't include adding files to accessions.";
    case "files_unavailable":
      return "This server isn't set up to keep files.";
    default:
      return problemText(error);
  }
}

/** The files' table: shared by the accession's deed screen and an item's panel. */
function ScanTable(props: {
  readonly accessionId: string;
  readonly files: readonly AccessionFileEntry[];
  readonly caption: string;
  readonly onRemove?: (file: AccessionFileEntry) => void;
  readonly busy?: boolean;
}) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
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
              {/* A file's name is the uploader's text: shown as text, never as markup or a path. */}
              <td>{f.name}</td>
              <td>{sizeText(f.size)}</td>
              <td>{f.mediaType}</td>
              <td>{whenText(f.createdAt)}</td>
              <td>
                <ScanPill scan={f.scan} />
              </td>
              <td>
                <div className={styles.fileActions}>
                  {servable(f) ? (
                    <>
                      <a
                        className={styles.downloadLink}
                        href={accessionFileUrl(props.accessionId, f.id, "content")}
                        download
                      >
                        Download {f.name}
                      </a>
                      {VIEWABLE.has(f.mediaType) ? (
                        <a
                          className={styles.downloadLink}
                          href={accessionFileUrl(props.accessionId, f.id, "view")}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          View {f.name} (opens in a new tab)
                        </a>
                      ) : null}
                    </>
                  ) : (
                    <span className={styles.meta}>{withheldText(f)}</span>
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

/** The files kept with an accession, with upload and remove (T-066a's routes). */
export function AccessionScans(props: { readonly accessionId: string }) {
  const { accessionId } = props;
  const queries = useQueryClient();
  const list = useQuery({
    queryKey: accessionFilesKey(accessionId),
    queryFn: () => listAccessionFiles(accessionId),
    refetchOnWindowFocus: false,
  });
  // While scans are due, read again on a timer, marked background (D-098).
  const pollMs = scanPollMs(list.data?.files ?? []);
  const [polls, setPolls] = useState(0);
  useEffect(() => {
    if (pollMs === undefined) return;
    const timer = setTimeout(() => {
      listAccessionFiles(accessionId, { background: true })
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
  }, [pollMs, polls, list.dataUpdatedAt, queries, accessionId]);

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [notice, setNotice] = useState<{ tone: "amber" | "green"; text: string }>();
  const [removing, setRemoving] = useState<AccessionFileEntry>();
  const [removeBusy, setRemoveBusy] = useState(false);
  const cancel = useRef<AbortController | undefined>(undefined);
  // Leaving the screen stops an upload on its way.
  useEffect(
    () => () => {
      cancel.current?.abort();
    },
    [],
  );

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
        // No If-Match and no site: the accession itself doesn't change, and
        // it belongs to the organization (D-130).
        await uploadFile(accessionFilesPath(accessionId), file, { signal: controller.signal });
        added++;
      } catch (error) {
        if (error instanceof ApiError && error.code === "cancelled") {
          problems.push(`${file.name}: cancelled.`);
          break;
        }
        problems.push(`${file.name}: ${uploadFailure(error)}`);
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
      await removeAccessionFile(accessionId, file.id);
      setStatus("");
      setNotice({ tone: "green", text: `Removed ${file.name}.` });
      await queries.invalidateQueries({ queryKey: accessionFilesKey(accessionId) });
    } catch (error) {
      setNotice({
        tone: "amber",
        text: `${file.name} wasn't removed. ${
          error instanceof ApiError && error.status === 403
            ? "Your role doesn't include removing files from accessions."
            : problemText(error)
        }`,
      });
    } finally {
      setRemoveBusy(false);
      setRemoving(undefined);
    }
  }

  const files = list.data?.files ?? [];
  return (
    <section className={styles.panel} aria-labelledby="deed-files-title">
      <h2 id="deed-files-title" className={styles.sectionTitle}>
        Signed deed and other papers
      </h2>
      <p className={styles.meta}>
        The scanned deed, extra pages or letters kept with this accession. A scan is optional. Staff
        only: these files are never shown on the public sites.
      </p>
      <div className={styles.actions}>
        <FileTrigger
          allowsMultiple
          onSelect={(selected) => {
            if (selected === null || busy) return;
            void send([...selected]);
          }}
        >
          <Button variant="secondary" isDisabled={busy}>
            Add files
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
      <p role="status" className={styles.meta}>
        {status}
      </p>
      <div aria-live="polite">
        {notice === undefined ? null : (
          <Note tone={notice.tone} alert={notice.tone === "amber"}>
            {notice.text}
          </Note>
        )}
      </div>
      <ConfirmPanel
        isOpen={removing !== undefined}
        title={`Remove ${removing?.name ?? "this file"}?`}
        confirmLabel="Remove the file"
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
        <p role="status">Loading the files…</p>
      ) : list.isError ? (
        <Note tone="amber">The files couldn&apos;t be loaded. {problemText(list.error)}</Note>
      ) : files.length === 0 ? (
        <p className={styles.empty}>No files yet.</p>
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
            caption="Files on this accession"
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

/**
 * The item's "Deed of gift" panel (T-066b): the deed of the accession that
 * produced the record. Nothing at all for people the server refuses (403:
 * they don't work with donors) or when it can't be read.
 */
export function DeedOfGiftPanel(props: { readonly recordId: string; readonly siteId: string }) {
  const read = useQuery({
    queryKey: deedOfGiftKey(props.recordId),
    queryFn: () => readDeedOfGift(props.recordId, props.siteId),
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (read.data === undefined) return null;
  const accession = read.data.accession;
  return (
    <section className={styles.panel} aria-labelledby="deed-of-gift-title">
      <h2 id="deed-of-gift-title" className={styles.sectionTitle}>
        Deed of gift
      </h2>
      {accession === null ? (
        <p className={styles.meta}>
          No accession names this record, so there is no deed of gift for it here.
        </p>
      ) : (
        <>
          <p className={styles.meta}>
            {accession.deedStatus === null ? (
              "No deed status is recorded. "
            ) : (
              <>
                <DeedPill status={accession.deedStatus} />{" "}
              </>
            )}
            {typeof accession.signing?.signedOn === "string"
              ? `Signed on ${dayText(accession.signing.signedOn)}. `
              : ""}
            <TextLink href={`/accessions/${accession.id}/deed`}>
              Open the accession&rsquo;s deed
            </TextLink>
          </p>
          <p className={styles.meta}>Staff only: never shown on the public sites.</p>
          {accession.files.length === 0 ? (
            <p className={styles.empty}>No scan of the deed is kept.</p>
          ) : (
            <ScanTable
              accessionId={accession.id}
              files={accession.files}
              caption="Files kept with the accession"
            />
          )}
        </>
      )}
    </section>
  );
}
