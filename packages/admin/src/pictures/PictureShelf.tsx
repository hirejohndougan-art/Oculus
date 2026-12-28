/**
 * The media browser's shelf (S-2810; John's mockups of 2026-12-27): search,
 * the folders, and the pictures or a list of them. The Pictures tab manages
 * them with it; the page builder's picker chooses one.
 */
import { useId, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { serverWords } from "../api";
import "../builder/words";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import { PictureImage } from "./PictureImage";
import {
  mayShow,
  removeFolder,
  saveFolder,
  sizeText,
  useText,
  type Library,
  type Picture,
} from "./sources";
import styles from "./Browser.module.css";

/** What the shelf shows: a folder's ID, or one of these. */
export type Shelf = "all" | "archive" | "unused" | "unanswered" | (string & {});

/** The mark before "Add pictures" and "New folder", as on the mockups. */
export function PlusMark() {
  return (
    <svg className={styles.plus} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M8 2v12M2 8h12" />
    </svg>
  );
}

const FIXED = ["all", "archive", "unused", "unanswered"] as const;
/** How many are drawn at first, and with each press for more. */
const PAGE = 60;

function on(shelf: Shelf, picture: Picture): boolean {
  switch (shelf) {
    case "all":
      return true;
    case "archive":
      return picture.record !== undefined;
    case "unused":
      return picture.uses.length === 0;
    case "unanswered":
      return picture.media !== undefined && !mayShow(picture.media.citation);
    default:
      return picture.folderId === shelf;
  }
}

/** Every word someone may look for it by. */
function wordsOf(picture: Picture): string {
  const c = picture.media?.citation;
  return [
    picture.name,
    picture.media?.description,
    ...[c?.creator, c?.date, c?.holder, c?.credit],
    ...picture.uses.map(useText),
  ]
    .filter((w) => w !== undefined)
    .join(" ")
    .toLowerCase();
}

function NameFolder(props: {
  readonly siteId: string;
  readonly id?: string;
  readonly name: string;
  readonly done: (id?: string) => void;
}) {
  const queries = useQueryClient();
  const [name, setName] = useState(props.name);
  const save = useMutation({
    mutationFn: () => saveFolder(props.siteId, props.id, name.trim()),
    onSuccess: async (folder) => {
      await queries.invalidateQueries({ queryKey: ["site-media", props.siteId] });
      props.done(folder.id);
    },
  });
  return (
    <form
      className={styles.folderForm}
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() !== "" && !save.isPending) save.mutate();
      }}
    >
      <TextInput
        label={t("builder.pictures.folder_name")}
        value={name}
        onChange={setName}
        maxLength={60}
        autoFocus
      />
      <div className={styles.row}>
        <Button type="submit" variant="primary" isDisabled={name.trim() === "" || save.isPending}>
          {t("builder.pictures.save")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            props.done();
          }}
        >
          {t("builder.pictures.cancel")}
        </Button>
      </div>
      {save.error === null ? null : (
        <Note tone="amber" alert>
          {serverWords(save.error)}
        </Note>
      )}
    </form>
  );
}

