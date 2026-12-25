/**
 * An item's scans, flipped through (T-204e, John's mockup of 2026-12-25): the
 * open one in the middle, its neighbours at an angle on each side. Swipe or
 * drag, the arrows, the arrow keys or a click on a neighbour move along, and
 * round at the ends. Only the scans near the open one are read, so a long
 * album costs no more than a short one. A scan's own page shows its image
 * files the same way.
 *
 * Turn shows the picture turned first; "Save it turned" keeps it (the
 * server's image adjustments, D-430: the uploaded file is never changed),
 * for those the server lets adjust it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { fileUrl } from "./FileViewer";
import { Thumbnail, VIEWABLE, servable, type FileListReply } from "./FilesPanel";
import { scansKey, type ScanEntry } from "./ItemFiles";
import { filesKey } from "./queries";
import styles from "./Records.module.css";

/** One picture of the flow: a file, or a scan whose first picture is read when it is near. */
interface Shown {
  readonly key: string;
  readonly recordId: string;
  readonly title: string;
  readonly fileId?: string;
}

/** How far a finger or the mouse goes before it counts as a flick, in pixels. */
const FLICK = 40;

/** How far picture `index` is from the open one, the shorter way round. */
export function flowOffset(index: number, open: number, count: number): number {
  const ahead = (((index - open) % count) + count) % count;
  return ahead > count / 2 ? ahead - count : ahead;
}

function useFiles(siteId: string, recordId: string, enabled: boolean) {
  return useQuery({
    queryKey: filesKey(recordId),
    queryFn: () =>
      api<FileListReply>(`/api/records/${encodeURIComponent(recordId)}/files`, { site: siteId }),
    refetchOnWindowFocus: false,
    enabled,
  });
}

const firstImage = (reply: FileListReply | undefined) =>
  reply?.files.find((f) => VIEWABLE.has(f.mediaType) && servable(f))?.id;

interface Adjustable {
  readonly canAdjust: boolean;
}

function Picture(props: {
  readonly siteId: string;
  readonly shown: Shown;
  readonly offset: number;
  readonly turns: number;
  /** Its turn to be asked for: the server makes one preview at a time. */
  readonly ask: boolean;
  readonly onSettled: (key: string) => void;
  /** Changes after a turn is saved, so the browser asks for the picture again. */
  readonly saved: number;
  readonly onPress: () => void;
}) {
  const { shown, offset } = props;
  const files = useFiles(props.siteId, shown.recordId, shown.fileId === undefined);
  const fileId = shown.fileId ?? firstImage(files.data);
  const open = offset === 0;
  const { onSettled } = props;
  // A scan with no picture to show holds nobody up.
  const none = !files.isPending && fileId === undefined && shown.fileId === undefined;
  useEffect(() => {
    if (none) onSettled(shown.key);
  }, [none, onSettled, shown.key]);
  const again = props.saved === 0 ? "" : `&saved=${String(props.saved)}`;
  return (
    <button
      type="button"
      // The row under the pictures does all of this for the keyboard.
      tabIndex={-1}
      className={styles.flowPicture}
      data-offset={offset}
      data-turns={open ? props.turns : 0}
      aria-label={
        open
          ? t("records.flow.zoom_in_on", { title: shown.title })
          : t("records.flow.show", { title: shown.title })
      }
      onClick={props.onPress}
    >
      {fileId === undefined ? (
        <span className={styles.flowNoPicture}>{none ? shown.title : ""}</span>
      ) : !props.ask ? null : (
        <Thumbnail
          key={`${fileId}${again}`}
          url={`${fileUrl(shown.recordId, fileId, "thumbnail")}?size=medium${again}`}
          label={shown.title}
          onSettled={() => {
            onSettled(shown.key);
          }}
        />
      )}
    </button>
  );
}

