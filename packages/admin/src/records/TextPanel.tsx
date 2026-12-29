/**
 * A file's page text in the admin (T-117d, D-441): each page's text beside
 * the page image, marked "Read by machine" until a person checks it, saved
 * as checked, published or taken off the public site by people who may
 * publish, and "Read the text" to have the background job read the file by
 * machine (T-117b). The routes are T-117a's (`/api/records/:id/files/
 * :fileId/text`); the server decides who may do what, and a refusal is
 * shown as it says.
 *
 * Loaded only when a file's text is opened (its own chunk). Page text is
 * shown as plain text in a text field, never as markup.
 */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "./controls";
import type { StoredFileEntry } from "./FilesPanel";
import { fileUrl } from "./FileViewer";
import styles from "./Records.module.css";

/** A page that has text, as the list gives it (without the text). */
export interface PageTextSummary {
  readonly fileId: string;
  readonly page: number;
  readonly source: "machine" | "person";
  readonly languages: string;
  readonly engine: string | null;
  readonly confidence: number | null;
  readonly public: boolean;
  readonly version: number;
  readonly length: number;
  readonly savedBy: string;
  readonly savedAt: string;
}

export interface PageText extends PageTextSummary {
  readonly text: string;
}

/** Whether the file waits to be read by machine, and why not when it can't be. */
export interface Reading {
  readonly requestedAt: string;
  readonly languages: string | null;
  readonly attempts: number;
  readonly problem: "too_large" | "unreadable" | "no_language" | "failed" | "timeout" | null;
}

interface ListReply {
  readonly pages: readonly PageTextSummary[];
  readonly reading: Reading | null;
}

/** What the reading note says. */
export function readingText(reading: Reading | null): string | undefined {
  if (reading === null) return undefined;
  switch (reading.problem) {
    case null:
      return t("text_panel.waiting");
    case "too_large":
      return t("text_panel.problem.too_large");
    case "unreadable":
      return t("text_panel.problem.unreadable");
    case "no_language":
      return t("text_panel.problem.no_language");
    case "failed":
      return t("text_panel.problem.failed");
    case "timeout":
      return t("text_panel.problem.timeout");
  }
}

const base = (recordId: string, fileId: string) =>
  `/api/records/${encodeURIComponent(recordId)}/files/${encodeURIComponent(fileId)}/text`;

/** The images the browser shows itself; others (TIFF) as their preview. */
const SHOWN = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

interface Props {
  readonly siteId: string;
  readonly recordId: string;
  readonly file: StoredFileEntry;
  /** May the person try to change the text (the server decides). */
  readonly canChange: boolean;
  /** May the person try to publish it (the server decides). */
  readonly canPublish: boolean;
  /** The file may be shown (its virus scan allows it). */
  readonly showImage: boolean;
  readonly onClose: () => void;
  /** After its text is saved or asked to be read (the Text tab's states, S-624). */
  readonly onChanged?: () => void;
  /** Whether text was typed and not saved, so leaving asks first (S-1696). */
  readonly onUnsaved?: (unsaved: boolean) => void;
}