/** The folder being looked at: another name, or taken away. */
function FolderTools(props: {
  readonly siteId: string;
  readonly folder: { readonly id: string; readonly name: string };
  readonly gone: () => void;
}) {
  const { siteId, folder } = props;
  const queries = useQueryClient();
  const [doing, setDoing] = useState<"rename" | "remove">();
  const remove = useMutation({
    mutationFn: () => removeFolder(siteId, folder.id),
    onSuccess: async () => {
      props.gone();
      await queries.invalidateQueries({ queryKey: ["site-media", siteId] });
    },
  });
  if (doing === "rename")
    return (
      <NameFolder
        siteId={siteId}
        id={folder.id}
        name={folder.name}
        done={() => {
          setDoing(undefined);
        }}
      />
    );
  if (doing === "remove")
    return (
      <div className={styles.ask} role="group" aria-label={t("builder.pictures.remove_folder")}>
        <p>{t("builder.pictures.remove_folder_ask", { name: folder.name })}</p>
        <div className={styles.row}>
          <Button
            variant="primary"
            isDisabled={remove.isPending}
            onPress={() => {
              remove.mutate();
            }}
          >
            {t("builder.pictures.remove_folder")}
          </Button>
          <Button
            variant="secondary"
            autoFocus
            onPress={() => {
              setDoing(undefined);
            }}
          >
            {t("builder.pictures.keep_folder")}
          </Button>
        </div>
        {remove.error === null ? null : (
          <Note tone="amber" alert>
            {serverWords(remove.error)}
          </Note>
        )}
      </div>
    );
  return (
    <div className={styles.row}>
      <Button
        variant="link"
        onPress={() => {
          setDoing("rename");
        }}
      >
        {t("builder.pictures.rename_folder")}
      </Button>
      <Button
        variant="link"
        onPress={() => {
          setDoing("remove");
        }}
      >
        {t("builder.pictures.remove_folder")}
      </Button>
    </div>
  );
}

