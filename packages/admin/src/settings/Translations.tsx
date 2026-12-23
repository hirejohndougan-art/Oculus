/**
 * System settings › Languages (S-469, D-793): the words of Oculus in another
 * language, as a file someone fills in, and the check of the file that comes
 * back. A person reads each new or changed text beside the English, ticks
 * the ones they accept and downloads those as a file for whoever builds
 * Oculus. Everything happens in this browser: the file is read as data,
 * nothing is sent, stored or installed, and a word changes only with an
 * update of Oculus.
 */
import { useEffect, useRef, useState } from "react";
import {
  TRANSLATION_LIMITS,
  exportTranslations,
  importTranslations,
  translationChanges,
  type MessageCatalog,
  type TranslationChange,
  type TranslationImport,
} from "@oculus/core/i18n";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { languageChoices, languageName } from "../languageNames";
import { Choice } from "../records/controls";
import records from "../records/Records.module.css";
import styles from "./Settings.module.css";

/** How many proposed texts one page shows. */
export const CHANGES_PER_PAGE = 50;
/** How many refused texts are listed; the rest are counted. */
const PROBLEMS_SHOWN = 100;

interface Words {
  readonly english: MessageCatalog;
  /** The language's texts so far; empty when it has none. */
  readonly current: MessageCatalog;
}

/** All of Oculus's words, a file of their own, fetched when this page needs them. */
async function wordsOf(language: string): Promise<Words> {
  const all = await import("@oculus/core/all-words");
  return { english: all.ALL_ENGLISH, current: (await all.loadWholeCatalog(language)) ?? {} };
}

function save(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

const NOT_ENGLISH = (): ReturnType<typeof languageChoices> =>
  languageChoices().filter((l) => l.id !== "en");

export function Translations() {
  const [language, setLanguage] = useState("es");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [progress, setProgress] = useState<{ of: string; done: number; all: number }>();
  const [checked, setChecked] = useState<Checked>();

  // How far the chosen language is.
  useEffect(() => {
    let left = false;
    wordsOf(language)
      .then(({ english, current }) => {
        if (left) return;
        const keys = Object.keys(english);
        setProgress({
          of: language,
          done: keys.filter((k) => Object.hasOwn(current, k)).length,
          all: keys.length,
        });
      })
      .catch(() => {
        if (!left) setFailed(true);
      });
    return () => {
      left = true;
    };
  }, [language]);

  /** One thing at a time; a failure to fetch the words says so. */
  async function run(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const download = () =>
    run(async () => {
      const { english, current } = await wordsOf(language);
      save(`oculus-${language}.json`, exportTranslations(language, english, current));
    });

  const check = (file: File) =>
    run(async () => {
      setChecked(undefined);
      // Four bytes a character at most: a file past that isn't read at all.
      const text = file.size > TRANSLATION_LIMITS.fileChars * 4 ? undefined : await file.text();
      const { english } = await wordsOf("en");
      const result: TranslationImport =
        text === undefined
          ? { ok: false, problems: [t("admin.settings.translations.too_large")] }
          : importTranslations(text, english);
      if (!result.ok) {
        setChecked({ name: file.name, result, english, changes: [] });
        return;
      }
      const { current } = await wordsOf(result.language);
      const changes = translationChanges(english, current, result.catalog);
      setChecked({ name: file.name, result, english, changes });
    });

  return (
    <>
      <div className={records.panel}>
        <h2 className={records.sectionTitle}>{t("admin.settings.translations.title")}</h2>
        <p>{t("admin.settings.translations.lead")}</p>
        {failed ? (
          <div role="alert">
            <Note tone="amber">{t("admin.settings.translations.words_not_fetched")}</Note>
          </div>
        ) : null}
        <h3>{t("admin.settings.translations.get_a_file")}</h3>
        <Choice
          label={t("admin.settings.translations.language")}
          value={language}
          options={NOT_ENGLISH()}
          onChange={setLanguage}
        />
        <p className={records.meta} role="status">
          {progress?.of !== language
            ? failed
              ? ""
              : t("admin.settings.translations.counting")
            : t("admin.settings.translations.done_so_far", {
                done: progress.done,
                all: progress.all,
                language: languageName(language),
              })}
        </p>
        <p className={records.meta}>{t("admin.settings.translations.how_to_fill_it_in")}</p>
        <div className={records.actions}>
          <Button variant="primary" isDisabled={busy} onPress={() => void download()}>
            {t("admin.settings.translations.download", { language: languageName(language) })}
          </Button>
        </div>
      </div>
      <div className={records.panel}>
        <h2 className={records.sectionTitle}>{t("admin.settings.translations.check_a_file")}</h2>
        <p>{t("admin.settings.translations.check_lead")}</p>
        <label htmlFor="translations-file">{t("admin.settings.translations.file")}</label>
        <input
          id="translations-file"
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            // The same file may be chosen again once it is corrected.
            event.target.value = "";
            if (file !== undefined) void check(file);
          }}
        />
        {busy ? <p role="status">{t("admin.settings.translations.working")}</p> : null}
        {checked === undefined ? null : <Result key={checked.name} checked={checked} />}
      </div>
    </>
  );
}

