/**
 * Adding a picture to a page (S-2750 to S-2770; John's mockups of
 * 2026-12-27): from the archive, whose items bring their caption and source;
 * from the person's computer or another site's address, each asking where it
 * came from; or one this site already has.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Tab, TabList, TabPanel, Tabs } from "react-aria-components";
import type { PictureCitation } from "@oculus/core/picture-citation";
import { ApiError, api, problemText, serverWords } from "../api";
import type { Pictures } from "../builder/blueprint/adapter/pictures";
import type { PickedMedia } from "../builder/blueprint/wp";
import "../builder/words";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import type { SiteMedia } from "../sitedesign/types";
import { CitationForm, UnderPicture } from "./CitationForm";
import { PictureShelf, type Shelf } from "./PictureShelf";
import {
  MAX_PICTURE_BYTES,
  citeMedia,
  citedHere,
  contentOf,
  libraryKey,
  mayShow,
  pictureFromAddress,
  readLibrary,
  recordWords,
  removeMedia,
  uploadPicture,
  usable,
  type Picture,
  type RecordWords,
} from "./sources";
import styles from "./Pictures.module.css";

interface PanelProps {
  readonly siteId: string;
  readonly pictures: Pictures;
  readonly done: (picked: PickedMedia) => void;
  readonly back: () => void;
  /** What the button that takes it says; left out: "Add to the page". */
  readonly addWords?: string | undefined;
  /** This way alone, with no tabs: the media browser's own buttons lead to it (S-2810). */
  readonly only?: "archive" | "address";
}

/** A picture of the site's own, as the editor holds it. */
export function pickedMedia(siteId: string, media: SiteMedia): PickedMedia {
  const cited = citedHere(media.citation);
  return {
    id: `media:${media.id}`,
    url: contentOf(siteId, media.id),
    alt: media.description,
    ...(media.citation.title === undefined ? {} : { caption: media.citation.title }),
    ...(cited === undefined ? {} : { cited: { line: cited.line, entry: cited.entry } }),
    ...(mayShow(media.citation) ? {} : { held: true as const }),
  };
}

function Problem(props: { readonly error: unknown }) {
  return props.error === null || props.error === undefined ? null : (
    <Note tone="amber" alert>
      {serverWords(props.error)}
    </Note>
  );
}

/** The two halves of each tab, and its buttons. */
export function Halves(props: {
  readonly left: ReactNode;
  readonly right: ReactNode;
  readonly back: () => void;
  readonly add: () => void;
  readonly addWords: string | undefined;
  readonly ready: boolean;
  readonly busy?: boolean;
}) {
  return (
    <>
      <div className={styles.halves}>
        <div className={styles.left}>{props.left}</div>
        <div className={styles.right}>{props.right}</div>
      </div>
      <div className={styles.foot}>
        <Button variant="secondary" onPress={props.back}>
          {t("builder.bp.pick.back")}
        </Button>
        <Button
          variant="primary"
          isDisabled={!props.ready || props.busy === true}
          onPress={props.add}
        >
          {props.busy === true
            ? t("builder.bp.pick.adding")
            : (props.addWords ?? t("builder.bp.pick.add_to_page"))}
        </Button>
      </div>
    </>
  );
}

/* ---------------- from the archive ---------------- */

interface Found {
  readonly recordId: string;
  readonly title: string;
  readonly siteName?: string;
  /** Not public on this site, or on another: staff alone find it. */
  readonly unseen?: true;
}

/** `words` once they have stood still a moment. */
function useSettled(words: string): string {
  const [settled, setSettled] = useState(words);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(words.trim());
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [words]);
  return settled;
}

async function find(
  siteId: string,
  pictures: Pictures,
  words: string,
  unseen: boolean,
): Promise<readonly Found[]> {
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const q = encodeURIComponent(words);
  const [here, others, all] = await Promise.all([
    api<{ records: readonly Found[] }>(`${site}/shown-records?q=${q}`),
    pictures.fromOtherSites
      ? api<{ items: readonly (Found & { readonly siteName: string })[] }>(
          `${site}/other-sites?q=${q}`,
        ).catch(() => ({ items: [] }))
      : { items: [] },
    unseen
      ? api<{ records: readonly Found[] }>(`/api/records?q=${q}&limit=25`, { site: siteId })
      : { records: [] },
  ]);
  const known = new Map<string, Found>();
  for (const one of [
    ...here.records,
    ...others.items,
    ...all.records.map((r) => ({ recordId: r.recordId, title: r.title, unseen: true as const })),
  ])
    if (!known.has(one.recordId)) known.set(one.recordId, one);
  return [...known.values()];
}

