/**
 * Files from Omeka S (T-121b, D-529), on an item's Files panel: paste an
 * Omeka S site's address and (optionally) a read-only API key, search its
 * items, open one, tick the media to copy, and copy their originals in as
 * scans of this item. The key stays in this page while it is open and is
 * sent only in the requests' bodies (`/api/omeka-files/…`); the server
 * checks the address, the person's permission and each file as an upload.
 * Rights: by default Omeka's rights words are kept as a note; the person
 * may ask for Omeka's rights address to become the statement instead.
 */
import { useState } from "react";
import { api, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "./Records.module.css";

interface ItemRow {
  readonly id: number;
  readonly title: string;
  readonly media: number;
}

interface MediaRow {
  readonly id: number;
  readonly title: string;
  readonly mediaType: string | null;
  readonly copyable: boolean;
  readonly rights: string;
}

interface CopyResult {
  readonly mediaId: number;
  readonly recordId?: string;
  readonly fileId?: string;
  readonly code?: string;
}

interface Props {
  readonly siteId: string;
  readonly recordId: string;
  readonly templateKey: string;
  readonly onCopied: () => void;
}

export function OmekaFiles(props: Props) {
  const [address, setAddress] = useState("");
  const [identity, setIdentity] = useState("");
  const [credential, setCredential] = useState("");
  const [search, setSearch] = useState("");
  /** The words the items shown were found with: "More" is their next page. */
  const [found, setFound] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<{ items: readonly ItemRow[]; more: boolean }>();
  const [item, setItem] = useState<{ id: number; title: string; rights: string }>();
  const [media, setMedia] = useState<readonly MediaRow[]>();
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [statement, setStatement] = useState(false);
  const [results, setResults] = useState<readonly CopyResult[]>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  const connection = () => ({
    address,
    ...(identity === "" ? {} : { keyIdentity: identity }),
    ...(credential === "" ? {} : { keyCredential: credential }),
  });

  async function step(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  /** Another site: nothing listed or ticked is of it (its numbers name other files). */
  function anotherSite() {
    setItems(undefined);
    setItem(undefined);
    setMedia(undefined);
    setChosen(new Set());
    setResults(undefined);
  }

  const list = (to: number, words: string) =>
    step(async () => {
      const reply = await api<{ items: ItemRow[]; more: boolean }>("/api/omeka-files/items", {
        body: { ...connection(), page: to, ...(words.trim() === "" ? {} : { search: words }) },
        site: props.siteId,
      });
      setItems(reply);
      setFound(words);
      setPage(to);
      setItem(undefined);
      setMedia(undefined);
      setResults(undefined);
    });

  const open = (id: number) =>
    step(async () => {
      const opened = await api<{
        item: { id: number; title: string; rights: string };
        media: MediaRow[];
      }>("/api/omeka-files/media", { body: { ...connection(), itemId: id }, site: props.siteId });
      setItem(opened.item);
      setMedia(opened.media);
      setChosen(new Set(opened.media.filter((m) => m.copyable).map((m) => m.id)));
      setResults(undefined);
    });

  const copy = () =>
    step(async () => {
      if (item === undefined) return;
      try {
        const done = await api<{ copied: number; results: CopyResult[] }>("/api/omeka-files/copy", {
          body: {
            ...connection(),
            itemId: item.id,
            mediaIds: [...chosen],
            recordId: props.recordId,
            templateKey: props.templateKey,
            rights: { mode: statement ? "statement" : "note" },
          },
          site: props.siteId,
        });
        setResults(done.results);
        // Copied ones are let go, so pressing again tries only those that
        // failed and never copies a file twice (S-1737).
        const copied = new Set(
          done.results.filter((r) => r.fileId !== undefined).map((r) => r.mediaId),
        );
        setChosen((all) => new Set([...all].filter((id) => !copied.has(id))));
      } finally {
        // Some may have come though the answer didn't: the list shows which.
        props.onCopied();
      }
    });

  const titleOf = (id: number) => media?.find((m) => m.id === id)?.title ?? String(id);

  return (
    <section aria-labelledby="omeka-files-title" className={styles.panel}>
      <h3 id="omeka-files-title">{t("omeka_files.title")}</h3>
      <p className={styles.meta}>{t("omeka_files.lead")}</p>
      <Field
        label={t("omeka_files.address")}
        name="omeka-files-address"
        value={address}
        onChange={(value) => {
          setAddress(value);
          anotherSite();
        }}
        maxLength={2000}
      />
      <Field
        label={t("omeka_files.key_identity")}
        name="omeka-files-key-identity"
        value={identity}
        onChange={setIdentity}
        autoComplete="off"
        maxLength={200}
        help={t("omeka_files.key_help")}
      />
      <Field
        label={t("omeka_files.key_credential")}
        name="omeka-files-key-credential"
        type="password"
        value={credential}
        onChange={setCredential}
        autoComplete="off"
        maxLength={200}
      />
      <Field
        label={t("omeka_files.search")}
        name="omeka-files-search"
        value={search}
        onChange={setSearch}
        maxLength={200}
      />
      <div className={styles.actions}>
        <Button
          variant="secondary"
          isDisabled={busy || address.trim() === ""}
          onPress={() => void list(1, search)}
        >
          {t("omeka_files.find")}
        </Button>
      </div>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {items === undefined || item !== undefined ? null : items.items.length === 0 ? (
        <p className={styles.meta}>{t("omeka_files.no_items")}</p>
      ) : (
        <>
          <ul className={styles.uploads} aria-label={t("omeka_files.items")}>
            {items.items.map((i) => (
              <li key={i.id} className={styles.upload}>
                <Button variant="link" isDisabled={busy} onPress={() => void open(i.id)}>
                  {i.title}
                </Button>
                <span className={styles.meta}>
                  {t("omeka_files.media_count", { count: i.media })}
                </span>
              </li>
            ))}
          </ul>
          <div className={styles.actions}>
            {page > 1 ? (
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => void list(page - 1, found)}
              >
                {t("omeka_files.previous")}
              </Button>
            ) : null}
            {items.more ? (
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => void list(page + 1, found)}
              >
                {t("omeka_files.more")}
              </Button>
            ) : null}
          </div>
        </>
      )}
      {item === undefined || media === undefined ? null : (
        <div>
          <h4>{item.title}</h4>
          {media.length === 0 ? (
            <p className={styles.meta}>{t("omeka_files.no_media")}</p>
          ) : (
            <ul className={styles.uploads} aria-label={t("omeka_files.media")}>
              {media.map((m) => (
                <li key={m.id} className={styles.upload}>
                  <label>
                    <input
                      type="checkbox"
                      disabled={!m.copyable || busy}
                      checked={chosen.has(m.id)}
                      onChange={(e) => {
                        const next = new Set(chosen);
                        if (e.target.checked) next.add(m.id);
                        else next.delete(m.id);
                        setChosen(next);
                      }}
                    />{" "}
                    {m.title}
                  </label>
                  <span className={styles.meta}>
                    {m.copyable ? (m.mediaType ?? "") : t("omeka_files.no_original")}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {item.rights === "" ? null : (
            <p className={styles.meta}>
              {t("omeka_files.rights_in_omeka", { rights: item.rights })}
            </p>
          )}
          <label>
            <input
              type="checkbox"
              checked={statement}
              onChange={(e) => {
                setStatement(e.target.checked);
              }}
            />{" "}
            {t("omeka_files.rights_statement")}
          </label>
          <p className={styles.meta}>{t("omeka_files.rights_note")}</p>
          <div className={styles.actions}>
            <Button
              variant="primary"
              isDisabled={busy || chosen.size === 0 || chosen.size > 20}
              onPress={() => void copy()}
            >
              {t("omeka_files.copy", { count: chosen.size })}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                setItem(undefined);
                setMedia(undefined);
                setResults(undefined);
              }}
            >
              {t("omeka_files.back")}
            </Button>
          </div>
          {chosen.size > 20 ? <Note tone="amber">{t("omeka_files.too_many")}</Note> : null}
        </div>
      )}
      {results === undefined ? null : (
        <ul className={styles.uploads} aria-label={t("omeka_files.results")} role="status">
          {results.map((r) => (
            <li key={r.mediaId} className={styles.upload}>
              <span className={styles.uploadName}>{titleOf(r.mediaId)}</span>
              <span className={styles.meta}>
                {r.fileId !== undefined
                  ? t("omeka_files.copied")
                  : t("omeka_files.not_copied", { code: r.code ?? "error" })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
