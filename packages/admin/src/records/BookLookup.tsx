/**
 * "Look up this book" on the library-book form (T-149b, D-476): an ISBN or
 * title words sent to the server's look-up (`/api/book-lookup`, which asks
 * Open Library or the Library of Congress, S-484), the book or the title search's results shown as text, and
 * "Fill the form" copying the chosen book's title and fields into the
 * form: only into fields that are empty, unless the cataloguer ticks
 * "Replace what is filled in". Nothing is saved: the cataloguer reads the
 * form and saves as always. Shown only when look-ups are on (the authority
 * look-ups' switch, D-299) and the form is a book's (it has the ISBN and
 * call number fields).
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import settings from "../settings/Settings.module.css";
import { Choice, TextInput } from "./controls";
import { onEnter } from "./lookup-enter";
import type { FieldTemplate, FormValue } from "./model";
import styles from "./Records.module.css";

export interface BookFound {
  readonly title: string;
  readonly fields: Readonly<Record<string, string | readonly string[]>>;
}

interface BookResult {
  readonly title: string;
  readonly authors: readonly string[];
  readonly year?: string;
  readonly publisher?: string;
  readonly isbn?: string;
  /** The whole book, when the source gives it with the result. */
  readonly book?: BookFound;
}

/** Whether a template is a book's form (D-472's ISBN and call number fields). */
export function isBookForm(template: FieldTemplate | undefined): boolean {
  const keys = new Set(template?.fields.map((f) => f.key) ?? []);
  return keys.has("isbn") && keys.has("lc_call_number");
}