/** One item found, with its picture; one with none to show can't be chosen. */
function Item(props: {
  readonly found: Found;
  readonly siteId: string;
  readonly pictures: Pictures;
  readonly chosen: boolean;
  readonly choose: () => void;
}) {
  const { found, siteId, pictures } = props;
  const [none, setNone] = useState(false);
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const id = encodeURIComponent(found.recordId);
  const own = useQuery({
    queryKey: ["picker", "unseen", siteId, found.recordId],
    enabled: found.unseen === true,
    queryFn: async () => {
      const picture = { recordId: found.recordId };
      await pictures.know(picture);
      return pictures.url(picture);
    },
  });
  const src =
    found.unseen === true
      ? own.data
      : found.siteName === undefined
        ? `${site}/shown-records/${id}/picture`
        : `${site}/other-sites/${id}/picture`;
  const empty = none || src === "";
  return (
    <li>
      <button
        type="button"
        className={styles.tile}
        aria-pressed={props.chosen}
        disabled={empty}
        onClick={props.choose}
      >
        {empty || src === undefined ? (
          <span className={styles.noPicture}>{empty ? t("builder.bp.pick.no_photo") : ""}</span>
        ) : (
          <img
            src={src}
            alt=""
            loading="lazy"
            onError={() => {
              setNone(true);
            }}
          />
        )}
        <span>{found.title}</span>
        {found.siteName === undefined ? null : (
          <small>{t("builder.bp.pick.on_site", { site: found.siteName })}</small>
        )}
        {found.unseen === true ? <small>{t("builder.bp.pick.not_public")}</small> : null}
      </button>
    </li>
  );
}

/**
 * What an item says of itself on a page, for the person to check, and how it
 * is taken: its caption may be changed, its source is its record's.
 */
function useArchiveItem(
  siteId: string,
  pictures: Pictures,
  chosen: Found | undefined,
  done: (picked: PickedMedia) => void,
) {
  const [caption, setCaption] = useState<{ readonly of: string; readonly words: string }>();
  const said = useQuery({
    queryKey: ["picker", "source", siteId, chosen?.recordId],
    enabled: chosen !== undefined && chosen.unseen !== true,
    retry: false,
    queryFn: () => recordWords(siteId, chosen?.recordId ?? ""),
  });
  // One visitors can't see has nothing public to say of itself yet but its name.
  const unseen =
    chosen?.unseen === true || (said.error instanceof ApiError && said.error.status === 404);
  const own: RecordWords | undefined =
    chosen !== undefined && unseen
      ? { caption: chosen.title, source: "", entry: chosen.title.slice(0, 500) }
      : said.data;
  const shown =
    caption !== undefined && caption.of === chosen?.recordId ? caption.words : (own?.caption ?? "");
  const take = useMutation({
    mutationFn: async (of: { readonly item: Found; readonly words: RecordWords }) => {
      const picture = { recordId: of.item.recordId };
      await pictures.know(picture);
      return { url: pictures.url(picture), ...of };
    },
    onSuccess: ({ url, item, words: { source, entry } }) => {
      if (url === "") return;
      done({
        id: `record:${item.recordId}`,
        url,
        alt: item.title.slice(0, 250),
        caption: shown.trim(),
        ...(source === "" ? {} : { source }),
        entry,
      });
    },
  });
  return {
    ready: chosen !== undefined && own !== undefined,
    busy: take.isPending,
    add: () => {
      if (chosen !== undefined && own !== undefined) take.mutate({ item: chosen, words: own });
    },
    words:
      own === undefined ? (
        said.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(said.error)}
          </Note>
        )
      ) : (
        <div className={styles.questions}>
          <div>
            <h3 className={styles.heading}>{t("builder.bp.pick.citation")}</h3>
            <p className={styles.small}>{t("builder.bp.pick.filled_in")}</p>
          </div>
          <TextInput
            label={t("builder.bp.pick.caption")}
            value={shown}
            onChange={(words) => {
              setCaption({ of: chosen?.recordId ?? "", words });
            }}
            maxLength={500}
          />
          {unseen ? (
            <Note tone="amber">{t("builder.bp.pick.unseen_source")}</Note>
          ) : (
            <Note tone="green">
              <strong>{t("builder.bp.pick.from_record")}</strong>
              <br />
              {own.source}
              <br />
              {t("builder.bp.pick.links_there")}
            </Note>
          )}
          {take.data?.url === "" && take.data.item.recordId === chosen?.recordId && (
            <Note tone="amber" alert>
              {t("builder.bp.pick.no_picture")}
            </Note>
          )}
          <UnderPicture caption={shown} source={own.source === "" ? undefined : own.source} />
        </div>
      ),
  };
}