interface Checked {
  readonly name: string;
  readonly result: TranslationImport;
  readonly english: MessageCatalog;
  readonly changes: readonly TranslationChange[];
}

function Result(props: { readonly checked: Checked }) {
  const { name, result, english, changes } = props.checked;
  const [accepted, setAccepted] = useState<ReadonlySet<string>>(new Set());
  const [page, setPage] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const problems = (
    <ul className={records.issues}>
      {result.problems.slice(0, PROBLEMS_SHOWN).map((p, i) => (
        <li key={i}>{p}</li>
      ))}
    </ul>
  );
  const title = (
    <h3 ref={heading} tabIndex={-1}>
      {t("admin.settings.translations.result_of", { name })}
    </h3>
  );
  if (!result.ok) {
    return (
      <>
        {title}
        <div role="alert">
          <Note tone="amber">
            {t("admin.settings.translations.not_read")}
            {problems}
          </Note>
        </div>
      </>
    );
  }
  const { language } = result;
  const pages = Math.max(1, Math.ceil(changes.length / CHANGES_PER_PAGE));
  const shown = changes.slice(page * CHANGES_PER_PAGE, (page + 1) * CHANGES_PER_PAGE);
  const set = (keys: readonly string[], on: boolean) => {
    setAccepted((before) => {
      const next = new Set(before);
      for (const key of keys)
        if (on) next.add(key);
        else next.delete(key);
      return next;
    });
  };
  const allHere = shown.every((c) => accepted.has(c.key));
  const downloadAccepted = () => {
    const of = (pick: (c: TranslationChange) => string): MessageCatalog =>
      Object.fromEntries(
        changes.filter((c) => accepted.has(c.key)).map((c) => [c.key, pick(c)] as const),
      );
    save(
      `oculus-${language}-accepted.json`,
      exportTranslations(
        language,
        of((c) => english[c.key] ?? ""),
        of((c) => c.after),
      ),
    );
  };
  return (
    <>
      {title}
      <p role="status">
        {t("admin.settings.translations.summary", {
          language: languageName(language),
          changes: changes.length,
          refused: result.problems.length,
          untranslated: result.untranslated,
        })}
      </p>
      {result.problems.length === 0 ? null : (
        <details>
          <summary>
            {t("admin.settings.translations.refused_texts", { count: result.problems.length })}
          </summary>
          {problems}
          {result.problems.length > PROBLEMS_SHOWN ? (
            <p>
              {t("admin.settings.translations.and_more", {
                count: result.problems.length - PROBLEMS_SHOWN,
              })}
            </p>
          ) : null}
        </details>
      )}
      {changes.length === 0 ? null : (
        <>
          <p>{t("admin.settings.translations.read_each")}</p>
          <div className={records.tableWrap}>
            <table className={records.table}>
              <caption className={records.meta}>
                {t("admin.settings.translations.page_of", { page: page + 1, pages })}
              </caption>
              <thead>
                <tr>
                  <th scope="col">
                    <label className={styles.check}>
                      <input
                        type="checkbox"
                        checked={allHere}
                        onChange={(event) => {
                          set(
                            shown.map((c) => c.key),
                            event.target.checked,
                          );
                        }}
                      />{" "}
                      {t("admin.settings.translations.accept_this_page")}
                    </label>
                  </th>
                  <th scope="col">{t("admin.settings.translations.english")}</th>
                  <th scope="col">{t("admin.settings.translations.now")}</th>
                  <th scope="col">{t("admin.settings.translations.proposed")}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.key}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={t("admin.settings.translations.accept_one", { text: c.after })}
                        checked={accepted.has(c.key)}
                        onChange={(event) => {
                          set([c.key], event.target.checked);
                        }}
                      />
                    </td>
                    <td lang="en" title={c.key}>
                      {c.english}
                    </td>
                    <td lang={language} dir="auto">
                      {c.before ?? t("admin.settings.translations.none_yet")}
                    </td>
                    <td lang={language} dir="auto">
                      {c.after}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages === 1 ? null : (
            <div className={records.pager}>
              <Button
                variant="secondary"
                isDisabled={page === 0}
                onPress={() => {
                  setPage(page - 1);
                }}
              >
                {t("admin.settings.translations.previous")}
              </Button>
              <Button
                variant="secondary"
                isDisabled={page + 1 >= pages}
                onPress={() => {
                  setPage(page + 1);
                }}
              >
                {t("admin.settings.translations.next")}
              </Button>
            </div>
          )}
          <p className={records.meta}>{t("admin.settings.translations.not_kept")}</p>
          <div className={records.actions}>
            <Button variant="primary" isDisabled={accepted.size === 0} onPress={downloadAccepted}>
              {t("admin.settings.translations.download_accepted", { count: accepted.size })}
            </Button>
          </div>
        </>
      )}
    </>
  );
}
