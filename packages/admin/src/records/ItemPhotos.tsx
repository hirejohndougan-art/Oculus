/**
 * An item's photos beside its fields (S-2780, John, 2026-12-27; it takes the
 * place of T-204e's tilted pictures): the open one, with its small pictures
 * under it, in the left third of the page, where it stays in view while the
 * fields are typed. Pressing it, or "Turn", opens it in the one photo viewer
 * (S-2790), as visitors see it. A scan's own page shows its files this way.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import { api } from "../api";
import { Button, TextLink } from "../components/ui";
import { t } from "../i18n";
import { PhotoViewer, type ViewerPhoto } from "../photoviewer/PhotoViewer";
import { useOneAtATime } from "../photoviewer/oneAtATime";
import { imageAdjustmentsKey } from "../photoviewer/recipes";
import { thumbUrl } from "../photoviewer/thumbs";
import { Thumbnail, VIEWABLE, servable, type FileListReply } from "./FilesPanel";
import { HidePhoto } from "./HidePhoto";
import { scansKey, type ScanEntry } from "./ItemFiles";
import { assetHiddenKey, type AssetHidden } from "./assetHidden";
import { filesKey } from "./queries";
import styles from "./ItemPhotos.module.css";

/** One of the item's scans, or of a scan's files; `fileId` absent for one with no picture. */
export interface ItemPhoto {
  readonly key: string;
  readonly recordId: string;
  readonly title: string;
  readonly fileId?: string | undefined;
  readonly adjust?: ImageAdjustment | undefined;
  /** Hidden from the public (S-3530). */
  readonly hidden?: boolean;
}

/** The scans of an item or a unit, or a scan's own pictures; undefined until they are read. */
export function useItemPhotos(
  siteId: string,
  recordId: string,
  kind: string | undefined,
): readonly ItemPhoto[] | undefined {
  const own = kind === "digital_asset";
  const scans = useQuery({
    queryKey: scansKey(recordId),
    queryFn: () =>
      api<{ scans: ScanEntry[] }>(`/api/records/${encodeURIComponent(recordId)}/scans`, {
        site: siteId,
      }),
    refetchOnWindowFocus: false,
    enabled: kind === "object" || kind === "archival_unit",
  });
  const files = useQuery({
    queryKey: filesKey(recordId),
    queryFn: () =>
      api<FileListReply>(`/api/records/${encodeURIComponent(recordId)}/files`, { site: siteId }),
    refetchOnWindowFocus: false,
    enabled: own,
  });
  const adjustments = useQuery({
    queryKey: imageAdjustmentsKey(recordId),
    queryFn: () =>
      api<{ files: readonly { fileId: string; adjust: ImageAdjustment | null }[] }>(
        `/api/records/${encodeURIComponent(recordId)}/image-adjustments`,
        { site: siteId },
      ),
    retry: false,
    enabled: own,
  });
  const hidden = useQuery({
    queryKey: assetHiddenKey(recordId),
    queryFn: () =>
      api<AssetHidden>(`/api/records/${encodeURIComponent(recordId)}/hidden`, { site: siteId }),
    retry: false,
    enabled: own,
  });
  if (!own) {
    return scans.data?.scans.map((s) => ({
      key: s.id,
      recordId: s.id,
      title: s.title,
      fileId: s.picture?.fileId,
      adjust: s.picture?.adjust,
      hidden: s.hidden === true,
    }));
  }
  return files.data?.files
    .filter((f) => VIEWABLE.has(f.mediaType) && servable(f))
    .map((f) => ({
      key: f.id,
      recordId,
      title: f.name,
      fileId: f.id,
      adjust: adjustments.data?.files.find((a) => a.fileId === f.id)?.adjust ?? undefined,
      hidden: hidden.data?.hidden === true,
    }));
}

/** What it is called, saying it is hidden: the mark on the picture isn't read out. */
const nameOf = (p: ItemPhoto) =>
  p.hidden === true ? t("records.photos.hidden_named", { title: p.title }) : p.title;

/** A small picture's width with the space after it, and how many the row shows at once. */
const SMALL_STEP = 80;
const IN_SIGHT = 6;

const ARROW = { previous: "M15 5l-7 7 7 7", next: "M9 5l7 7-7 7" } as const;