function FromArchive({ siteId, pictures, done, back, addWords }: PanelProps) {
  const [words, setWords] = useState("");
  const [unseen, setUnseen] = useState(false);
  const [chosen, setChosen] = useState<Found>();
  const asked = useSettled(words);
  const found = useQuery({
    queryKey: ["picker", "archive", siteId, asked, unseen],
    enabled: asked !== "",
    placeholderData: keepPreviousData,
    queryFn: () => find(siteId, pictures, asked, unseen),
  });
  const item = useArchiveItem(siteId, pictures, chosen, done);
  return (
    <Halves
      back={back}
      addWords={addWords}
      ready={item.ready}
      busy={item.busy}
      add={item.add}
      left={
        <>
          <TextInput
            label={t("builder.bp.pick.find")}
            value={words}
            onChange={setWords}
            maxLength={200}
            autoFocus
          />
          <Problem error={found.error} />
          {asked === "" ? (
            <p className={styles.small}>{t("builder.bp.pick.find_help")}</p>
          ) : found.data === undefined ? (
            found.error === null && <p role="status">{t("common.loading")}</p>
          ) : found.data.length === 0 ? (
            <p role="status">{t("builder.bp.pick.nothing_found")}</p>
          ) : (
            <ul className={styles.tiles} aria-label={t("builder.bp.pick.found")}>
              {found.data.map((one) => (
                <Item
                  key={one.recordId}
                  found={one}
                  siteId={siteId}
                  pictures={pictures}
                  chosen={one.recordId === chosen?.recordId}
                  choose={() => {
                    setChosen(one);
                  }}
                />
              ))}
            </ul>
          )}
          {pictures.shownOnly ? null : (
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={unseen}
                onChange={(event) => {
                  setUnseen(event.target.checked);
                }}
              />
              {t("builder.bp.pick.also_unseen")}
            </label>
          )}
          <p className={styles.small}>{t("builder.bp.pick.only_public")}</p>
        </>
      }
      right={
        chosen === undefined ? (
          <p className={styles.small}>{t("builder.bp.pick.choose_first")}</p>
        ) : (
          item.words
        )
      }
    />
  );
}

/* ---------------- a picture's own questions ---------------- */

export function Shows(props: {
  readonly value: string;
  readonly onChange: (words: string) => void;
}) {
  return (
    <TextInput
      label={t("builder.bp.pick.what_it_shows")}
      help={t("builder.bp.pick.what_it_shows_help")}
      value={props.value}
      onChange={(words) => {
        props.onChange(words.replace(/[\r\n]+/g, " "));
      }}
      maxLength={250}
      multiline
      isRequired
    />
  );
}

/** The file as an address the page may show (its security policy allows no `blob:`). */
function useFilePicture(file: File | undefined): string | undefined {
  const [shown, setShown] = useState<{ readonly file: File; readonly url: string }>();
  useEffect(() => {
    if (file === undefined) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setShown({ file, url: reader.result });
    };
    reader.readAsDataURL(file);
    return () => {
      reader.onload = null;
    };
  }, [file]);
  return shown?.file === file ? shown?.url : undefined;
}

/** Takes a copy back off the server when the picker closes without it, whichever way it closes. */
function useUnlessKept(siteId: string) {
  const copy = useRef<SiteMedia>(undefined);
  const drop = (media: SiteMedia | undefined) => {
    if (media !== undefined) void removeMedia(siteId, media.id).catch(() => undefined);
  };
  useEffect(
    () => () => {
      const left = copy.current;
      if (left !== undefined) void removeMedia(siteId, left.id).catch(() => undefined);
    },
    [siteId],
  );
  return {
    /** The copy there is now, in place of the one before. */
    take: (media: SiteMedia) => {
      drop(copy.current);
      copy.current = media;
    },
    keep: () => {
      copy.current = undefined;
    },
  };
}

