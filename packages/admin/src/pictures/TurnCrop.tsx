/**
 * Turn, flip or crop one of the site's own pictures (S-2810). The browser
 * makes the new file, and it goes through the same checks as any upload:
 * saved in the old one's place, everywhere it is used, or as a new picture
 * with the same name and source.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { serverWords } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import type { SiteMedia } from "../sitedesign/types";
import { PictureDialog } from "./PictureDialog";
import { SHAPES, UNCHANGED, drawKept, isUnchanged, type Edit, type Shape } from "./crop";
import {
  MAX_PICTURE_BYTES,
  citeMedia,
  contentOf,
  filePicture,
  replaceMedia,
  uploadPicture,
} from "./sources";
import styles from "./Browser.module.css";

class TooLarge extends Error {}

/** The kept part as a file of the picture's own kind. */
async function fileOf(image: HTMLImageElement, edit: Edit, mediaType: string): Promise<File> {
  const canvas = document.createElement("canvas");
  drawKept(canvas, image, edit);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mediaType, 0.92);
  });
  if (blob === null) throw new Error("canvas");
  if (blob.size > MAX_PICTURE_BYTES) throw new TooLarge();
  return new File([blob], "picture", { type: blob.type });
}

export function TurnCrop(props: {
  readonly siteId: string;
  readonly media: SiteMedia;
  readonly name: string;
  /** How many places use it: they all change with it. */
  readonly used: number;
  readonly close: () => void;
  readonly saved: (media: SiteMedia) => Promise<void>;
}) {
  const { siteId, media } = props;
  const [edit, setEdit] = useState<Edit>(UNCHANGED);
  const [image, setImage] = useState<HTMLImageElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const ids = useId();
  useEffect(() => {
    if (canvas.current !== null && image !== undefined) drawKept(canvas.current, image, edit, 640);
  }, [image, edit]);
  const save = useMutation({
    mutationFn: async (where: "here" | "new") => {
      if (image === undefined) throw new Error("not loaded");
      const file = await fileOf(image, edit, media.mediaType);
      if (where === "here") return replaceMedia(siteId, media, file);
      const added = await uploadPicture(siteId, file, media.description);
      const title = t("builder.pictures.copy_name", { name: props.name }).slice(0, 250);
      const named = await citeMedia(siteId, added, media.description, { ...media.citation, title });
      if ((media.folderId ?? null) !== null)
        await filePicture(siteId, `media:${named.id}`, media.folderId ?? null);
      return named;
    },
    onSuccess: (saved) => props.saved(saved),
  });
  const change = (part: Partial<Edit>) => {
    setEdit({ ...edit, ...part });
  };
  const slider = (key: "size" | "across" | "down", min: number) => (
    <label className={styles.slider}>
      {t(`builder.pictures.crop.${key}`)}
      <input
        type="range"
        min={min}
        max={100}
        value={edit[key]}
        onChange={(event) => {
          change({ [key]: Number(event.target.value) });
        }}
      />
    </label>
  );
  const cropped = edit.shape !== "whole" || edit.size < 100;
  const ready = image !== undefined && !isUnchanged(edit) && !save.isPending;
  return (
    <PictureDialog
      title={t("builder.pictures.turn_crop_of", { name: props.name })}
      close={props.close}
    >
      <div className={styles.crop}>
        <div className={styles.stage}>
          {/* Its own file, read whole: the canvas draws what will be kept. */}
          <img
            hidden
            alt=""
            src={`${contentOf(siteId, media.id)}?v=${String(media.version)}`}
            onLoad={(event) => {
              setImage(event.currentTarget);
            }}
          />
          <canvas
            ref={canvas}
            role="img"
            aria-label={t("builder.pictures.crop.preview", { name: props.name })}
          />
          {image === undefined ? <p role="status">{t("common.loading")}</p> : null}
        </div>
        <div className={styles.cropTools}>
          <div className={styles.row}>
            <Button
              variant="secondary"
              onPress={() => {
                change({ turns: (edit.turns + 3) % 4 });
              }}
            >
              {t("builder.pictures.crop.left")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                change({ turns: (edit.turns + 1) % 4 });
              }}
            >
              {t("builder.pictures.crop.right")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                change({ flipped: !edit.flipped });
              }}
            >
              {t("builder.pictures.crop.flip")}
            </Button>
          </div>
          <div className={styles.choice}>
            <label htmlFor={ids}>{t("builder.pictures.crop.shape")}</label>
            <select
              id={ids}
              value={edit.shape}
              onChange={(event) => {
                change({ shape: event.target.value as Shape });
              }}
            >
              {(Object.keys(SHAPES) as Shape[]).map((shape) => (
                <option key={shape} value={shape}>
                  {t(`builder.pictures.crop.shape.${shape}`)}
                </option>
              ))}
            </select>
          </div>
          {slider("size", 20)}
          {cropped ? (
            <>
              {slider("across", 0)}
              {slider("down", 0)}
            </>
          ) : null}
          <Button
            variant="link"
            isDisabled={isUnchanged(edit)}
            onPress={() => {
              setEdit(UNCHANGED);
            }}
          >
            {t("builder.pictures.crop.restore")}
          </Button>
          {props.used > 0 ? (
            <p className={styles.small}>{t("builder.pictures.crop.used", { count: props.used })}</p>
          ) : null}
          {save.error === null ? null : (
            <Note tone="amber" alert>
              {save.error instanceof TooLarge
                ? t("builder.bp.pick.too_large")
                : serverWords(save.error)}
            </Note>
          )}
        </div>
      </div>
      <div className={styles.foot}>
        <Button
          variant="secondary"
          isDisabled={!ready}
          onPress={() => {
            save.mutate("new");
          }}
        >
          {t("builder.pictures.crop.save_new")}
        </Button>
        <Button
          variant="primary"
          isDisabled={!ready}
          onPress={() => {
            save.mutate("here");
          }}
        >
          {t("builder.pictures.save")}
        </Button>
      </div>
    </PictureDialog>
  );
}
