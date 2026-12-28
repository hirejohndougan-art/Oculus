/**
 * One picture's details in the media browser (S-2810): its name, where it is
 * used, where it came from, its folder and size, and what can be done with
 * it. The archive's stays its record's own: it is turned and replaced there.
 */
import { useId, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { serverWords } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import type { SiteMedia } from "../sitedesign/types";
import { PictureImage } from "./PictureImage";
import { SourceDialog } from "./SourceDialog";
import { TurnCrop } from "./TurnCrop";
import {
  MAX_PICTURE_BYTES,
  citeMedia,
  citedHere,
  dropArchive,
  filePicture,
  mayShow,
  recordWords,
  removeMedia,
  replaceMedia,
  sizeText,
  usable,
  useText,
  type Library,
  type Picture,
} from "./sources";
import styles from "./Browser.module.css";

export function PicturePanel(props: {
  readonly siteId: string;
  readonly publicOrigin: string | null | undefined;
  readonly library: Library;
  readonly picture: Picture;
  readonly close: () => void;
}) {
  const { siteId, picture, library } = props;
  const { media, record } = picture;
  const queries = useQueryClient();
  const refresh = () => queries.invalidateQueries({ queryKey: ["site-media", siteId] });
  const [name, setName] = useState(picture.name);
  const [open, setOpen] = useState<"crop" | "source" | "delete">();
  const [said, setSaid] = useState<string>();
  const file = useRef<HTMLInputElement>(null);
  const folderId = useId();
  const done = async (words: string) => {
    setOpen(undefined);
    setSaid(words);
    await refresh();
  };
  const rename = useMutation({
    mutationFn: (of: SiteMedia) =>
      citeMedia(siteId, of, of.description, { ...of.citation, title: name.trim() }),
    onSuccess: () => done(t("builder.pictures.renamed")),
  });
  const file_ = useMutation({
    mutationFn: (folder: string | null) => filePicture(siteId, picture.key, folder),
    onSuccess: () => done(t("builder.pictures.filed")),
  });
  const replace = useMutation({
    mutationFn: (input: { readonly of: SiteMedia; readonly file: File }) =>
      replaceMedia(siteId, input.of, input.file),
    onSuccess: () => done(t("builder.pictures.replaced")),
  });
  const remove = useMutation({
    mutationFn: async () => {
      if (media !== undefined) await removeMedia(siteId, media.id);
      else if (record !== undefined) await dropArchive(siteId, record.id);
    },
    onSuccess: async () => {
      props.close();
      await refresh();
    },
  });
  const words = useQuery({
    queryKey: ["picker", "source", siteId, record?.id],
    enabled: record !== undefined,
    retry: false,
    queryFn: () => recordWords(siteId, record?.id ?? ""),
  });
  const cited = media === undefined ? undefined : citedHere(media.citation);
  const held = media !== undefined && !mayShow(media.citation);
  const link =
    typeof props.publicOrigin !== "string"
      ? undefined
      : media === undefined
        ? `${props.publicOrigin}/records/${record?.id ?? ""}`
        : `${props.publicOrigin}/site/media/${media.id}`;
  const copy = async () => {
    if (link === undefined) return;
    try {
      await navigator.clipboard.writeText(link);
      setSaid(held ? t("builder.pictures.copied_held") : t("builder.pictures.copied"));
    } catch {
      setSaid(t("builder.pictures.copy_yourself", { link }));
    }
  };
  const error = rename.error ?? file_.error ?? replace.error ?? remove.error;
  const removable = media !== undefined || record?.kept === true;
  return (
    <section
      className={styles.panel}
      aria-label={t("builder.pictures.about", { name: picture.name })}
    >
      <div className={styles.panelPicture}>
        <PictureImage siteId={siteId} picture={picture} alt={media?.description ?? picture.name} />
      </div>
      {/* A phone's first line: its name and where it is used, beside the picture. */}
      <div className={styles.panelWords}>
        {media === undefined ? (
          <p className={styles.panelName}>{picture.name}</p>
        ) : (
          <form
            className={styles.rename}
            onSubmit={(event) => {
              event.preventDefault();
              if (name.trim() !== "" && name.trim() !== picture.name) rename.mutate(media);
            }}
          >
            <TextInput
              label={t("builder.pictures.name")}
              value={name}
              onChange={setName}
              maxLength={250}
            />
            {name.trim() === picture.name || name.trim() === "" ? null : (
              <Button type="submit" variant="secondary" isDisabled={rename.isPending}>
                {t("builder.pictures.save_name")}
              </Button>
            )}
          </form>
        )}
        <h3>{t("builder.pictures.where")}</h3>
        {picture.uses.length === 0 ? (
          <p>{t("builder.pictures.nowhere")}</p>
        ) : (
          <ul className={styles.uses}>
            {picture.uses.map((use, i) => (
              <li key={i}>{useText(use)}</li>
            ))}
          </ul>
        )}
      </div>
      <div className={styles.panelMore}>
        <h3>{t("builder.pictures.source")}</h3>
        {media === undefined ? (
          <p>
            {words.data === undefined
              ? t("builder.pictures.source_record")
              : t("builder.pictures.source_filled", {
                  source: words.data.source.replace(/^[^:]*:\s*/, ""),
                })}
          </p>
        ) : (
          <>
            <p>{cited?.entry ?? t("builder.pictures.no_source")}</p>
            {held ? <p className={styles.held}>{t("builder.bp.pick.stays_off")}</p> : null}
            <Button
              variant="link"
              onPress={() => {
                setOpen("source");
              }}
            >
              {t("builder.pictures.change_source")}
            </Button>
          </>
        )}
        <h3>{t("builder.pictures.size")}</h3>
        <p>
          {media === undefined
            ? t("builder.pictures.its_record")
            : t("builder.pictures.size_of", {
                size: sizeText(media.size),
                width: media.width,
                height: media.height,
              })}
        </p>
        <div className={styles.choice}>
          <label htmlFor={folderId}>{t("builder.pictures.folder")}</label>
          <select
            id={folderId}
            value={picture.folderId ?? ""}
            disabled={file_.isPending}
            onChange={(event) => {
              file_.mutate(event.target.value === "" ? null : event.target.value);
            }}
          >
            <option value="">{t("builder.pictures.no_folder")}</option>
            {library.folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className={styles.doing}>
        {media === undefined ? (
          <TextLink href={`/sites/${siteId}/records/${record?.id ?? ""}`}>
            {t("builder.pictures.open_record")}
          </TextLink>
        ) : (
          <>
            <Button
              variant="secondary"
              isDisabled={!usable(media)}
              onPress={() => {
                setOpen("crop");
              }}
            >
              {t("builder.pictures.turn_crop")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={replace.isPending}
              onPress={() => file.current?.click()}
            >
              {replace.isPending ? t("builder.bp.pick.adding") : t("builder.pictures.replace")}
            </Button>
            <input
              ref={file}
              hidden
              type="file"
              accept="image/png,image/jpeg,image/webp"
              aria-label={t("builder.pictures.replace_file")}
              onChange={(event) => {
                const next = event.target.files?.[0];
                event.target.value = "";
                if (next === undefined) return;
                if (next.size > MAX_PICTURE_BYTES) setSaid(t("builder.bp.pick.too_large"));
                else replace.mutate({ of: media, file: next });
              }}
            />
          </>
        )}
        <Button variant="secondary" isDisabled={link === undefined} onPress={() => void copy()}>
          {t("builder.pictures.copy_link")}
        </Button>
        {removable ? (
          <Button
            variant="secondary"
            onPress={() => {
              setOpen("delete");
            }}
          >
            <span className={styles.danger}>
              {media === undefined ? t("builder.pictures.take_out") : t("builder.pictures.delete")}
            </span>
          </Button>
        ) : null}
      </div>
      {open === "delete" ? (
        <div
          className={styles.ask}
          role="group"
          aria-label={t("builder.pictures.delete_ask_title")}
        >
          <p>
            {media === undefined
              ? t("builder.pictures.take_out_ask")
              : picture.uses.length === 0
                ? t("builder.pictures.delete_unused")
                : t("builder.pictures.delete_used", { count: picture.uses.length })}
          </p>
          {media === undefined || picture.uses.length === 0 ? null : (
            <ul className={styles.uses}>
              {picture.uses.map((use, i) => (
                <li key={i}>{useText(use)}</li>
              ))}
            </ul>
          )}
          <div className={styles.row}>
            <Button
              variant="primary"
              isDisabled={remove.isPending}
              onPress={() => {
                remove.mutate();
              }}
            >
              {media === undefined
                ? t("builder.pictures.take_it_out")
                : t("builder.pictures.delete_it")}
            </Button>
            <Button
              variant="secondary"
              autoFocus
              onPress={() => {
                setOpen(undefined);
              }}
            >
              {t("builder.pictures.keep_it")}
            </Button>
          </div>
        </div>
      ) : null}
      {error === null ? null : (
        <Note tone="amber" alert>
          {serverWords(error)}
        </Note>
      )}
      <div role="status">{said === undefined ? null : <Note tone="green">{said}</Note>}</div>
      {open === "crop" && media !== undefined ? (
        <TurnCrop
          siteId={siteId}
          media={media}
          name={picture.name}
          used={picture.uses.length}
          close={() => {
            setOpen(undefined);
          }}
          saved={() => done(t("builder.pictures.crop.saved"))}
        />
      ) : null}
      {open === "source" && media !== undefined ? (
        <SourceDialog
          siteId={siteId}
          media={media}
          close={() => {
            setOpen(undefined);
          }}
          saved={() => done(t("builder.pictures.source_saved"))}
        />
      ) : null}
    </section>
  );
}