function Upload({ siteId, pictures, done, back, addWords }: PanelProps) {
  const queries = useQueryClient();
  const copy = useUnlessKept(siteId);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [file, setFile] = useState<File>();
  const [shows, setShows] = useState("");
  const [citation, setCitation] = useState<PictureCitation>({ permission: "unsure" });
  const tooLarge = (file?.size ?? 0) > MAX_PICTURE_BYTES;
  const preview = useFilePicture(tooLarge ? undefined : file);
  /** The file once it is there, so asking again only saves its citation. */
  const sent = useRef<{ readonly file: File; readonly media: SiteMedia }>(undefined);
  const add = useMutation({
    mutationFn: async (picked: File) => {
      if (sent.current?.file !== picked) {
        sent.current = { file: picked, media: await uploadPicture(siteId, picked, shows.trim()) };
        copy.take(sent.current.media);
      }
      return citeMedia(siteId, sent.current.media, shows.trim(), citation);
    },
    onSuccess: async (media) => {
      copy.keep();
      pictures.learn(media);
      await queries.invalidateQueries({ queryKey: ["site-media", siteId] });
      done(pickedMedia(siteId, media));
    },
  });
  return (
    <Halves
      back={back}
      addWords={addWords}
      ready={file !== undefined && !tooLarge && shows.trim() !== ""}
      busy={add.isPending}
      add={() => {
        if (file !== undefined) add.mutate(file);
      }}
      left={
        <>
          {preview === undefined ? null : <img className={styles.preview} src={preview} alt="" />}
          {file === undefined ? null : <p className={styles.fileName}>{file.name}</p>}
          <input
            ref={input}
            id={inputId}
            className={styles.hiddenFile}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label={t("builder.bp.pick.file")}
            onChange={(event) => {
              const next = event.target.files?.[0];
              if (next !== undefined) setFile(next);
              add.reset();
            }}
          />
          <label htmlFor={inputId} className={styles.fileButton}>
            {file === undefined
              ? t("builder.bp.pick.choose_file")
              : t("builder.bp.pick.another_file")}
          </label>
          {tooLarge ? (
            <Note tone="amber" alert>
              {t("builder.bp.pick.too_large")}
            </Note>
          ) : (
            <p className={styles.small}>{t("builder.bp.pick.file_help")}</p>
          )}
          <Shows value={shows} onChange={setShows} />
        </>
      }
      right={
        <>
          <CitationForm
            value={citation}
            onChange={setCitation}
            why={t("builder.bp.pick.why_upload")}
          />
          <Problem error={add.error} />
        </>
      }
    />
  );
}

function ByAddress({ siteId, pictures, done, back, addWords }: PanelProps) {
  const queries = useQueryClient();
  const [address, setAddress] = useState("");
  const [got, setGot] = useState<SiteMedia>();
  const [shows, setShows] = useState("");
  const [citation, setCitation] = useState<PictureCitation>({ permission: "unsure" });
  const copy = useUnlessKept(siteId);
  const get = useMutation({
    mutationFn: () => pictureFromAddress(siteId, address.trim()),
    onSuccess: (media) => {
      copy.take(media);
      setGot(media);
      setCitation(media.citation);
      setShows("");
    },
  });
  const add = useMutation({
    mutationFn: (media: SiteMedia) => citeMedia(siteId, media, shows.trim(), citation),
    onSuccess: async (media) => {
      copy.keep();
      pictures.learn(media);
      await queries.invalidateQueries({ queryKey: ["site-media", siteId] });
      done(pickedMedia(siteId, media));
    },
  });
  return (
    <Halves
      back={back}
      addWords={addWords}
      ready={got !== undefined && shows.trim() !== ""}
      busy={add.isPending}
      add={() => {
        if (got !== undefined) add.mutate(got);
      }}
      left={
        <>
          <form
            className={styles.address}
            onSubmit={(event) => {
              event.preventDefault();
              if (address.trim() !== "" && !get.isPending) get.mutate();
            }}
          >
            <TextInput
              label={t("builder.bp.pick.address")}
              help={t("builder.bp.pick.address_help")}
              value={address}
              onChange={setAddress}
              maxLength={2000}
            />
            <Button
              type="submit"
              variant="secondary"
              isDisabled={address.trim() === "" || get.isPending}
            >
              {get.isPending ? t("builder.bp.pick.getting") : t("builder.bp.pick.get")}
            </Button>
          </form>
          <Problem error={get.error} />
          {got === undefined ? null : (
            <>
              {usable(got) ? (
                <img className={styles.preview} src={contentOf(siteId, got.id)} alt="" />
              ) : null}
              <p role="status" className={styles.good}>
                {usable(got) ? t("builder.bp.pick.got") : t("builder.bp.pick.got_checking")}
              </p>
              <Shows value={shows} onChange={setShows} />
            </>
          )}
        </>
      }
      right={
        got === undefined ? (
          <p className={styles.small}>{t("builder.bp.pick.get_first")}</p>
        ) : (
          <>
            <CitationForm
              value={citation}
              onChange={setCitation}
              why={t("builder.bp.pick.why_address")}
            />
            <Problem error={add.error} />
          </>
        )
      }
    />
  );
}