export function ItemPhotos(props: {
  readonly siteId: string;
  /** The record whose page this is. */
  readonly recordId: string;
  readonly photos: readonly ItemPhoto[];
  /** They are scans with pages of their own, not this record's files. */
  readonly linked: boolean;
}) {
  const { siteId, photos } = props;
  const count = photos.length;
  const [asked, setAsked] = useState(0);
  const at = Math.min(asked, count - 1);
  const [large, setLarge] = useState(false);
  /** Where the row of small pictures is scrolled to: the first one seen. */
  const [from, setFrom] = useState(0);
  const urlOf = (p: ItemPhoto | undefined) =>
    p?.fileId === undefined ? undefined : thumbUrl(p.recordId, p.fileId, p.adjust);
  // The open one first, then the small ones in sight.
  const previews = useOneAtATime(
    [photos[at], ...photos.slice(from, from + IN_SIGHT)].flatMap((p) => urlOf(p) ?? []),
  );
  const open = photos[at];
  if (open === undefined) return null;
  const openUrl = urlOf(open);
  const go = (to: number) => {
    setAsked(((to % count) + count) % count);
  };
  // The viewer shows only what has a picture; a recording's scan has none.
  const seen = photos.filter((p) => p.fileId !== undefined);
  const recordOf = (p: ItemPhoto) => `/sites/${siteId}/records/${p.recordId}`;
  return (
    <section className={styles.photos} aria-label={t("records.flow.label")}>
      {open.fileId === undefined ? (
        <p className={styles.none}>{t("records.photos.none", { title: open.title })}</p>
      ) : (
        <button
          type="button"
          className={styles.open}
          aria-label={t("records.photos.open_named", { title: nameOf(open) })}
          onClick={() => {
            setLarge(true);
          }}
        >
          {openUrl === undefined || !previews.asked(openUrl) ? (
            <span />
          ) : (
            <Thumbnail
              key={openUrl}
              url={openUrl}
              label={open.title}
              onSettled={() => {
                previews.settle(openUrl);
              }}
            />
          )}
          {open.hidden === true ? (
            <span className={styles.hiddenWord}>{t("records.photos.hidden")}</span>
          ) : null}
          <span className={styles.openWord} aria-hidden="true">
            {t("records.photos.open_large")}
          </span>
        </button>
      )}
      {count < 2 ? null : (
        <>
          {/* The arrow keys work from either button, too. */}
          <div
            role="presentation"
            className={styles.steps}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              go(at + (e.key === "ArrowRight" ? 1 : -1));
            }}
          >
            {(["previous", "next"] as const).map((way) => (
              <button
                key={way}
                type="button"
                aria-label={t(`records.flow.${way}`)}
                onClick={() => {
                  go(at + (way === "next" ? 1 : -1));
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d={ARROW[way]} />
                </svg>
              </button>
            ))}
            <span aria-live="polite">{t("records.flow.of", { at: at + 1, count })}</span>
          </div>
          <ul
            className={styles.small}
            aria-label={t("records.photos.all")}
            onScroll={(e) => {
              setFrom(Math.floor(e.currentTarget.scrollLeft / SMALL_STEP));
            }}
          >
            {photos.map((p, n) => {
              const url = urlOf(p);
              return (
                <li key={p.key}>
                  <button
                    type="button"
                    aria-label={t("records.flow.show", { title: nameOf(p) })}
                    data-hidden={p.hidden === true}
                    aria-current={n === at}
                    // As the large one: a click opens it in the viewer (S-3620).
                    onClick={() => {
                      setAsked(n);
                      if (p.fileId !== undefined) setLarge(true);
                    }}
                  >
                    {url === undefined ? (
                      <span className={styles.smallNone}>{p.title}</span>
                    ) : previews.asked(url) ? (
                      <Thumbnail
                        key={url}
                        url={url}
                        label=""
                        onSettled={() => {
                          previews.settle(url);
                        }}
                      />
                    ) : null}
                    {p.hidden === true ? (
                      <span className={styles.hiddenSmall} aria-hidden="true">
                        {t("records.photos.hidden")}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className={styles.title}>
        {props.linked ? <TextLink href={recordOf(open)}>{open.title}</TextLink> : open.title}
      </p>
      <div className={styles.buttons}>
        {open.fileId === undefined ? null : (
          <Button
            variant="secondary"
            onPress={() => {
              setLarge(true);
            }}
          >
            {t("records.flow.turn")}
          </Button>
        )}
        <HidePhoto
          siteId={siteId}
          recordId={open.recordId}
          {...(props.linked
            ? {
                all: {
                  itemId: props.recordId,
                  count,
                  hidden: photos.filter((p) => p.hidden === true).length,
                },
              }
            : {})}
        />
      </div>
      <PhotoViewer
        siteId={siteId}
        photos={seen.map((p): ViewerPhoto => ({
          recordId: p.recordId,
          fileId: p.fileId ?? "",
          title: p.title,
          adjust: p.adjust,
          ...(props.linked
            ? { link: { href: recordOf(p), text: t("card.photos.open_record") } }
            : {}),
        }))}
        index={large ? Math.max(0, seen.indexOf(open)) : undefined}
        onIndex={(n) => {
          const next = seen[n];
          if (next !== undefined) setAsked(photos.indexOf(next));
        }}
        onClose={() => {
          setLarge(false);
        }}
      />
    </section>
  );
}