export function PictureShelf(props: {
  readonly siteId: string;
  readonly library: Library;
  readonly shelf: Shelf;
  readonly onShelf: (shelf: Shelf) => void;
  readonly chosen: string | undefined;
  readonly onChoose: (picture: Picture) => void;
  /** Folders can be made, renamed and taken away, and the pictures listed: the Pictures tab. */
  readonly manage?: boolean;
  /** Beside the search box. */
  readonly tools?: ReactNode;
  /** In place of the pictures, or after them. */
  readonly instead?: ReactNode;
  readonly beside?: ReactNode;
}) {
  const { siteId, library, shelf, chosen, onChoose, manage = false } = props;
  const [words, setWords] = useState("");
  const [asList, setAsList] = useState(false);
  const [most, setMost] = useState(PAGE);
  const [naming, setNaming] = useState(false);
  const shelfId = useId();
  const go = (next: Shelf) => {
    setMost(PAGE);
    props.onShelf(next);
  };
  const count = (of: Shelf) => library.pictures.filter((p) => on(of, p)).length;
  const label = (of: (typeof FIXED)[number]) => t(`builder.pictures.shelf.${of}`);
  // Nothing to answer, nothing to say about it.
  const fixed = FIXED.filter((one) => one !== "unanswered" || count(one) > 0 || shelf === one);
  const looked = words.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = library.pictures.filter(
    (p) => on(shelf, p) && looked.every((word) => wordsOf(p).includes(word)),
  );
  const shown = found.slice(0, most);
  const folder = library.folders.find((f) => f.id === shelf);
  const shelfButton = (of: Shelf, name: string) => (
    <li key={of}>
      <button
        type="button"
        className={styles.shelf}
        aria-current={of === shelf ? "true" : undefined}
        onClick={() => {
          go(of);
        }}
      >
        <span>{name}</span>
        <span className={styles.count}>{count(of)}</span>
      </button>
    </li>
  );
  const held = (p: Picture) => p.media !== undefined && !mayShow(p.media.citation);
  return (
    <div className={`${styles.browser ?? ""} ${manage ? "" : (styles.picking ?? "")}`}>
      <div className={styles.top}>
        <TextInput
          className={styles.search}
          label={t("builder.pictures.find")}
          value={words}
          maxLength={200}
          onChange={(next) => {
            setWords(next);
            setMost(PAGE);
          }}
        />
        {manage ? (
          <div className={styles.views} role="group" aria-label={t("builder.pictures.show_as")}>
            {([false, true] as const).map((list) => (
              <button
                key={String(list)}
                type="button"
                aria-pressed={asList === list}
                onClick={() => {
                  setAsList(list);
                }}
              >
                {list ? t("builder.pictures.as_list") : t("builder.pictures.as_pictures")}
              </button>
            ))}
          </div>
        ) : null}
        {/* On a phone, and in the picker, the folders are one list to choose from. */}
        <div className={styles.shelfChoice}>
          <label htmlFor={shelfId}>{t("builder.pictures.show")}</label>
          <select
            id={shelfId}
            value={shelf}
            onChange={(event) => {
              go(event.target.value);
            }}
          >
            {fixed.map((one) => (
              <option key={one} value={one}>
                {`${label(one)} (${String(count(one))})`}
              </option>
            ))}
            {library.folders.length === 0 ? null : (
              <optgroup label={t("builder.pictures.folders")}>
                {library.folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {`${f.name} (${String(count(f.id))})`}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
        {props.tools}
      </div>
      <div className={styles.body}>
        <nav className={styles.shelves} aria-label={t("builder.pictures.shelves")}>
          <ul>{fixed.map((one) => shelfButton(one, label(one)))}</ul>
          {library.folders.length === 0 && !manage ? null : (
            <h2 className={styles.foldersTitle}>{t("builder.pictures.folders")}</h2>
          )}
          <ul>{library.folders.map((f) => shelfButton(f.id, f.name))}</ul>
        </nav>
        {manage ? (
          <div className={styles.folderTools}>
            {naming ? (
              <NameFolder
                siteId={siteId}
                name=""
                done={(id) => {
                  setNaming(false);
                  if (id !== undefined) go(id);
                }}
              />
            ) : (
              <Button
                variant="link"
                onPress={() => {
                  setNaming(true);
                }}
              >
                <PlusMark />
                {t("builder.pictures.new_folder")}
              </Button>
            )}
            {folder === undefined ? null : (
              <FolderTools
                key={folder.id}
                siteId={siteId}
                folder={folder}
                gone={() => {
                  go("all");
                }}
              />
            )}
          </div>
        ) : null}
        <div className={styles.pictures}>
          {props.instead ?? (
            <>
              <p className="visually-hidden" role="status">
                {t("builder.pictures.found", { count: found.length })}
              </p>
              {found.length === 0 ? (
                <p>
                  {library.pictures.length === 0
                    ? t("builder.pictures.none")
                    : t("builder.pictures.none_here")}
                </p>
              ) : asList ? (
                <div className={styles.scroll}>
                  <table className={styles.list}>
                    <thead>
                      <tr>
                        {(["picture", "name", "used", "folder", "size"] as const).map((c) => (
                          <th key={c} scope="col">
                            {t(`builder.pictures.column.${c}`)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((p) => (
                        <tr key={p.key}>
                          <td>
                            <PictureImage siteId={siteId} picture={p} alt="" />
                          </td>
                          <th scope="row">
                            <button
                              type="button"
                              className={styles.rowName}
                              aria-pressed={p.key === chosen}
                              onClick={() => {
                                onChoose(p);
                              }}
                            >
                              {p.name}
                            </button>
                            {held(p) ? <small>{t("builder.pictures.needs_source")}</small> : null}
                          </th>
                          <td>
                            {p.uses.length === 0
                              ? t("builder.pictures.nowhere")
                              : t("builder.pictures.places", { count: p.uses.length })}
                          </td>
                          <td>{library.folders.find((f) => f.id === p.folderId)?.name ?? ""}</td>
                          <td>
                            {p.media === undefined
                              ? t("builder.pictures.its_record")
                              : sizeText(p.media.size)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <ul className={styles.tiles} aria-label={t("builder.pictures.pictures")}>
                  {shown.map((p) => (
                    <li key={p.key}>
                      <button
                        type="button"
                        className={styles.tile}
                        aria-pressed={p.key === chosen}
                        onClick={() => {
                          onChoose(p);
                        }}
                      >
                        <PictureImage siteId={siteId} picture={p} alt="" />
                        <span>{p.name}</span>
                        {held(p) ? <small>{t("builder.pictures.needs_source")}</small> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {found.length > most ? (
                <Button
                  variant="secondary"
                  onPress={() => {
                    setMost(most + PAGE);
                  }}
                >
                  {t("builder.pictures.more", { count: Math.min(PAGE, found.length - most) })}
                </Button>
              ) : null}
            </>
          )}
        </div>
        {props.beside}
      </div>
    </div>
  );
}