/* ---------------- one the site already has ---------------- */

/** The media browser's own shelf (S-2810), to choose from. */
function OnSite({ siteId, pictures, done, back, addWords }: PanelProps) {
  const queries = useQueryClient();
  const library = useQuery({ queryKey: libraryKey(siteId), queryFn: () => readLibrary(siteId) });
  const [shelf, setShelf] = useState<Shelf>("all");
  const [chosen, setChosen] = useState<Picture>();
  const [shows, setShows] = useState("");
  const [citation, setCitation] = useState<PictureCitation>({});
  const { media, record } = chosen ?? {};
  const changed =
    media !== undefined &&
    (shows.trim() !== media.description ||
      JSON.stringify(citation) !== JSON.stringify(media.citation));
  const add = useMutation({
    mutationFn: async (one: SiteMedia) =>
      changed ? citeMedia(siteId, one, shows.trim(), citation) : one,
    onSuccess: async (one) => {
      pictures.learn(one);
      if (one !== media) await queries.invalidateQueries({ queryKey: ["site-media", siteId] });
      done(pickedMedia(siteId, one));
    },
  });
  // One of the archive's says of itself what it says from its own tab.
  const item = useArchiveItem(
    siteId,
    pictures,
    record === undefined ? undefined : { recordId: record.id, title: chosen?.name ?? "" },
    done,
  );
  return (
    <Halves
      back={back}
      addWords={addWords}
      ready={record !== undefined ? item.ready : media !== undefined && shows.trim() !== ""}
      busy={add.isPending || item.busy}
      add={() => {
        if (record !== undefined) item.add();
        else if (media !== undefined) add.mutate(media);
      }}
      left={
        library.data === undefined ? (
          library.error === null ? (
            <p role="status">{t("common.loading")}</p>
          ) : (
            <Problem error={library.error} />
          )
        ) : (
          <PictureShelf
            siteId={siteId}
            library={library.data}
            shelf={shelf}
            onShelf={setShelf}
            chosen={chosen?.key}
            onChoose={(one) => {
              setChosen(one);
              setShows(one.media?.description ?? "");
              setCitation(one.media?.citation ?? {});
              add.reset();
            }}
          />
        )
      }
      right={
        chosen === undefined ? (
          <p className={styles.small}>{t("builder.bp.pick.choose_first")}</p>
        ) : record !== undefined ? (
          item.words
        ) : (
          <>
            <Shows value={shows} onChange={setShows} />
            <CitationForm
              value={citation}
              onChange={setCitation}
              why={t("builder.bp.pick.why_site")}
            />
            <Problem error={add.error} />
          </>
        )
      }
    />
  );
}

/** Every way to add a picture; someone who may edit only an exhibit has the archive's (T-207f). */
export function AddPicture(props: PanelProps) {
  if (props.pictures.shownOnly || props.only !== undefined)
    return (
      <div className={styles.panel}>
        {props.only === "address" ? <ByAddress {...props} /> : <FromArchive {...props} />}
      </div>
    );
  const ways = [
    ["archive", t("builder.bp.pick.tab.archive"), FromArchive],
    ["upload", t("builder.bp.pick.tab.upload"), Upload],
    ["address", t("builder.bp.pick.tab.address"), ByAddress],
    ["site", t("builder.bp.pick.tab.site"), OnSite],
  ] as const;
  return (
    <Tabs className={styles.tabs ?? ""}>
      <TabList className={styles.tabList ?? ""} aria-label={t("builder.bp.pick.ways")}>
        {ways.map(([id, label]) => (
          <Tab key={id} id={id} className={styles.tab ?? ""}>
            {label}
          </Tab>
        ))}
      </TabList>
      {ways.map(([id, , Panel]) => (
        // What is filled in on one stays while another is looked at.
        <TabPanel key={id} id={id} shouldForceMount className={styles.panel ?? ""}>
          <Panel {...props} />
        </TabPanel>
      ))}
    </Tabs>
  );
}
