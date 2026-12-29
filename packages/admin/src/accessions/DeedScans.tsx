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
import { t } from "../i18n";

/** Plain images the server shows inline (by the sniffed type, never the name). */
const VIEWABLE = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

/** What stands in for the links of a file the server won't send. */
function withheldText(file: AccessionFileEntry): string {
  if (file.scan === "infected")
    return t("admin.accessions.deed_scans.quarantined_can_t_be_downloaded");
  if (file.scan === "failed") return t("admin.accessions.deed_scans.download_once_a_scan_succeeds");
  return t("admin.accessions.deed_scans.download_once_the_scan_is_done");
}

function uploadFailure(error: unknown): string {
  if (!(error instanceof ApiError))
    return t("admin.accessions.deed_scans.it_couldn_t_be_uploaded_try");
  switch (error.code) {
    case "payload_too_large":
    case "file_too_large":
      return t("admin.accessions.deed_scans.it_is_larger_than_this_server");
    case "too_large_to_scan":
      return t("admin.accessions.deed_scans.it_is_larger_than_the_virus");
    case "quota_exceeded":
      return t("admin.accessions.deed_scans.your_organization_has_used_all_its");
    case "disk_full":
      return t("admin.accessions.deed_scans.the_server_is_running_out_of");
    case "empty_file":
      return t("admin.accessions.deed_scans.the_file_is_empty");
    case "bad_file_name":
      return t("admin.accessions.deed_scans.its_name_can_t_be_kept");
    case "too_many_files":
      return t("admin.accessions.deed_scans.this_accession_already_has_as_many");
    case "not_permitted":
      return t("admin.accessions.deed_scans.your_role_doesn_t_include_adding");
    case "files_unavailable":
      return t("admin.accessions.deed_scans.this_server_isn_t_set_up");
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
            <th scope="col">{t("admin.accessions.deed_scans.name")}</th>
            <th scope="col">{t("admin.accessions.deed_scans.size")}</th>
            <th scope="col">{t("admin.accessions.deed_scans.type")}</th>
            <th scope="col">{t("admin.accessions.deed_scans.added")}</th>
            <th scope="col">{t("admin.accessions.deed_scans.virus_scan")}</th>
            <th scope="col">{t("admin.accessions.deed_scans.actions")}</th>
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
                        {t("admin.accessions.deed_scans.download_name", { name: f.name })}
                      </a>
                      {VIEWABLE.has(f.mediaType) ? (
                        <a
                          className={styles.downloadLink}
                          href={accessionFileUrl(props.accessionId, f.id, "view")}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {t("admin.accessions.deed_scans.view_name_opens_in_a_new", {
                            name: f.name,
                          })}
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
                      {t("admin.accessions.deed_scans.remove_name", { name: f.name })}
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
    for (const [i, file] of selected.entries()) {
      if (max !== null && file.size > max) {
        problems.push(
          t("admin.accessions.deed_scans.file_it_is_larger_than_this", {
            file: file.name,
            max: sizeText(max),
          }),
        );
        continue;
      }
      if (file.size === 0) {
        problems.push(t("admin.accessions.deed_scans.file_the_file_is_empty", { file: file.name }));
        continue;
      }
      const controller = new AbortController();
      cancel.current = controller;
      setStatus(t("admin.accessions.deed_scans.uploading_file", { file: file.name }));
      try {
        // No If-Match and no site: the accession itself doesn't change, and
        // it belongs to the organization (D-130).
        await uploadFile(accessionFilesPath(accessionId), file, { signal: controller.signal });
        added++;
      } catch (error) {
        if (error instanceof ApiError && error.code === "cancelled") {
          // Those after it aren't sent either: each is named, so none is thought added (S-1739).
          for (const { name } of selected.slice(i)) {
            problems.push(t("admin.accessions.deed_scans.file_cancelled", { file: name }));
          }
          break;
        }
        problems.push(`${file.name}: ${uploadFailure(error)}`);
      } finally {
        cancel.current = undefined;
      }
    }
    await queries.invalidateQueries({ queryKey: accessionFilesKey(accessionId) });
    setStatus(added > 0 ? t("admin.accessions.deed_scans.added_added", { added }) : "");
    if (problems.length > 0) {
      setNotice({
        tone: "amber",
        text: t("admin.accessions.deed_scans.not_added_problem", { problem: problems.join(" ") }),
      });
    }
    setBusy(false);
  }

  async function remove(file: AccessionFileEntry) {
    setRemoveBusy(true);
    try {
      await removeAccessionFile(accessionId, file.id);
      setStatus("");
      setNotice({
        tone: "green",
        text: t("admin.accessions.deed_scans.removed_file", { file: file.name }),
      });
      await queries.invalidateQueries({ queryKey: accessionFilesKey(accessionId) });
    } catch (error) {
      setNotice({
        tone: "amber",
        text: t("admin.accessions.deed_scans.file_wasn_t_removed_what", {
          file: file.name,
          what:
            error instanceof ApiError && error.status === 403
              ? t("admin.accessions.deed_scans.your_role_doesn_t_include_removing")
              : problemText(error),
        }),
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
        {t("admin.accessions.deed_scans.signed_deed_and_other_papers")}
      </h2>
      <p className={styles.meta}>{t("admin.accessions.deed_scans.the_scanned_deed_extra_pages")}</p>
      <div className={styles.actions}>
        <FileTrigger
          allowsMultiple
          onSelect={(selected) => {
            if (selected === null || busy) return;
            void send([...selected]);
          }}
        >
          <Button variant="secondary" isDisabled={busy}>
            {t("admin.accessions.deed_scans.add_files")}
          </Button>
        </FileTrigger>
        {busy ? (
          <Button
            variant="secondary"
            onPress={() => {
              cancel.current?.abort();
            }}
          >
            {t("admin.accessions.deed_scans.cancel_upload")}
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
        title={t("admin.accessions.deed_scans.remove_removing", {
          removing: removing?.name ?? t("admin.accessions.deed_scans.this_file"),
        })}
        confirmLabel={t("admin.accessions.deed_scans.remove_the_file")}
        danger
        busy={removeBusy}
        onCancel={() => {
          setRemoving(undefined);
        }}
        onConfirm={() => {
          if (removing !== undefined) void remove(removing);
        }}
      >
        <p>{t("admin.accessions.deed_scans.it_is_taken_off_this")}</p>
      </ConfirmPanel>
      {list.isPending ? (
        <p role="status">{t("admin.accessions.deed_scans.loading_the_files")}</p>
      ) : list.isError ? (
        <Note tone="amber">
          {t("admin.accessions.deed_scans.the_files_couldn_t_be_loaded", {
            problem: problemText(list.error),
          })}
        </Note>
      ) : files.length === 0 ? (
        <p className={styles.empty}>{t("admin.accessions.deed_scans.no_files_yet")}</p>
      ) : (
        <>
          {files.some((f) => f.scan === "not_scanned") ? (
            <Note tone="amber">{t("admin.accessions.deed_scans.these_files_have_not_been")}</Note>
          ) : null}
          <ScanTable
            accessionId={accessionId}
            files={files}
            caption={t("admin.accessions.deed_scans.files_on_this_accession")}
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
        {t("admin.accessions.deed_scans.deed_of_gift")}
      </h2>
      {accession === null ? (
        <p className={styles.meta}>
          {t("admin.accessions.deed_scans.no_accession_names_this_record")}
        </p>
      ) : (
        <>
          <p className={styles.meta}>
            {accession.deedStatus === null ? (
              t("admin.accessions.deed_scans.no_deed_status_is_recorded")
            ) : (
              <>
                <DeedPill status={accession.deedStatus} />{" "}
              </>
            )}
            {typeof accession.signing?.signedOn === "string"
              ? `${t("admin.accessions.deed_scans.signed_on_signed_on", { signedOn: dayText(accession.signing.signedOn) })} `
              : ""}
            <TextLink href={`/accessions/${accession.id}/deed`}>
              {t("admin.accessions.deed_scans.open_the_accession_s_deed")}
            </TextLink>
          </p>
          <p className={styles.meta}>
            {t("admin.accessions.deed_scans.staff_only_never_shown_on")}
          </p>
          {accession.files.length === 0 ? (
            <p className={styles.empty}>{t("admin.accessions.deed_scans.no_scan_of_the_deed")}</p>
          ) : (
            <ScanTable
              accessionId={accession.id}
              files={accession.files}
              caption={t("admin.accessions.deed_scans.files_kept_with_the_accession")}
            />
          )}
        </>
      )}
    </section>
  );
}
