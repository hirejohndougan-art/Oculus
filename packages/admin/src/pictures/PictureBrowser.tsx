/**
 * Design › Pictures: the media browser (S-2810; John, 2026-12-27: "the media
 * part needs to have a media browser"; mockups Media, Media-add and
 * Media-phone in design/2026-12-27-mockups/design-area). The site's own
 * pictures and the archive's that it uses or keeps, in one place: found,
 * filed, added, renamed, turned, replaced and taken away. All of it at once,
 * outside the design's draft, as files are (D-149).
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { problemText } from "../api";
import "../builder/words";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { AddPictures } from "./AddPictures";
import { PicturePanel } from "./PicturePanel";
import { PictureShelf, PlusMark, type Shelf } from "./PictureShelf";
import { libraryKey, readLibrary } from "./sources";

export function PictureBrowser(props: {
  readonly siteId: string;
  readonly publicOrigin: string | null | undefined;
}) {
  const { siteId } = props;
  const library = useQuery({
    queryKey: libraryKey(siteId),
    queryFn: () => readLibrary(siteId),
  });
  const [shelf, setShelf] = useState<Shelf>("all");
  const [chosen, setChosen] = useState<string>();
  const [adding, setAdding] = useState(false);
  if (library.data === undefined)
    return library.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(library.error)}
      </Note>
    );
  const picture = adding ? undefined : library.data.pictures.find((p) => p.key === chosen);
  const folder = library.data.folders.find((f) => f.id === shelf);
  return (
    <PictureShelf
      manage
      siteId={siteId}
      library={library.data}
      shelf={shelf}
      onShelf={(next) => {
        setShelf(next);
        setAdding(false);
      }}
      chosen={chosen}
      onChoose={(one) => {
        // Pressed again, its details close: on a phone they are over the pictures.
        setChosen(one.key === chosen ? undefined : one.key);
      }}
      tools={
        <Button
          variant="primary"
          expanded={adding}
          onPress={() => {
            setAdding(!adding);
          }}
        >
          <PlusMark />
          {t("builder.pictures.add")}
        </Button>
      }
      {...(adding
        ? {
            instead: (
              <AddPictures
                key={folder?.id ?? "none"}
                siteId={siteId}
                folderId={folder?.id ?? null}
                done={() => {
                  setAdding(false);
                }}
              />
            ),
          }
        : {})}
      {...(picture === undefined
        ? {}
        : {
            beside: (
              <PicturePanel
                key={picture.key}
                siteId={siteId}
                publicOrigin={props.publicOrigin}
                library={library.data}
                picture={picture}
                close={() => {
                  setChosen(undefined);
                }}
              />
            ),
          })}
    />
  );
}
