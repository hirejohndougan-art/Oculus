/**
 * Adding pictures to the site, several at once (S-2810): dropped here or
 * chosen, one after another, each asking where it came from. One nobody has
 * answered for yet is here, and on no live page.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { serverWords, uploadFile } from "../api";
import { Pictures } from "../builder/blueprint/adapter/pictures";
import type { PickedMedia } from "../builder/blueprint/wp";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import type { SiteMedia } from "../sitedesign/types";
import { AddPicture } from "./AddPicture";
import { PictureDialog } from "./PictureDialog";
import { SourceDialog } from "./SourceDialog";
import { MAX_PICTURE_BYTES, contentOf, filePicture, mayShow, mediaPath, usable } from "./sources";
import styles from "./Browser.module.css";

interface Adding {
  readonly id: number;
  readonly file: File;
  /** 0 to 100, as its bytes go out. */
  readonly sent: number;
  readonly media?: SiteMedia;
  readonly problem?: string;
}

const KINDS: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/webp"]);

/** What a file is called, for its first description: "berry-crates.jpg" is "berry crates". */
const nameOf = (file: File): string =>
  file.name
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[\s_-]+/g, " ")
    // eslint-disable-next-line no-control-regex -- a file's name can hold anything
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .trim()
    .slice(0, 200) || t("builder.pictures.a_picture");

