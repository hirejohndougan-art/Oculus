/**
 * Design › Media (T-088e3, D-171): the site's own images for its pages
 * (banners, pictures for its own pages), separate from the catalog's files.
 * Listed newest first (`GET /api/sites/:id/media`), added with a required
 * text description (`POST …/media?description=`, the bytes as an upload;
 * PNG, JPEG or WebP, at most 5 MB), described again from the version read
 * (`PUT …/media/:id/description`, If-Match), and removed after asking
 * (`DELETE …/media/:id`). Media change at once, outside the design draft
 * (files are D-149's exception, as the logo). An image still being checked
 * for viruses, or one that failed, is not shown. Every value is plain text.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText, uploadFile } from "../api";
import { Button, Note } from "../components/ui";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import type { SiteMedia } from "./types";
import { t } from "../i18n";

export function siteMediaKey(siteId: string) {
  return ["site", siteId, "media"] as const;
}

/** "14 KB", "3.1 MB": a file's size for people. */
function sizeText(bytes: number): string {
  if (bytes < 1024) return t("admin.sitedesign.media_tab.bytes_bytes", { bytes });
  if (bytes < 1024 * 1024)
    return t("admin.sitedesign.media_tab.to_fixed_kb", { toFixed: (bytes / 1024).toFixed(0) });
  return t("admin.sitedesign.media_tab.to_fixed_mb", {
    toFixed: (bytes / (1024 * 1024)).toFixed(1),
  });
}

const KIND: Readonly<Record<string, string>> = {
  "image/png": "PNG",
  "image/jpeg": "JPEG",
  "image/webp": "WebP",
};

