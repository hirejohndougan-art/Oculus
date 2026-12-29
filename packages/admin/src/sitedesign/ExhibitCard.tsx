/**
 * An exhibit's card (S-1320; John, 2026-12-26: "each exhibit has a card
 * builder where you choose the photo or photos that are featured, the name,
 * the brief text, the style and it creates the card people click"), on the
 * exhibit's workspace, with a preview beside it. Kept with the exhibit, so it
 * is drafted and published with it; the Exhibit Card element shows it. Only
 * what is chosen is kept, so the rest follows the exhibit's own words.
 */
import { Suspense, useEffect, useState, type CSSProperties, type SubmitEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Pictures } from "../builder/blueprint/adapter/pictures";
import { Button } from "../components/ui";
import { screenWordsReady, t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { useSaved } from "./saved";
import { useExhibit } from "./ExhibitBar";
import styles from "./ExhibitCard.module.css";
import { without, type CardPhoto, type ExhibitCard } from "./exhibits";
import { Saving, type ExhibitWork } from "./exhibitWork";
import { reasonsAt } from "./links";
import { lazyPart } from "../lazyScreen";

// The page builder's own picker, loaded once a photo is to be chosen.
const PicturePicker = lazyPart(async () => {
  const [picker] = await Promise.all([
    import("../builder/blueprint/adapter/PicturePicker"),
    // Its words are the builder's, which this screen has none of otherwise.
    import("../builder/words"),
  ]);
  await screenWordsReady();
  return { default: picker.PicturePicker };
});

/** Core's limits (exhibit-card.ts; a test compares them). */
export const CARD = { photos: 6, name: 100, text: 160, button: 40, description: 250 } as const;

const STYLES = ["top", "side", "label"] as const;
const TONES = ["dark", "light"] as const;
const KEEP = ["top", "middle", "bottom"] as const;
const STYLE_NAMES = {
  top: "exhibit.card.style_top",
  side: "exhibit.card.style_side",
  label: "exhibit.card.style_label",
} as const;
const TONE_NAMES = {
  dark: "exhibit.card.tone_dark",
  light: "exhibit.card.tone_light",
} as const;
const KEEP_NAMES = {
  top: "exhibit.card.keep_top",
  middle: "exhibit.card.keep_middle",
  bottom: "exhibit.card.keep_bottom",
} as const;
const POSITION = { top: "50% 0", middle: "50% 50%", bottom: "50% 100%" } as const;

/** What was chosen, as it is kept: nothing for what follows the exhibit. */
export function pickedCard(row: {
  readonly photos: readonly CardPhoto[];
  readonly name: string;
  readonly text: string;
  readonly button: string;
  readonly style: (typeof STYLES)[number];
  readonly tone: (typeof TONES)[number];
  readonly site: boolean;
}): ExhibitCard {
  const words = (key: "name" | "text" | "button") =>
    row[key].trim() === "" ? {} : { [key]: row[key].trim() };
  return {
    ...(row.photos.length === 0
      ? {}
      : {
          photos: row.photos.map((p) => ({
            ...without(p, "description", "focus"),
            ...((p.description ?? "").trim() === ""
              ? {}
              : { description: (p.description ?? "").trim() }),
            ...(p.focus === undefined || p.focus === "middle" ? {} : { focus: p.focus }),
          })),
        }),
    ...words("name"),
    ...words("text"),
    ...words("button"),
    ...(row.style === "top" ? {} : { style: row.style }),
    ...(row.tone === "dark" ? {} : { tone: row.tone }),
    ...(row.site ? { colors: "site" as const } : {}),
  };
}

export function ExhibitCardTab(props: { readonly work: ExhibitWork }) {
  const { siteId, exhibit, exhibitOnly, save, reload } = props.work;
  const { card = {} } = exhibit;
  const [row, setRow] = useState({
    photos: card.photos ?? [],
    name: card.name ?? "",
    text: card.text ?? "",
    button: card.button ?? "",
    style: card.style ?? ("top" as const),
    tone: card.tone ?? ("dark" as const),
    site: card.colors === "site",
  });
  const { saved, changed, sent, done } = useSaved();
  const [picking, setPicking] = useState(false);
  const [pictures] = useState(() => new Pictures(siteId, false, exhibitOnly));
  // Drawn again once the records' pictures have been looked up.
  const [, setKnown] = useState(0);
  const { photos } = row;
  useEffect(() => {
    let here = true;
    void pictures.know(photos).then(() => {
      if (here) setKnown((n) => n + 1);
    });
    return () => {
      here = false;
    };
  }, [pictures, photos]);
  const sending = useMutation({
    mutationFn: () => {
      const next = pickedCard(row);
      return save({
        ...without(exhibit, "card"),
        ...(Object.keys(next).length === 0 ? {} : { card: next }),
      });
    },
    onSuccess: () => {
      done();
    },
  });
  const change = (part: Partial<typeof row>) => {
    changed();
    setRow((old) => ({ ...old, ...part }));
  };
  const at = (...path: (string | number)[]) =>
    reasonsAt(sending.error, ["pages", "exhibits", 0, "card", ...path]);
  const addressOf = (p: CardPhoto): string =>
    p.recordId !== undefined
      ? pictures.url({ recordId: p.recordId })
      : p.mediaId !== undefined
        ? pictures.url({ mediaId: p.mediaId })
        : "";
  const withPhoto = (n: number, part: Partial<CardPhoto>) => {
    change({ photos: photos.map((p, i) => (i === n ? { ...p, ...part } : p)) });
  };
  return (
    <div className={styles.both}>
      <form
        className={records.panel}
        aria-labelledby="exhibit-card"
        onSubmit={(event: SubmitEvent) => {
          event.preventDefault();
          sent();
          sending.mutate();
        }}
      >
        <h2 id="exhibit-card" className={records.sectionTitle}>
          {t("exhibit.tab.card")}
        </h2>
        <p>{t("exhibit.card.lead")}</p>
        <h3>{t("exhibit.card.photos")}</h3>
        <p className={records.meta}>{t("exhibit.card.photos_help", { n: CARD.photos })}</p>
        {photos.length === 0 ? null : (
          <ol className={styles.photos}>
            {photos.map((p, n) => {
              const src = addressOf(p);
              return (
                <li key={`${p.recordId ?? p.mediaId ?? ""}-${String(n)}`} className={styles.photo}>
                  <span className={styles.thumb}>
                    {src === "" ? (
                      <span>{t("exhibit.card.photo_n", { n: n + 1 })}</span>
                    ) : (
                      <img
                        src={src}
                        alt={t("exhibit.card.photo_n", { n: n + 1 })}
                        style={{ objectPosition: POSITION[p.focus ?? "middle"] }}
                      />
                    )}
                  </span>
                  <div className={styles.about}>
                    <TextInput
                      label={t("exhibit.card.shows", { n: n + 1 })}
                      help={t("exhibit.card.shows_help")}
                      value={p.description ?? ""}
                      maxLength={CARD.description}
                      errors={at("photos", n, "description")}
                      onChange={(description) => {
                        withPhoto(n, { description });
                      }}
                    />
                    <div className={settings.row}>
                      <Choice
                        label={t("exhibit.card.keep")}
                        value={p.focus ?? "middle"}
                        options={KEEP.map((id) => ({ id, label: t(KEEP_NAMES[id]) }))}
                        onChange={(value) => {
                          withPhoto(n, { focus: KEEP.find((k) => k === value) ?? "middle" });
                        }}
                      />
                    </div>
                    <div className={records.actions}>
                      {n === 0 ? null : (
                        <Button
                          variant="link"
                          onPress={() => {
                            const next = [...photos];
                            next.splice(n - 1, 0, ...next.splice(n, 1));
                            change({ photos: next });
                          }}
                        >
                          {t("exhibit.card.earlier", { n: n + 1 })}
                        </Button>
                      )}
                      <Button
                        variant="link"
                        onPress={() => {
                          change({ photos: photos.filter((_, i) => i !== n) });
                        }}
                      >
                        {t("exhibit.card.remove", { n: n + 1 })}
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {photos.length >= CARD.photos ? null : (
          <div className={records.actions}>
            <Button
              variant="secondary"
              onPress={() => {
                setPicking(true);
              }}
            >
              {t("exhibit.card.add_photo")}
            </Button>
          </div>
        )}
        <h3>{t("exhibit.card.words")}</h3>
        <TextInput
          label={t("exhibit.card.name")}
          help={t("exhibit.card.name_help")}
          value={row.name}
          maxLength={CARD.name}
          errors={at("name")}
          onChange={(name) => {
            change({ name });
          }}
        />
        <TextInput
          label={t("exhibit.card.text")}
          help={t("exhibit.card.text_help")}
          multiline
          value={row.text}
          maxLength={CARD.text}
          errors={at("text")}
          onChange={(text) => {
            change({ text });
          }}
        />
        <TextInput
          label={t("exhibit.card.button")}
          help={t("exhibit.card.button_help")}
          value={row.button}
          maxLength={CARD.button}
          errors={at("button")}
          onChange={(button) => {
            change({ button });
          }}
        />
        <h3>{t("exhibit.card.look")}</h3>
        <div className={settings.row}>
          <Choice
            label={t("exhibit.card.style")}
            value={row.style}
            options={STYLES.map((id) => ({ id, label: t(STYLE_NAMES[id]) }))}
            onChange={(value) => {
              change({ style: STYLES.find((s) => s === value) ?? "top" });
            }}
          />
          {row.style === "label" ? null : (
            <Choice
              label={t("exhibit.card.tone")}
              value={row.tone}
              options={TONES.map((id) => ({ id, label: t(TONE_NAMES[id]) }))}
              onChange={(value) => {
                change({ tone: value === "light" ? "light" : "dark" });
              }}
            />
          )}
          {exhibit.look === undefined && !row.site ? null : (
            <Choice
              label={t("exhibit.card.colors")}
              value={row.site ? "site" : "own"}
              options={[
                { id: "own", label: t("exhibit.card.colors_own") },
                { id: "site", label: t("exhibit.card.colors_site") },
              ]}
              onChange={(value) => {
                change({ site: value === "site" });
              }}
            />
          )}
        </div>
        <Saving
          error={sending.error}
          saved={saved}
          busy={sending.isPending}
          reload={reload}
          words={t("exhibit.card.save")}
        />
      </form>
      <Preview
        work={props.work}
        row={row}
        photo={photos[0]}
        src={photos[0] === undefined ? "" : addressOf(photos[0])}
      />
      {picking ? (
        <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
          <PicturePicker
            siteId={siteId}
            pictures={pictures}
            title={t("exhibit.card.pick_title")}
            addWords={t("exhibit.card.pick_add")}
            onDone={(picked) => {
              setPicking(false);
              const [kind, id] = String(picked?.id ?? "").split(":");
              if (id === undefined) return;
              const description = (picked?.alt ?? "").slice(0, CARD.description);
              change({
                photos: [
                  ...photos,
                  {
                    ...(kind === "media" ? { mediaId: id } : { recordId: id }),
                    ...(description === "" ? {} : { description }),
                  },
                ],
              });
            }}
          />
        </Suspense>
      ) : null}
    </div>
  );
}

/** The card as visitors will see it, in the exhibit's colours or the site's. */
function Preview(props: {
  readonly work: ExhibitWork;
  readonly row: {
    readonly name: string;
    readonly text: string;
    readonly button: string;
    readonly style: (typeof STYLES)[number];
    readonly tone: (typeof TONES)[number];
    readonly site: boolean;
  };
  readonly photo: CardPhoto | undefined;
  readonly src: string;
}) {
  const { work, row, photo, src } = props;
  const { exhibit } = work;
  const site = useExhibit(work.siteId, exhibit.id).data?.siteLook;
  const c =
    site === undefined ? undefined : { ...site.colors, ...(row.site ? {} : exhibit.look?.colors) };
  const ground = row.style === "label" ? "label" : row.tone;
  const vars = (
    c === undefined
      ? {}
      : ground === "dark"
        ? {
            "--ground": c.headerBackground,
            "--words": c.headerText,
            "--name": c.headerText,
            "--go": c.headerText,
          }
        : {
            "--ground": ground === "label" ? c.page : c.surface,
            "--words": c.text,
            "--name": c.heading,
            "--go": c.link,
          }
  ) as CSSProperties;
  const text = row.text.trim() || (exhibit.summary ?? "");
  return (
    <section className={records.panel} aria-labelledby="exhibit-card-preview">
      <h2 id="exhibit-card-preview" className={records.sectionTitle}>
        {t("exhibit.card.preview")}
      </h2>
      <div className={styles.frame}>
        <div className={styles.card} data-style={row.style} style={vars}>
          <div className={styles.picture}>
            {src === "" ? (
              <span>{t("exhibit.card.no_photo")}</span>
            ) : (
              <img
                src={src}
                alt={photo?.description ?? ""}
                style={{ objectPosition: POSITION[photo?.focus ?? "middle"] }}
              />
            )}
          </div>
          <div className={styles.words}>
            <strong>{row.name.trim() || exhibit.title}</strong>
            {text === "" ? null : <span>{text}</span>}
            <span className={styles.go}>{row.button.trim() || t("exhibit.card.go")}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