/** The open picture, large: it opens at its middle, and a drag moves about in it. */
function Zoomed(props: { readonly url: string; readonly title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const from = useRef<{ x: number; y: number }>(undefined);
  return (
    <div
      ref={box}
      role="group"
      // Scrolls, so the keyboard must be able to reach it.
      tabIndex={0}
      className={styles.flowZoomed}
      aria-label={t("records.flow.zoomed", { title: props.title })}
      onPointerDown={(e) => {
        from.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        // A finger scrolls it by itself.
        if (from.current === undefined || e.buttons === 0 || e.pointerType !== "mouse") return;
        box.current?.scrollBy(from.current.x - e.clientX, from.current.y - e.clientY);
        from.current = { x: e.clientX, y: e.clientY };
      }}
    >
      <img
        src={props.url}
        alt=""
        draggable={false}
        onLoad={() => {
          const el = box.current;
          if (el === null) return;
          el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
          el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
        }}
      />
    </div>
  );
}

function Flow(props: {
  readonly siteId: string;
  readonly pictures: readonly Shown[];
  /** The pictures are scans with pages of their own, not this record's files. */
  readonly linked: boolean;
}) {
  const { siteId, pictures } = props;
  const count = pictures.length;
  const queries = useQueryClient();
  const [asked, setAsked] = useState(0);
  const at = Math.min(asked, count - 1);
  const [zoomed, setZoomed] = useState(false);
  const [turns, setTurns] = useState(0);
  const [saved, setSaved] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  /** The pictures already there (or known to have none), by key. */
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const settle = useCallback((key: string) => {
    setSettled((all) => (all.has(key) ? all : new Set([...all, key])));
  }, []);
  // The open picture first, then its neighbours, nearest first.
  const wanted = pictures
    .map((p, index) => ({ key: p.key, offset: flowOffset(index, at, count) }))
    .filter((p) => Math.abs(p.offset) <= 2)
    .sort((a, b) => Math.abs(a.offset) - Math.abs(b.offset) || b.offset - a.offset);
  const nextUp = wanted.find((p) => !settled.has(p.key))?.key;
  const from = useRef<number>(undefined);
  const flicked = useRef(false);
  const open = pictures[at];
  const files = useFiles(
    siteId,
    open?.recordId ?? "",
    open !== undefined && open.fileId === undefined,
  );
  const fileId = open?.fileId ?? firstImage(files.data);
  const adjustments = useQuery({
    queryKey: ["record", open?.recordId, "image-adjustments"],
    queryFn: () =>
      api<Adjustable>(
        `/api/records/${encodeURIComponent(open?.recordId ?? "")}/image-adjustments`,
        { site: siteId },
      ),
    retry: false,
    enabled: fileId !== undefined,
  });
  if (open === undefined) return null;

  const go = (to: number) => {
    setAsked(((to % count) + count) % count);
    setZoomed(false);
    setTurns(0);
    setStatus(undefined);
  };

  async function keepTurn() {
    if (open === undefined || fileId === undefined) return;
    setBusy(true);
    try {
      await api(`/api/records/${encodeURIComponent(open.recordId)}/image-adjustments`, {
        method: "PUT",
        body: { fileId, steps: Array.from({ length: turns }, () => "rotate_right") },
        site: siteId,
      });
      setTurns(0);
      setSaved((n) => n + 1);
      setStatus({ tone: "green", text: t("records.flow.turned") });
      await queries.invalidateQueries({ queryKey: ["record", open.recordId, "image-adjustments"] });
    } catch (error) {
      setStatus({ tone: "amber", text: problemText(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.flow} aria-label={t("records.flow.label")}>
      {/* The arrow keys work from any control in here; each control works without them too. */}
      <div
        role="presentation"
        className={styles.flowKeys}
        onKeyDown={(e) => {
          if (count < 2 || zoomed || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
          e.preventDefault();
          go(at + (e.key === "ArrowRight" ? 1 : -1));
        }}
      >
        <div
          role="presentation"
          className={styles.flowStage}
          onPointerDown={(e) => {
            from.current = e.clientX;
            flicked.current = false;
          }}
          onPointerUp={(e) => {
            const moved = from.current === undefined ? 0 : e.clientX - from.current;
            from.current = undefined;
            if (count < 2 || zoomed || Math.abs(moved) < FLICK) return;
            // The click that ends a flick presses no picture.
            flicked.current = true;
            go(at + (moved < 0 ? 1 : -1));
          }}
        >
          {pictures.map((shown, index) => {
            const offset = flowOffset(index, at, count);
            if (Math.abs(offset) > 2) return null;
            return (
              <Picture
                key={shown.key}
                siteId={siteId}
                shown={shown}
                offset={offset}
                turns={turns}
                ask={settled.has(shown.key) || shown.key === nextUp}
                onSettled={settle}
                saved={saved}
                onPress={() => {
                  if (flicked.current) {
                    flicked.current = false;
                    return;
                  }
                  if (offset !== 0) go(index);
                  else if (fileId !== undefined) setZoomed(true);
                }}
              />
            );
          })}
          {zoomed && fileId !== undefined ? (
            <Zoomed
              key={`${open.key}-${String(saved)}`}
              url={fileUrl(open.recordId, fileId, "view")}
              title={open.title}
            />
          ) : null}
        </div>
        <div className={styles.flowBar}>
          {count < 2 ? null : (
            <>
              <button
                type="button"
                className={styles.flowArrow}
                aria-label={t("records.flow.previous")}
                onClick={() => {
                  go(at - 1);
                }}
              >
                <span aria-hidden="true">‹</span>
              </button>
              <span aria-live="polite">{t("records.flow.of", { at: at + 1, count })}</span>
              <button
                type="button"
                className={styles.flowArrow}
                aria-label={t("records.flow.next")}
                onClick={() => {
                  go(at + 1);
                }}
              >
                <span aria-hidden="true">›</span>
              </button>
            </>
          )}
          <span className={styles.flowTitle}>
            {props.linked ? (
              <TextLink href={`/sites/${siteId}/records/${open.recordId}`}>{open.title}</TextLink>
            ) : (
              open.title
            )}
          </span>
          {fileId === undefined ? null : (
            <>
              {adjustments.data?.canAdjust === true && !zoomed ? (
                <Button
                  variant="link"
                  isDisabled={busy}
                  onPress={() => {
                    setTurns((n) => (n + 1) % 4);
                    setStatus(undefined);
                  }}
                >
                  {t("records.flow.turn")}
                </Button>
              ) : null}
              <Button
                variant="link"
                onPress={() => {
                  setZoomed((z) => !z);
                }}
              >
                {zoomed ? t("records.flow.zoom_out") : t("records.flow.zoom_in")}
              </Button>
            </>
          )}
        </div>
      </div>
      {turns === 0 ? null : (
        <div className={styles.flowBar}>
          <Button variant="primary" isDisabled={busy} onPress={() => void keepTurn()}>
            {t("records.flow.save_turn")}
          </Button>
          <Button
            variant="link"
            isDisabled={busy}
            onPress={() => {
              setTurns(0);
            }}
          >
            {t("records.flow.undo_turn")}
          </Button>
        </div>
      )}
      <div aria-live="polite">
        {status === undefined ? null : (
          <Note tone={status.tone} alert={status.tone === "amber"}>
            {status.text}
          </Note>
        )}
      </div>
    </section>
  );
}

/** The scans of an item or a unit, or a scan's own images. Nothing when there are none. */
export function ScanFlow(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly kind: string;
}) {
  const { siteId, recordId } = props;
  const own = props.kind === "digital_asset";
  const scans = useQuery({
    queryKey: scansKey(recordId),
    queryFn: () =>
      api<{ scans: ScanEntry[] }>(`/api/records/${encodeURIComponent(recordId)}/scans`, {
        site: siteId,
      }),
    refetchOnWindowFocus: false,
    enabled: !own,
  });
  const files = useFiles(siteId, recordId, own);
  const pictures: Shown[] = own
    ? (files.data?.files ?? [])
        .filter((f) => VIEWABLE.has(f.mediaType) && servable(f))
        .map((f) => ({ key: f.id, recordId, title: f.name, fileId: f.id }))
    : (scans.data?.scans ?? []).map((s) => ({ key: s.id, recordId: s.id, title: s.title }));
  if (pictures.length === 0) return null;
  return <Flow siteId={siteId} pictures={pictures} linked={!own} />;
}