export function MediaTab(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const path = `/api/sites/${encodeURIComponent(siteId)}/media`;
  const media = useQuery({
    queryKey: siteMediaKey(siteId),
    queryFn: async () => (await api<{ media: SiteMedia[] }>(path)).media,
  });
  const [file, setFile] = useState<File>();
  const [description, setDescription] = useState("");
  const [done, setDone] = useState<string>();
  // The file input is cleared by giving it a new key after an upload.
  const [inputKey, setInputKey] = useState(0);
  const upload = useMutation({
    mutationFn: (input: { file: File; description: string }) =>
      uploadFile<{ media: SiteMedia }>(
        `${path}?description=${encodeURIComponent(input.description)}`,
        input.file,
        { site: siteId },
      ),
    onSuccess: async () => {
      setDone(t("admin.sitedesign.media_tab.image_added"));
      setFile(undefined);
      setDescription("");
      setInputKey((k) => k + 1);
      await queries.invalidateQueries({ queryKey: siteMediaKey(siteId) });
    },
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setDone(undefined);
    if (file === undefined) return;
    upload.mutate({ file, description: description.trim() });
  }

  return (
    <>
      <section className={records.panel} aria-labelledby="media-add-title">
        <h2 id="media-add-title" className={records.sectionTitle}>
          {t("admin.sitedesign.media_tab.add_an_image")}
        </h2>
        <p className={records.meta}>{t("admin.sitedesign.media_tab.images_for_this_site_s")}</p>
        <form
          className={styles.logoForm}
          onSubmit={submit}
          aria-label={t("admin.sitedesign.media_tab.a_new_image")}
        >
          <label className={styles.fileLabel}>
            {t("admin.sitedesign.media_tab.image")}
            <input
              key={inputKey}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => {
                setFile(event.target.files?.[0]);
                setDone(undefined);
              }}
            />
          </label>
          <TextInput
            label={t("admin.sitedesign.media_tab.what_the_image_shows_in")}
            value={description}
            onChange={setDescription}
            maxLength={250}
            isRequired
          />
          <div className={records.actions}>
            <Button
              type="submit"
              variant="primary"
              isDisabled={upload.isPending || file === undefined || description.trim() === ""}
            >
              {upload.isPending
                ? t("admin.sitedesign.media_tab.adding")
                : t("admin.sitedesign.media_tab.add_image")}
            </Button>
          </div>
        </form>
        <Problems error={upload.error} />
        {done === undefined ? null : (
          <div aria-live="polite">
            <Note tone="green">{done}</Note>
          </div>
        )}
      </section>
      <section className={records.panel} aria-labelledby="media-list-title">
        <h2 id="media-list-title" className={records.sectionTitle}>
          {t("admin.sitedesign.media_tab.this_site_s_images")}
        </h2>
        {media.data === undefined ? (
          media.error === null ? (
            <p role="status">{t("admin.sitedesign.media_tab.loading")}</p>
          ) : (
            <Note tone="amber" alert>
              {problemText(media.error)}
            </Note>
          )
        ) : media.data.length === 0 ? (
          <p className={records.meta}>{t("admin.sitedesign.media_tab.no_images_yet")}</p>
        ) : (
          <ul className={styles.mediaList}>
            {media.data.map((item) => (
              <MediaItem key={item.id} siteId={siteId} path={path} item={item} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function MediaItem(props: {
  readonly siteId: string;
  readonly path: string;
  readonly item: SiteMedia;
}) {
  const { siteId, item } = props;
  const queries = useQueryClient();
  const itemPath = `${props.path}/${encodeURIComponent(item.id)}`;
  const [newDescription, setNewDescription] = useState<string>();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [done, setDone] = useState<string>();
  const refresh = () => queries.invalidateQueries({ queryKey: siteMediaKey(siteId) });
  const describe = useMutation({
    mutationFn: (text: string) =>
      api(`${itemPath}/description`, {
        method: "PUT",
        body: { description: text },
        ifMatch: item.version,
      }),
    onSuccess: async () => {
      setNewDescription(undefined);
      setDone(t("admin.sitedesign.media_tab.description_saved"));
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => api(itemPath, { method: "DELETE" }),
    onSuccess: refresh,
  });
  const shown = item.scan === "clean" || item.scan === "not_scanned";
  return (
    <li className={styles.mediaItem}>
      {shown ? (
        <img
          className={styles.mediaImage}
          src={`${itemPath}/content`}
          alt={item.description}
          width={item.width}
          height={item.height}
        />
      ) : (
        <p className={records.meta}>
          {item.scan === "infected"
            ? t("admin.sitedesign.media_tab.this_image_failed_the_virus")
            : t("admin.sitedesign.media_tab.this_image_is_being_checked")}
        </p>
      )}
      <div className={styles.mediaDetails}>
        <p className={records.meta}>
          {t("admin.sitedesign.media_tab.media_type_width_height_pixels_item", {
            mediaType: KIND[item.mediaType] ?? t("admin.sitedesign.media_tab.image"),
            width: item.width,
            height: item.height,
            item: sizeText(item.size),
          })}
        </p>
        {newDescription === undefined ? (
          <>
            <p>{item.description}</p>
            {confirmRemove ? (
              <div className={settings.row}>
                <span>{t("admin.sitedesign.media_tab.remove_this_image_pages_that")}</span>
                <Button
                  variant="primary"
                  isDisabled={remove.isPending}
                  onPress={() => {
                    remove.mutate();
                  }}
                >
                  {t("admin.sitedesign.media_tab.remove_it")}
                </Button>
                <Button
                  variant="secondary"
                  onPress={() => {
                    setConfirmRemove(false);
                  }}
                >
                  {t("admin.sitedesign.media_tab.keep_it")}
                </Button>
              </div>
            ) : (
              <div className={settings.row}>
                <Button
                  variant="secondary"
                  onPress={() => {
                    setNewDescription(item.description);
                    setDone(undefined);
                  }}
                >
                  {t("admin.sitedesign.media_tab.change_description")}
                </Button>
                <Button
                  variant="secondary"
                  onPress={() => {
                    setConfirmRemove(true);
                    setDone(undefined);
                  }}
                >
                  {t("admin.sitedesign.media_tab.remove")}
                </Button>
              </div>
            )}
          </>
        ) : (
          <form
            className={settings.row}
            onSubmit={(event) => {
              event.preventDefault();
              describe.mutate(newDescription.trim());
            }}
          >
            <TextInput
              className={settings.grow}
              label={t("admin.sitedesign.media_tab.the_image_s_description")}
              value={newDescription}
              onChange={setNewDescription}
              maxLength={250}
              isRequired
            />
            <Button type="submit" variant="primary" isDisabled={describe.isPending}>
              {t("admin.sitedesign.media_tab.save_description")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setNewDescription(undefined);
              }}
            >
              {t("admin.sitedesign.media_tab.cancel")}
            </Button>
          </form>
        )}
        <Problems error={describe.error ?? remove.error} />
        {done === undefined ? null : (
          <div aria-live="polite">
            <Note tone="green">{done}</Note>
          </div>
        )}
      </div>
    </li>
  );
}
