/**
 * Deeds of gift (mockup Deeds, T-073b): every accession loaded with its
 * deed's status, those still waiting first; and one accession's deed
 * (`/accessions/:id/deed`): its status, the scanned deed and other files
 * (T-066a: add, download, remove) and the history of its status (T-066c).
 * The status itself is changed on the accession's form.
 */
import { useState } from "react";
import { FileTrigger } from "react-aria-components";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { ApiError, problemText, uploadFile } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import { ConfirmPanel } from "../records/controls";
import { ScanPill, servable, sizeText } from "../records/FilesPanel";
import { whenText } from "../records/model";
import styles from "../records/Records.module.css";
import { DONOR_ONLY, DeedPill, useAccessionRows } from "./AccessionList";
import { DEED_LABELS, dayText, deedHolds, type AccessionFileEntry } from "./model";
import {
  accessionFileUrl,
  accessionFilesKey,
  accessionFilesPath,
  deedHistoryKey,
  listAccessionFiles,
  readDeedHistory,
  removeAccessionFile,
  useAccession,
} from "./queries";

export function Deeds() {
  const { pages, rows, failed, more } = useAccessionRows();
  const waiting = rows.filter((r) => deedHolds(r.accession.deedStatus));
  const sorted = [...waiting, ...rows.filter((r) => !deedHolds(r.accession.deedStatus))];
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>Deeds of gift</h1>
          <p className={frame.lead}>
            The legal record that a donor gave the materials. Attach the signed copy to the
            accession when it comes back.
          </p>
        </div>
        <TextLink href="/accessions/new">Log an accession</TextLink>
      </div>
      {pages.data === undefined ? (
        (failed ?? <p role="status">Loading…</p>)
      ) : (
        <>
          {waiting.length === 0 ? null : (
            <Note tone="amber">
              {waiting.length === 1
                ? "1 accession is missing a signed deed."
                : `${String(waiting.length)} accessions are missing a signed deed.`}{" "}
              Until one is on file, their items can be cataloged but are held back from the public
              site.
            </Note>
          )}
          {sorted.length === 0 ? (
            <p className={styles.empty}>No accessions yet.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <caption>Deeds, those still waiting first</caption>
                <thead>
                  <tr>
                    <th scope="col">Accession</th>
                    <th scope="col">Donor</th>
                    <th scope="col">Deed status</th>
                    <th scope="col">Signed on</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map(({ accession }) => (
                    <tr key={accession.id}>
                      <td>
                        <TextLink href={`/accessions/${accession.id}/deed`}>
                          {accession.number.value}
                        </TextLink>
                      </td>
                      <td>{accession.sourceAgent.label}</td>
                      <td>
                        <DeedPill status={accession.deedStatus} />
                      </td>
                      <td>{dayText(accession.deedSignedOn)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {failed}
        </>
      )}
      {more}
    </>
  );
}

function uploadFailure(error: unknown): string {
  if (!(error instanceof ApiError)) return "It couldn't be uploaded. Try again.";
  switch (error.code) {
    case "payload_too_large":
    case "too_large_to_scan":
      return "It is larger than this server takes.";
    case "quota_exceeded":
      return "Your organization has used all its space for files.";
    case "empty_file":
      return "The file is empty.";
    case "not_permitted":
      return "Your role doesn't include adding files to accessions.";
    case "files_unavailable":
      return "This server isn't set up to keep files.";
    default:
      return problemText(error);
  }
}

/** `/accessions/:accessionId/deed`. */
export function DeedScreen() {
  const { accessionId = "" } = useParams();
  const queries = useQueryClient();
  const reply = useAccession(accessionId);
  const files = useQuery({
    queryKey: accessionFilesKey(accessionId),
    queryFn: () => listAccessionFiles(accessionId),
    enabled: reply.data !== undefined,
  });
  const history = useQuery({
    queryKey: deedHistoryKey(accessionId),
    queryFn: () => readDeedHistory(accessionId),
    enabled: reply.data !== undefined,
  });
  const [notice, setNotice] = useState<{ tone: "green" | "amber"; text: string }>();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<AccessionFileEntry>();

  if (reply.error !== null) {
    const missing = reply.error instanceof ApiError && reply.error.status === 404;
    const refused = reply.error instanceof ApiError && reply.error.status === 403;
    return (
      <>
        <TextLink href="/deeds">← Deeds of gift</TextLink>
        <h1 className={frame.pageTitle}>{missing ? "No such accession" : "Deed of gift"}</h1>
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
  const { accession } = reply.data;

  async function send(selected: File[]) {
    setBusy(true);
    setNotice(undefined);
    const added: string[] = [];
    try {
      for (const file of selected) {
        try {
          await uploadFile(accessionFilesPath(accessionId), file, {});
          added.push(file.name);
        } catch (error) {
          setNotice({ tone: "amber", text: `${file.name} wasn't added. ${uploadFailure(error)}` });
          return;
        }
      }
      setNotice({ tone: "green", text: `Added ${added.join(", ")}.` });
    } finally {
      setBusy(false);
      await queries.invalidateQueries({ queryKey: accessionFilesKey(accessionId) });
    }
  }

  async function remove(file: AccessionFileEntry) {
    setBusy(true);
    try {
      await removeAccessionFile(accessionId, file.id);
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
      setBusy(false);
      setRemoving(undefined);
    }
  }

  const list = files.data?.files ?? [];
  const events = history.data?.events ?? [];
  return (
    <>
      <div className={styles.header}>
        <div>
          <TextLink href="/deeds">← Deeds of gift</TextLink>
          <h1 className={frame.pageTitle}>Deed of gift for {accession.number.value}</h1>
          <p className={styles.meta}>
            {accession.sourceAgent.label} · <DeedPill status={accession.deedStatus} />
            {accession.deedSignedOn === undefined
              ? ""
              : ` · Signed on ${dayText(accession.deedSignedOn)}`}
          </p>
        </div>
        <TextLink href={`/accessions/${accession.id}`}>Change the deed status</TextLink>
      </div>
      {deedHolds(accession.deedStatus) ? (
        <Note tone="amber">
          Until the deed is signed, the records cataloged from this accession are held back from
          the public site.
        </Note>
      ) : null}

      <section className={styles.panel} aria-labelledby="deed-files-title">
        <h2 id="deed-files-title" className={styles.sectionTitle}>
          Signed deed and other papers
        </h2>
        <p className={styles.meta}>
          The scanned deed, extra pages or letters kept with this accession. Staff only.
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
        </div>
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
          busy={busy}
          onCancel={() => {
            setRemoving(undefined);
          }}
          onConfirm={() => {
            if (removing !== undefined) void remove(removing);
          }}
        >
          <p>It is taken off this accession.</p>
        </ConfirmPanel>
        {files.isPending ? (
          <p role="status">Loading the files…</p>
        ) : files.isError ? (
          <Note tone="amber">The files couldn&apos;t be loaded. {problemText(files.error)}</Note>
        ) : list.length === 0 ? (
          <p className={styles.empty}>No files yet.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>Files on this accession</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Size</th>
                  <th scope="col">Added</th>
                  <th scope="col">Virus scan</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map((f) => (
                  <tr key={f.id}>
                    <td>{f.name}</td>
                    <td>{sizeText(f.size)}</td>
                    <td>{whenText(f.createdAt)}</td>
                    <td>
                      <ScanPill scan={f.scan} />
                    </td>
                    <td>
                      <div className={styles.fileActions}>
                        {servable(f) ? (
                          <a
                            className={styles.downloadLink}
                            href={accessionFileUrl(accessionId, f.id, "content")}
                            download
                          >
                            Download {f.name}
                          </a>
                        ) : null}
                        <Button
                          variant="link"
                          isDisabled={busy}
                          onPress={() => {
                            setNotice(undefined);
                            setRemoving(f);
                          }}
                        >
                          Remove {f.name}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={styles.panel} aria-labelledby="deed-history-title">
        <h2 id="deed-history-title" className={styles.sectionTitle}>
          History of the deed
        </h2>
        {history.isPending ? (
          <p role="status">Loading the history…</p>
        ) : history.isError ? (
          <Note tone="amber">
            The history couldn&apos;t be loaded. {problemText(history.error)}
          </Note>
        ) : events.length === 0 ? (
          <p className={styles.empty}>No changes recorded.</p>
        ) : (
          <ol>
            {events.map((e) => (
              <li key={e.accessionVersion}>
                {e.fromStatus === null
                  ? `Logged as ${DEED_LABELS[e.toStatus] ?? e.toStatus}`
                  : `${DEED_LABELS[e.fromStatus] ?? e.fromStatus} → ${DEED_LABELS[e.toStatus] ?? e.toStatus}`}
                {e.signedOn === null ? "" : ` (signed on ${dayText(e.signedOn)})`}, by{" "}
                {e.recordedByName}, {whenText(e.recordedAt)}
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
