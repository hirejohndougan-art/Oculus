/** Where one of the site's own pictures came from, asked or changed (S-2760, S-2810). */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { PictureCitation } from "@oculus/core/picture-citation";
import { serverWords } from "../api";
import { Note } from "../components/ui";
import { t } from "../i18n";
import type { SiteMedia } from "../sitedesign/types";
import { Halves, Shows } from "./AddPicture";
import { CitationForm } from "./CitationForm";
import { PictureDialog } from "./PictureDialog";
import { citeMedia, contentOf, usable } from "./sources";
import styles from "./Pictures.module.css";

export function SourceDialog(props: {
  readonly siteId: string;
  readonly media: SiteMedia;
  /** Just added, and not described yet. */
  readonly fresh?: boolean;
  readonly close: () => void;
  readonly saved: (media: SiteMedia) => Promise<void>;
}) {
  const { siteId, media } = props;
  const [shows, setShows] = useState(props.fresh === true ? "" : media.description);
  const [citation, setCitation] = useState<PictureCitation>(media.citation);
  const save = useMutation({
    mutationFn: () => citeMedia(siteId, media, shows.trim(), citation),
    onSuccess: (saved) => props.saved(saved),
  });
  return (
    <PictureDialog title={t("builder.pictures.source_title")} close={props.close}>
      <div className={styles.panel}>
        <Halves
          back={props.close}
          addWords={t("builder.pictures.save")}
          ready={shows.trim() !== ""}
          busy={save.isPending}
          add={() => {
            save.mutate();
          }}
          left={
            <>
              {usable(media) ? (
                <img
                  className={styles.preview}
                  src={`${contentOf(siteId, media.id)}?v=${String(media.version)}`}
                  alt=""
                />
              ) : null}
              <Shows value={shows} onChange={setShows} />
            </>
          }
          right={
            <>
              <CitationForm
                value={citation}
                onChange={setCitation}
                why={t("builder.bp.pick.why_site")}
              />
              {save.error === null ? null : (
                <Note tone="amber" alert>
                  {serverWords(save.error)}
                </Note>
              )}
            </>
          }
        />
      </div>
    </PictureDialog>
  );
}
