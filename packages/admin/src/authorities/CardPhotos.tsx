/**
 * The Photos section of a card (S-2880): the person's own pictures and those
 * they are tagged in (for a place or an event, those of the records that name
 * it), opening in the one photo viewer; adding one, which makes an ordinary
 * scan record of it as the item page does; and choosing which stands in the
 * card's frame, and which part of it shows.
 */
import { useState, type ReactNode } from "react";
import { FileTrigger } from "react-aria-components";
import { useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { useOneAtATime } from "../photoviewer/oneAtATime";
import { thumbUrl } from "../photoviewer/thumbs";
import { PhotoViewer, type ViewerPhoto } from "../photoviewer/PhotoViewer";
import type { TagRegion } from "../phototags/model";
import { addFileTo } from "../records/addFile";
import { Thumbnail } from "../records/FilesPanel";
import { scanTemplateFor } from "../records/ItemFiles";
import { recordPath } from "../records/model";
import { useTemplates } from "../records/queries";
import { PartChooser } from "./PartChooser";
import { PictureFrame } from "./PictureFrame";
import { authorityPhotosKey, type AuthorityPhoto, type AuthorityPhotosReply } from "./pictures";
import styles from "./Card.module.css";

/** How many show before "See all". */
const FIRST = 6;

const urlOf = (p: AuthorityPhoto) => thumbUrl(p.recordId, p.fileId, p.adjust);

const PICTURES = ["image/jpeg", "image/png", "image/gif", "image/webp"];

/** Adding pictures to the record, one at a time. */
export function useAddPhotos(siteId: string, recordId: string, templateKey: string | undefined) {
  const queries = useQueryClient();
  const templates = useTemplates(siteId);
  const template = scanTemplateFor(templates.data ?? [], templateKey);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  async function add(files: readonly File[]) {
    if (busy || files.length === 0) return;
    if (template === undefined) {
      setStatus({
        tone: "amber",
        text: t("admin.records.item_files.no_template_allows_scans_and"),
      });
      return;
    }
    setBusy(true);
    setStatus(undefined);
    const failed: string[] = [];
    for (const file of files) {
      const done = PICTURES.includes(file.type.toLowerCase())
        ? await addFileTo(recordId, file, {
            siteId,
            scanTemplate: template,
            // "Strawberry field.jpg" is the photo "Strawberry field".
            title: file.name.replace(/\.[a-z0-9]{1,5}$/iu, ""),
          })
        : ({ ok: false, message: t("card.photos.not_a_picture") } as const);
      if (!done.ok) failed.push(`${file.name}: ${done.message}`);
    }
    await queries.invalidateQueries({ queryKey: authorityPhotosKey(siteId, recordId) });
    setStatus(
      failed.length > 0
        ? { tone: "amber", text: failed.join(" ") }
        : { tone: "green", text: t("card.photos.added", { count: files.length }) },
    );
    setBusy(false);
  }
  return { add, busy, status };
}

/** A button that asks for picture files. */
export function AddPhoto(props: {
  readonly adding: ReturnType<typeof useAddPhotos>;
  readonly children: ReactNode;
}) {
  return (
    <FileTrigger
      allowsMultiple
      acceptedFileTypes={PICTURES}
      onSelect={(chosen) => {
        if (chosen !== null) void props.adding.add([...chosen]);
      }}
    >
      {props.children}
    </FileTrigger>
  );
}

/** What is open over the card: a photo in the viewer, or the choice of its part. */
export type OpenPhoto = { readonly at: number; readonly choosing: boolean } | undefined;

/** The frame at the top of the card: its picture, or an empty one asking for it. */
export function CardFrame(props: {
  readonly reply: AuthorityPhotosReply | undefined;
  readonly adding: ReturnType<typeof useAddPhotos>;
  readonly onOpen: (open: OpenPhoto) => void;
}) {
  const { reply } = props;
  const at = reply?.photos.findIndex((p) => p.fileId === reply.main?.fileId) ?? -1;
  const photo = reply?.photos[at];
  if (reply !== undefined && photo !== undefined) {
    return (
      <button
        type="button"
        className={styles.frame}
        aria-label={t("card.frame.see", { title: photo.title })}
        onClick={() => {
          props.onOpen({ at, choosing: false });
        }}
      >
        <PictureFrame photo={photo} part={reply.main?.part} />
      </button>
    );
  }
  if (reply?.canChange !== true) return <span className={styles.frame} />;
  return (
    <AddPhoto adding={props.adding}>
      <Button variant="link" isDisabled={props.adding.busy}>
        <span className={`${styles.frame} ${styles.emptyFrame}`}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M3 7h4l2-3h6l2 3h4v13H3z" />
            <circle cx="12" cy="13" r="4" />
          </svg>
          {t("card.photos.add")}
        </span>
      </Button>
    </AddPhoto>
  );
}

export function CardPhotos(props: {
  readonly siteId: string;
  readonly recordId: string;
  /** `agent`, `place` or `event`. */
  readonly kind: string;
  readonly reply: AuthorityPhotosReply | undefined;
  readonly problem: string | undefined;
  readonly adding: ReturnType<typeof useAddPhotos>;
  readonly open: OpenPhoto;
  readonly onOpen: (open: OpenPhoto) => void;
}) {
  const { siteId, recordId, reply, adding, open, onOpen } = props;
  const queries = useQueryClient();
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const photos = reply?.photos ?? [];
  const main = reply?.main;
  const shown = all ? photos : photos.slice(0, FIRST);
  const previews = useOneAtATime(shown.map(urlOf));
  const current = open === undefined ? undefined : photos[open.at];

  async function choose(photo: AuthorityPhoto, part: TagRegion) {
    setBusy(true);
    setProblem(undefined);
    try {
      const next = await api<AuthorityPhotosReply>(
        `/api/authorities/${encodeURIComponent(recordId)}/main-picture`,
        { method: "PUT", site: siteId, body: { fileId: photo.fileId, part } },
      );
      queries.setQueryData(authorityPhotosKey(siteId, recordId), next);
      onOpen(undefined);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  const viewerPhotos = photos.map((p): ViewerPhoto => {
    const href = recordPath(siteId, p.itemId ?? p.recordId);
    return {
      recordId: p.recordId,
      fileId: p.fileId,
      title: p.title,
      adjust: p.adjust,
      text: t(`card.photos.why_${p.source}`),
      ...(href === undefined ? {} : { link: { href, text: t("card.photos.open_record") } }),
    };
  });

  return (
    <section className={styles.panel} aria-labelledby="card-photos">
      <div className={styles.panelHead}>
        <h2 id="card-photos" className={styles.sectionTitle}>
          {photos.length === 0
            ? t("card.photos.title")
            : t(reply?.more === true ? "card.photos.title_more" : "card.photos.title_n", {
                count: photos.length,
              })}
        </h2>
        {photos.length > FIRST ? (
          <Button
            variant="link"
            expanded={all}
            onPress={() => {
              setAll((on) => !on);
            }}
          >
            {t(all ? "card.photos.see_fewer" : "card.photos.see_all")}
          </Button>
        ) : null}
        {reply?.canChange === true ? (
          <AddPhoto adding={adding}>
            <Button variant="secondary" isDisabled={adding.busy}>
              {t(adding.busy ? "card.photos.adding" : "card.photos.add")}
            </Button>
          </AddPhoto>
        ) : null}
      </div>
      <div aria-live="polite">
        {adding.status === undefined ? null : (
          <Note tone={adding.status.tone} alert={adding.status.tone === "amber"}>
            {adding.status.text}
          </Note>
        )}
      </div>
      {props.problem !== undefined ? (
        <Note tone="amber">{props.problem}</Note>
      ) : reply === undefined ? (
        <p role="status">{t("common.loading")}</p>
      ) : photos.length === 0 ? (
        <p>{t(props.kind === "agent" ? "card.photos.none_agent" : "card.photos.none_other")}</p>
      ) : (
        <ul className={styles.photos}>
          {shown.map((p, at) => (
            <li key={p.fileId}>
              <button
                type="button"
                className={styles.photo}
                data-main={p.fileId === main?.fileId}
                onClick={() => {
                  onOpen({ at, choosing: false });
                }}
              >
                <span className={styles.photoPicture}>
                  {previews.asked(urlOf(p)) ? (
                    <Thumbnail
                      key={urlOf(p)}
                      url={urlOf(p)}
                      label=""
                      onSettled={() => {
                        previews.settle(urlOf(p));
                      }}
                    />
                  ) : (
                    <span />
                  )}
                </span>
                <span className={styles.photoWords}>
                  {p.title}
                  {p.fileId === main?.fileId ? (
                    <span className={styles.photoMain}>{t("card.photos.main")}</span>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <PhotoViewer
        siteId={siteId}
        photos={viewerPhotos}
        index={open?.choosing === false ? open.at : undefined}
        onIndex={(at) => {
          onOpen({ at, choosing: false });
        }}
        onClose={() => {
          onOpen(undefined);
        }}
        actions={(_, at) =>
          reply?.canChange !== true ? null : (
            <Button
              variant="primary"
              onPress={() => {
                setProblem(undefined);
                onOpen({ at, choosing: true });
              }}
            >
              {t(
                photos[at]?.fileId === main?.fileId
                  ? "card.photos.change_part"
                  : "card.photos.make_main",
              )}
            </Button>
          )
        }
      />
      {open?.choosing === true && current !== undefined ? (
        <PartChooser
          key={current.fileId}
          photo={current}
          part={current.fileId === main?.fileId ? main.part : undefined}
          busy={busy}
          problem={problem}
          onSave={(part) => void choose(current, part)}
          onClose={() => {
            onOpen(undefined);
          }}
        />
      ) : null}
    </section>
  );
}
