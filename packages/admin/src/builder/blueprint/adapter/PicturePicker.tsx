/**
 * The picture picker of the page builder (T-199c): one of the site's own
 * pictures, a new one, or a record's image. The page keeps the picture by
 * its ID, never its address (D-634).
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { api, problemText, uploadFile } from "../../../api";
import { Button, Note } from "../../../components/ui";
import { t } from "../../../i18n";
import { RecordPicker, type Picked } from "../../../records/RecordPicker";
import { TextInput } from "../../../records/controls";
import type { SiteMedia } from "../../../sitedesign/types";
import type { PickedMedia } from "../wp";
import styles from "./PicturePicker.module.css";
import type { Pictures } from "./pictures";

const usable = (m: SiteMedia) => m.scan === "clean" || m.scan === "not_scanned";

export function PicturePicker(props: {
  readonly siteId: string;
  readonly pictures: Pictures;
  readonly title: string;
  /** Undefined when the person closes the picker without choosing. */
  readonly onDone: (picked: PickedMedia | undefined) => void;
}) {
  const { siteId, pictures, onDone } = props;
  const path = `/api/sites/${encodeURIComponent(siteId)}/media`;
  const media = useQuery({
    queryKey: ["site-media", siteId, "picker"],
    enabled: !pictures.shownOnly,
    queryFn: async () => (await api<{ media: readonly SiteMedia[] }>(path)).media,
  });
  const [record, setRecord] = useState<Picked>();
  const [noPicture, setNoPicture] = useState(false);
  const [file, setFile] = useState<File>();
  const [description, setDescription] = useState("");

  const chooseMedia = (m: SiteMedia) => {
    onDone({ id: `media:${m.id}`, url: pictures.url({ mediaId: m.id }), alt: m.description });
  };
  const upload = useMutation({
    mutationFn: async (picked: File) =>
      (
        await uploadFile<{ media: SiteMedia }>(
          `${path}?description=${encodeURIComponent(description.trim())}`,
          picked,
          { site: siteId },
        )
      ).media,
    onSuccess: chooseMedia,
  });
  const fromRecord = useMutation({
    mutationFn: async (picked: Picked) => {
      const picture = { recordId: picked.id };
      await pictures.know(picture);
      return { url: pictures.url(picture), picked };
    },
    onSuccess: ({ url, picked }) => {
      if (url === "") setNoPicture(true);
      else onDone({ id: `record:${picked.id}`, url, alt: "" });
    },
  });

  return (
    <ModalOverlay
      className={styles.overlay}
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) onDone(undefined);
      }}
    >
      <Modal className={styles.modal}>
        <Dialog className={styles.dialog}>
          <Heading slot="title" className={styles.title}>
            {props.title}
          </Heading>
          {pictures.shownOnly ? null : (
            <>
              <h3>{t("builder.bp.pick.site")}</h3>
              {media.error !== null && (
                <Note tone="amber" alert>
                  {problemText(media.error)}
                </Note>
              )}
              {media.data === undefined ? (
                media.error === null && <p role="status">{t("common.loading")}</p>
              ) : media.data.filter(usable).length === 0 ? (
                <p>{t("builder.bp.pick.none")}</p>
              ) : (
                <ul className={styles.grid}>
                  {media.data.filter(usable).map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        className={styles.picture}
                        onClick={() => {
                          chooseMedia(m);
                        }}
                      >
                        <img src={pictures.url({ mediaId: m.id })} alt="" loading="lazy" />
                        <span>{m.description}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <h3>{t("builder.bp.pick.new")}</h3>
              <form
                className={styles.form}
                onSubmit={(event: SubmitEvent) => {
                  event.preventDefault();
                  if (file !== undefined) upload.mutate(file);
                }}
              >
                <label className={styles.file}>
                  {t("builder.bp.pick.file")}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) => {
                      setFile(event.target.files?.[0]);
                    }}
                  />
                </label>
                <TextInput
                  label={t("builder.bp.pick.shows")}
                  value={description}
                  onChange={setDescription}
                  maxLength={250}
                  isRequired
                />
                <Button
                  type="submit"
                  variant="secondary"
                  isDisabled={file === undefined || description.trim() === "" || upload.isPending}
                >
                  {t("builder.bp.pick.add")}
                </Button>
              </form>
              {upload.error !== null && (
                <Note tone="amber" alert>
                  {problemText(upload.error)}
                </Note>
              )}
            </>
          )}
          <h3>{t("builder.bp.pick.record")}</h3>
          <RecordPicker
            label={t("builder.bp.pick.record_label")}
            source={pictures.shownOnly ? "shown" : "records"}
            siteId={siteId}
            value={record}
            onChange={(picked) => {
              setRecord(picked);
              setNoPicture(false);
            }}
          />
          {pictures.fromOtherSites && record === undefined && (
            <>
              <p>{t("builder.bp.pick.other_sites")}</p>
              <RecordPicker
                label={t("builder.bp.pick.other_sites_label")}
                siteId={siteId}
                source="other_sites"
                value={undefined}
                onChange={(picked) => {
                  setRecord(picked);
                  setNoPicture(false);
                }}
              />
            </>
          )}
          {record !== undefined && (
            <Button
              variant="secondary"
              isDisabled={fromRecord.isPending}
              onPress={() => {
                fromRecord.mutate(record);
              }}
            >
              {t("builder.bp.pick.use_record")}
            </Button>
          )}
          {noPicture && (
            <Note tone="amber" alert>
              {t("builder.bp.pick.no_picture")}
            </Note>
          )}
          <div className={styles.foot}>
            <Button
              variant="link"
              onPress={() => {
                onDone(undefined);
              }}
            >
              {t("builder.bp.pick.cancel")}
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