function empty(value: FormValue | undefined): boolean {
  if (value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.every((v) => typeof v === "string" && v.trim() === "");
  return false;
}

/**
 * The form's title and fields after copying `book` in: each of the
 * template's fields the book gives (a list for a repeatable field, the
 * values joined by "; " otherwise), only where the form is empty unless
 * `replace`; fields the template lacks are left out.
 */
export function filledFrom(
  book: BookFound,
  template: FieldTemplate,
  current: { readonly title: string; readonly fields: Readonly<Record<string, FormValue>> },
  replace: boolean,
): { title: string; fields: Record<string, FormValue> } {
  const fields: Record<string, FormValue> = { ...current.fields };
  for (const field of template.fields) {
    const value = book.fields[field.key];
    if (value === undefined) continue;
    if (!replace && !empty(fields[field.key])) continue;
    const values = typeof value === "string" ? [value] : [...value];
    fields[field.key] = field.repeatable ? values : values.join("; ");
  }
  const title = replace || current.title.trim() === "" ? book.title : current.title;
  return { title, fields };
}

export function BookLookup(props: {
  readonly siteId: string;
  /** The form's template, for its fields' names. */
  readonly template: FieldTemplate;
  readonly onFill: (book: BookFound, replace: boolean) => void;
}) {
  const sources = useQuery({
    queryKey: ["authority-lookup-sources"],
    queryFn: () => api<{ enabled: boolean }>("/api/authority-lookup/sources"),
    staleTime: 300_000,
    retry: false,
  });
  const [source, setSource] = useState("openlibrary");
  const [isbn, setIsbn] = useState("");
  const [title, setTitle] = useState("");
  const [found, setFound] = useState<BookFound>();
  const [results, setResults] = useState<readonly BookResult[]>();
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [filled, setFilled] = useState(false);
  if (sources.data?.enabled !== true) return null;

  const from = source === "openlibrary" ? "" : `&source=${source}`;
  const words = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.status === 404) return t("books.lookup_not_found");
      if (error.status === 422) return t("books.lookup_invalid");
      if (error.status === 503) return t("books.lookup_unavailable");
    }
    return problemText(error);
  };

  async function byIsbn(value: string) {
    setBusy(true);
    setProblem(undefined);
    setFound(undefined);
    setFilled(false);
    try {
      const reply = await api<{ book: BookFound }>(
        `/api/book-lookup?isbn=${encodeURIComponent(value.trim())}${from}`,
        { site: props.siteId },
      );
      setFound(reply.book);
    } catch (error) {
      setProblem(words(error));
    } finally {
      setBusy(false);
    }
  }

  async function byTitle() {
    setBusy(true);
    setProblem(undefined);
    setFound(undefined);
    setResults(undefined);
    setFilled(false);
    try {
      const reply = await api<{ results: BookResult[] }>(
        `/api/book-lookup?title=${encodeURIComponent(title.trim())}${from}`,
        { site: props.siteId },
      );
      setResults(reply.results);
    } catch (error) {
      setProblem(words(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("books.lookup_title")}</legend>
      <p className={styles.meta}>{t("books.lookup_lead")}</p>
      <Choice
        label={t("books.lookup_source")}
        value={source}
        isDisabled={busy}
        options={[
          { id: "openlibrary", label: t("books.lookup_source.openlibrary") },
          { id: "loc", label: t("books.lookup_source.loc") },
        ]}
        onChange={(next) => {
          setSource(next);
          setFound(undefined);
          setResults(undefined);
          setProblem(undefined);
        }}
      />
      <div
        onKeyDown={onEnter(() => {
          if (!busy && isbn.trim() !== "") void byIsbn(isbn);
        })}
      >
        <TextInput label={t("books.lookup_isbn")} value={isbn} onChange={setIsbn} maxLength={40} />
      </div>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          isDisabled={busy || isbn.trim() === ""}
          onPress={() => void byIsbn(isbn)}
        >
          {t("books.lookup_by_isbn")}
        </Button>
      </div>
      <div
        onKeyDown={onEnter(() => {
          if (!busy && title.trim() !== "") void byTitle();
        })}
      >
        <TextInput
          label={t("books.lookup_words")}
          value={title}
          onChange={setTitle}
          maxLength={200}
        />
      </div>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          isDisabled={busy || title.trim() === ""}
          onPress={() => void byTitle()}
        >
          {t("books.lookup_by_title")}
        </Button>
      </div>
      {results === undefined ? null : results.length === 0 ? (
        <p className={styles.meta}>{t("books.lookup_none")}</p>
      ) : (
        <ul aria-label={t("books.lookup_results")}>
          {results.map((r, i) => (
            <li key={`${r.isbn ?? ""}-${String(i)}`}>
              {t("books.lookup_result", {
                title: r.title,
                authors: r.authors.join("; "),
                year: r.year ?? "",
              })}{" "}
              {r.isbn === undefined && r.book === undefined ? null : (
                <Button
                  variant="link"
                  isDisabled={busy}
                  onPress={() => {
                    if (r.book !== undefined) {
                      setFilled(false);
                      setFound(r.book);
                    } else if (r.isbn !== undefined) void byIsbn(r.isbn);
                  }}
                >
                  {t("books.lookup_choose")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {found === undefined ? null : (
        <div role="status">
          <p>
            <strong>{found.title}</strong>
          </p>
          <dl aria-label={t("books.lookup_found")}>
            {Object.entries(found.fields).map(([key, value]) => (
              <div key={key}>
                <dt>{props.template.fields.find((f) => f.key === key)?.label ?? key}</dt>
                <dd>{typeof value === "string" ? value : value.join("; ")}</dd>
              </div>
            ))}
          </dl>
          <CheckboxField isSelected={replace} onChange={setReplace}>
            <CheckboxButton className={settings.check}>
              <span className={settings.box} aria-hidden="true" />
              {t("books.lookup_replace")}
            </CheckboxButton>
          </CheckboxField>
          <div className={styles.actions}>
            <Button
              variant="primary"
              onPress={() => {
                props.onFill(found, replace);
                setFilled(true);
              }}
            >
              {t("books.lookup_fill")}
            </Button>
          </div>
          {filled ? <p className={styles.meta}>{t("books.lookup_filled")}</p> : null}
        </div>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </fieldset>
  );
}
