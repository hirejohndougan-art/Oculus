/**
 * One picture, chosen from the archive or the site's media, or uploaded
 * (S-2950): the page builder's own picker behind a button, with what was
 * chosen beside it and a way to take it off again.
 */
import { Suspense, useEffect, useMemo, useState } from "react";
import { Pictures } from "../builder/blueprint/adapter/pictures";
import { Button } from "../components/ui";
import { screenWordsReady, t } from "../i18n";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import styles from "./ExhibitCard.module.css";
import type { CardPhoto } from "./exhibits";
import { lazyPart } from "../lazyScreen";

// The page builder's own picker, loaded once a picture is to be chosen.
const PicturePicker = lazyPart(async () => {
  const [picker] = await Promise.all([
    import("../builder/blueprint/adapter/PicturePicker"),
    // Its words are the builder's, which this screen has none of otherwise.
    import("../builder/words"),
  ]);
  await screenWordsReady();
  return { default: picker.PicturePicker };
});

const MAX_DESCRIPTION = 250;

/** Where a chosen picture is shown from; "" while there is none, or it isn't known yet. */
export function usePictureAddress(
  siteId: string,
  photo: CardPhoto | undefined,
): { readonly address: string; readonly pictures: Pictures } {
  const pictures = useMemo(() => new Pictures(siteId), [siteId]);
  const [, setKnown] = useState(0);
  const recordId = photo?.recordId;
  useEffect(() => {
    if (recordId === undefined) return undefined;
    let here = true;
    void pictures.know({ recordId }).then(() => {
      if (here) setKnown((n) => n + 1);
    });
    return () => {
      here = false;
    };
  }, [pictures, recordId]);
  const address =
    recordId !== undefined
      ? pictures.url({ recordId })
      : photo?.mediaId !== undefined
        ? pictures.url({ mediaId: photo.mediaId })
        : "";
  return { address, pictures };
}

export function ChoosePicture(props: {
  readonly siteId: string;
  /** What it is for, above the button, and a line of help. */
  readonly label: string;
  readonly help: string;
  readonly photo: CardPhoto | undefined;
  readonly onChange: (photo: CardPhoto | undefined) => void;
}) {
  const { siteId, label, help, photo, onChange } = props;
  const { address, pictures } = usePictureAddress(siteId, photo);
  const [picking, setPicking] = useState(false);
  return (
    <div role="group" aria-label={label}>
      <p>
        <strong>{label}</strong>
      </p>
      <p className={records.meta}>{help}</p>
      {photo === undefined ? null : (
        <div className={styles.photo}>
          <span className={styles.thumb}>
            {address === "" ? null : <img src={address} alt="" />}
          </span>
          <div className={styles.about}>
            <TextInput
              label={t("choose_picture.shows")}
              help={t("choose_picture.shows_help")}
              value={photo.description ?? ""}
              maxLength={MAX_DESCRIPTION}
              onChange={(description) => {
                onChange({ ...photo, description });
              }}
            />
          </div>
        </div>
      )}
      <div className={settings.row}>
        <Button
          variant="secondary"
          onPress={() => {
            setPicking(true);
          }}
        >
          {t(photo === undefined ? "choose_picture.choose" : "choose_picture.another")}
        </Button>
        {photo === undefined ? null : (
          <Button
            variant="secondary"
            onPress={() => {
              onChange(undefined);
            }}
          >
            {t("choose_picture.none")}
          </Button>
        )}
      </div>
      {picking ? (
        <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
          <PicturePicker
            siteId={siteId}
            pictures={pictures}
            title={label}
            onDone={(picked) => {
              setPicking(false);
              const [kind, id] = String(picked?.id ?? "").split(":");
              if (id === undefined) return;
              const description = (picked?.alt ?? "").slice(0, MAX_DESCRIPTION);
              onChange({
                ...(kind === "media" ? { mediaId: id } : { recordId: id }),
                ...(description === "" ? {} : { description }),
              });
            }}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