export function AddPictures(props: {
  readonly siteId: string;
  /** The folder being looked at: what is added goes in it. */
  readonly folderId: string | null;
  readonly done: () => void;
}) {
  const { siteId, folderId } = props;
  const queries = useQueryClient();
  const inputId = useId();
  const [list, setList] = useState<readonly Adding[]>([]);
  const [over, setOver] = useState(false);
  const [way, setWay] = useState<"archive" | "address">();
  const [asking, setAsking] = useState<number>();
  const [problem, setProblem] = useState<unknown>(null);
  const [pictures] = useState(() => new Pictures(siteId));
  const next = useRef(0);
  const line = useRef<Promise<void>>(Promise.resolve());
  const gone = useRef<AbortController>(undefined);
  useEffect(() => {
    const leaving = new AbortController();
    gone.current = leaving;
    return () => {
      leaving.abort();
    };
  }, []);
  const refresh = () => queries.invalidateQueries({ queryKey: ["site-media", siteId] });
  const change = (id: number, part: Partial<Adding>) => {
    setList((now) => now.map((one) => (one.id === id ? { ...one, ...part } : one)));
  };

  async function send(one: Adding): Promise<void> {
    const signal = gone.current?.signal;
    if (signal?.aborted === true) return;
    try {
      const { media } = await uploadFile<{ media: SiteMedia }>(
        `${mediaPath(siteId)}?description=${encodeURIComponent(nameOf(one.file))}&unsure=1`,
        one.file,
        {
          site: siteId,
          ...(signal === undefined ? {} : { signal }),
          onProgress: (sent, total) => {
            change(one.id, { sent: total === 0 ? 0 : Math.round((sent / total) * 100) });
          },
        },
      );
      if (folderId !== null) {
        await filePicture(siteId, `media:${media.id}`, folderId);
        // Filing it is a change of its own: its next version.
        change(one.id, { sent: 100, media: { ...media, folderId, version: media.version + 1 } });
      } else change(one.id, { sent: 100, media });
      await refresh();
    } catch (error) {
      change(one.id, { problem: serverWords(error) });
    }
  }

  const add = (files: readonly File[]) => {
    const added = files.map((file): Adding => {
      const id = (next.current += 1);
      const wrong = !KINDS.has(file.type)
        ? t("builder.pictures.not_a_picture")
        : file.size > MAX_PICTURE_BYTES
          ? t("builder.bp.pick.too_large")
          : undefined;
      return { id, file, sent: 0, ...(wrong === undefined ? {} : { problem: wrong }) };
    });
    setList((now) => [...now, ...added]);
    // One at a time, in the order they were given.
    for (const one of added)
      if (one.problem === undefined) line.current = line.current.then(() => send(one));
  };

  const picked = async ({ id }: PickedMedia) => {
    setWay(undefined);
    setProblem(null);
    try {
      if (folderId !== null || String(id).startsWith("record:"))
        await filePicture(siteId, String(id), folderId);
      await refresh();
      props.done();
    } catch (error) {
      setProblem(error);
    }
  };
  const asked = list.find((one) => one.id === asking);
  return (
    <section
      className={styles.drop}
      data-over={over ? "true" : undefined}
      aria-label={t("builder.pictures.add")}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        add([...event.dataTransfer.files]);
      }}
    >
      <h2>{t("builder.pictures.drop")}</h2>
      <p>{t("builder.pictures.drop_help")}</p>
      <div className={styles.row}>
        <input
          id={inputId}
          className={styles.hiddenFile}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          aria-label={t("builder.pictures.choose_files")}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = "";
            add(files);
          }}
        />
        <label htmlFor={inputId} className={styles.fileButton}>
          {t("builder.pictures.choose_files")}
        </label>
        <Button
          variant="secondary"
          onPress={() => {
            setWay("archive");
          }}
        >
          {t("builder.pictures.from_archive")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            setWay("address");
          }}
        >
          {t("builder.bp.pick.tab.address")}
        </Button>
        <Button variant="link" onPress={props.done}>
          {t("builder.pictures.back_to_pictures")}
        </Button>
      </div>
      {problem === null ? null : (
        <Note tone="amber" alert>
          {serverWords(problem)}
        </Note>
      )}
      <ul className={styles.adding} aria-label={t("builder.pictures.being_added")}>
        {list.map((one) => {
          const answered = one.media !== undefined && mayShow(one.media.citation);
          return (
            <li key={one.id}>
              <span className={styles.addingPicture}>
                {one.media !== undefined && usable(one.media) ? (
                  <img src={contentOf(siteId, one.media.id)} alt="" />
                ) : null}
              </span>
              <span className={styles.addingWords}>
                <span className={styles.fileName}>{one.file.name}</span>
                {one.problem === undefined ? (
                  <progress
                    max={100}
                    value={one.sent}
                    aria-label={t("builder.pictures.progress", { name: one.file.name })}
                  />
                ) : (
                  <span className={styles.held}>{one.problem}</span>
                )}
              </span>
              <span className={styles.addingState} role="status">
                {one.problem !== undefined
                  ? t("builder.pictures.not_added")
                  : one.media === undefined
                    ? t("builder.pictures.adding")
                    : answered
                      ? t("builder.pictures.done")
                      : t("builder.pictures.needs_source")}
              </span>
              {one.media === undefined || answered ? null : (
                <Button
                  variant="secondary"
                  aria-label={t("builder.pictures.answer_for", { name: one.file.name })}
                  onPress={() => {
                    setAsking(one.id);
                  }}
                >
                  {t("builder.pictures.answer")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <p className={styles.addingNote}>{t("builder.pictures.each_asks")}</p>
      {asked?.media === undefined ? null : (
        <SourceDialog
          siteId={siteId}
          media={asked.media}
          fresh={asked.media.version === (folderId === null ? 1 : 2)}
          close={() => {
            setAsking(undefined);
          }}
          saved={async (media) => {
            change(asked.id, { media });
            setAsking(undefined);
            await refresh();
          }}
        />
      )}
      {way === undefined ? null : (
        <PictureDialog
          title={
            way === "archive"
              ? t("builder.pictures.from_archive")
              : t("builder.bp.pick.tab.address")
          }
          close={() => {
            setWay(undefined);
          }}
        >
          <AddPicture
            siteId={siteId}
            pictures={pictures}
            only={way}
            done={(one) => void picked(one)}
            back={() => {
              setWay(undefined);
            }}
            addWords={t("builder.pictures.add_to")}
          />
        </PictureDialog>
      )}
    </section>
  );
}