export default function TextPanel(props: Props) {
  const { recordId, file, siteId } = props;
  const queries = useQueryClient();
  const listKey = ["page-texts", recordId, file.id];
  const list = useQuery({
    queryKey: listKey,
    queryFn: () => api<ListReply>(base(recordId, file.id), { site: siteId }),
  });
  const pages = list.data?.pages ?? [];
  const [chosen, setChosen] = useState<number | undefined>();
  const page = chosen ?? pages[0]?.page ?? 1;
  const exists = pages.some((p) => p.page === page);
  const one = useQuery({
    queryKey: ["page-text", recordId, file.id, page],
    enabled: exists,
    queryFn: () =>
      api<{ page: PageText }>(`${base(recordId, file.id)}/${String(page)}`, { site: siteId }).then(
        (r) => r.page,
      ),
  });
  const current = exists ? one.data : undefined;
  /**
   * What the person typed on each page, and the version it was typed over (0:
   * none yet). It stays in sight when the page is read again meanwhile, and is
   * saved against that version, so a newer one is never overwritten (S-1696).
   */
  const [typed, setTyped] = useState<ReadonlyMap<number, { version: number; text: string }>>(
    new Map(),
  );
  const mine = typed.get(page);
  const draft = mine?.text;
  const over = mine?.version ?? current?.version ?? 0;
  const setDraft = (value: string | undefined) => {
    setTyped((all) => {
      const next = new Map(all);
      if (value === undefined) next.delete(page);
      else next.set(page, { version: over, text: value });
      return next;
    });
  };
  const unsaved = typed.size > 0;
  const { onUnsaved } = props;
  useEffect(() => {
    onUnsaved?.(unsaved);
    return () => onUnsaved?.(false);
  }, [unsaved, onUnsaved]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "amber" | "green" | "blue"; text: string }>();
  const [conflict, setConflict] = useState(false);
  const text = draft ?? current?.text ?? "";

  async function refresh() {
    // The page as it was saved by someone else replaces what was typed over the older one.
    setDraft(undefined);
    await queries.invalidateQueries({ queryKey: listKey });
    await queries.invalidateQueries({ queryKey: ["page-text", recordId, file.id, page] });
  }

  async function save(makePublic?: boolean) {
    setBusy(true);
    setNotice(undefined);
    try {
      const body = {
        text: {
          text,
          languages: current?.languages ?? "eng",
          ...(makePublic === undefined ? {} : { public: makePublic }),
        },
      };
      const reply = await api<{ page: PageText }>(`${base(recordId, file.id)}/${String(page)}`, {
        method: "PUT",
        site: siteId,
        body,
        ...(over === 0 ? { ifNoneMatch: true } : { ifMatch: over }),
      });
      queries.setQueryData(["page-text", recordId, file.id, page], reply.page);
      await queries.invalidateQueries({ queryKey: listKey });
      props.onChanged?.();
      setDraft(undefined);
      setNotice({
        tone: "green",
        text:
          makePublic === true
            ? t("text_panel.published")
            : makePublic === false
              ? t("text_panel.unpublished")
              : t("text_panel.saved"),
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 412) {
        setConflict(true);
      } else {
        setNotice({ tone: "amber", text: problemText(error) });
      }
    } finally {
      setBusy(false);
    }
  }

  async function readAgain() {
    setBusy(true);
    setNotice(undefined);
    try {
      await api(`${base(recordId, file.id)}/read`, {
        method: "POST",
        site: siteId,
        body: { read: {} },
      });
      await queries.invalidateQueries({ queryKey: listKey });
      props.onChanged?.();
      setNotice({ tone: "blue", text: t("text_panel.read_asked") });
    } catch (error) {
      setNotice({ tone: "amber", text: problemText(error) });
    } finally {
      setBusy(false);
    }
  }

  const reading = readingText(list.data?.reading ?? null);
  const choices = [
    ...pages.map((p) => ({ id: String(p.page), label: t("text_panel.page_of", { page: p.page }) })),
    ...(pages.some((p) => p.page === 1) ? [] : [{ id: "1", label: t("text_panel.add_page") }]),
  ];

  return (
    <section className={styles.panel} aria-labelledby={`text-${file.id}`}>
      <h3 id={`text-${file.id}`} className={styles.sectionTitle}>
        {t("text_panel.title", { name: file.name })}
      </h3>
      <p className={styles.meta}>{t("text_panel.lead")}</p>
      <div className={styles.actions}>
        {props.canChange ? (
          <Button variant="secondary" isDisabled={busy} onPress={() => void readAgain()}>
            {t("text_panel.read")}
          </Button>
        ) : null}
        <Button variant="secondary" onPress={props.onClose}>
          {t("text_panel.close")}
        </Button>
      </div>
      {props.canChange ? <p className={styles.meta}>{t("text_panel.read_help")}</p> : null}
      {reading === undefined ? null : <Note tone="blue">{reading}</Note>}
      {notice === undefined ? null : (
        <Note tone={notice.tone} alert={notice.tone === "amber"}>
          {notice.text}
        </Note>
      )}
      {list.isPending ? (
        <p role="status">{t("text_panel.loading")}</p>
      ) : list.isError ? (
        <Note tone="amber" alert>
          {t("text_panel.load_failed")} {problemText(list.error)}
        </Note>
      ) : (
        <>
          {pages.length === 0 ? <p className={styles.meta}>{t("text_panel.none")}</p> : null}
          {choices.length > 1 ? (
            <Choice
              label={t("text_panel.page")}
              value={String(page)}
              options={choices}
              onChange={(id) => {
                setChosen(Number(id));
                setNotice(undefined);
                setConflict(false);
              }}
            />
          ) : null}
          <div className={styles.pageText}>
            <div>
              {props.showImage && file.mediaType.startsWith("image/") ? (
                <img
                  className={styles.pageImage}
                  src={
                    SHOWN.has(file.mediaType)
                      ? fileUrl(recordId, file.id, "view")
                      : `${fileUrl(recordId, file.id, "thumbnail")}?size=medium`
                  }
                  alt={t("text_panel.image_alt", { name: file.name })}
                />
              ) : null}
              {pages.length > 1 || file.mediaType === "application/pdf" ? (
                <p className={styles.meta}>{t("text_panel.image_note")}</p>
              ) : null}
            </div>
            <div>
              {exists && one.isPending ? (
                <p role="status">{t("text_panel.loading")}</p>
              ) : exists && current === undefined ? (
                // Never an empty box for a page that has text (S-1697).
                <Note tone="amber" alert>
                  {t("text_panel.load_failed")} {problemText(one.error)}
                </Note>
              ) : (
                <>
                  {current === undefined ? null : (
                    <p className={styles.meta}>
                      <span className={styles.pill}>
                        {current.source === "machine"
                          ? t("text_panel.machine")
                          : t("text_panel.person")}
                      </span>{" "}
                      <span className={styles.pill}>
                        {current.public ? t("text_panel.public") : t("text_panel.staff_only")}
                      </span>
                    </p>
                  )}
                  {current?.source === "machine" ? (
                    <p className={styles.meta}>
                      {t("text_panel.machine_help")}
                      {current.confidence === null
                        ? ""
                        : ` ${t("text_panel.confidence", { confidence: current.confidence })}`}
                    </p>
                  ) : null}
                  <TextInput
                    label={t("text_panel.field", { page })}
                    value={text}
                    multiline
                    maxLength={100_000}
                    isReadOnly={!props.canChange || busy}
                    onChange={setDraft}
                  />
                  {conflict ? (
                    <Note tone="amber" alert>
                      {t("text_panel.conflict")}{" "}
                      <Button
                        variant="link"
                        onPress={() => {
                          setConflict(false);
                          void refresh();
                        }}
                      >
                        {t("text_panel.reload")}
                      </Button>
                    </Note>
                  ) : null}
                  {props.canChange ? (
                    <div className={styles.actions}>
                      <Button
                        isDisabled={busy || (current?.source === "person" && draft === undefined)}
                        onPress={() => void save()}
                      >
                        {busy ? t("text_panel.saving") : t("text_panel.save")}
                      </Button>
                      {current === undefined || !props.canPublish ? null : current.public ? (
                        <Button
                          variant="secondary"
                          isDisabled={busy}
                          onPress={() => void save(false)}
                        >
                          {t("text_panel.unpublish")}
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          isDisabled={busy}
                          onPress={() => void save(true)}
                        >
                          {t("text_panel.publish")}
                        </Button>
                      )}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
