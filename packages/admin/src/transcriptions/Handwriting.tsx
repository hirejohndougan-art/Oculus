/**
 * Sites › Transcriptions › Handwriting (T-217, D-1475): pages of handwriting
 * that a program on another computer reads, and a person checks. Staff choose
 * a record, download its pictures in sets, run the reader where Kraken is, and
 * give its results file back here. What it read is a draft: nothing public and
 * no search holds it until a person has compared it with the picture and
 * approved it (HandwritingPage.tsx). How much the machine gets wrong is
 * counted from the pages approved. The server decides who does any of it
 * (anyone else's is 404, and the screen says so). Loaded when opened.
 */
import { useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { ApiError, api, apiFile, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import { t } from "../i18n";
import { RecordPicker, type Picked } from "../records/RecordPicker";
import records from "../records/Records.module.css";
import { whenText } from "../records/model";
import { Problems } from "../settings/Settings";
import filters from "../submissions/Submissions.module.css";
import styles from "./Handwriting.module.css";
import { SET_PAGES, ofHundred, titleOf, type State, type Pages } from "./handwritingModel";

const STATES: readonly State[] = ["waiting", "draft", "approved", "rejected"];
/** The largest results file read here. */
const MAX_RESULTS_BYTES = 100 * 1024 * 1024;

interface Given {
  readonly kept: number;
  readonly problems: readonly string[];
}

function save(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}

/** The pages of a results file, or undefined when it isn't one. */
function pagesOf(text: string): readonly Readonly<Record<string, unknown>>[] | undefined {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof file !== "object" || file === null) return undefined;
  const { format, version, pages } = file as Record<string, unknown>;
  if (format !== "oculus-handwriting-results" || version !== 1 || !Array.isArray(pages)) {
    return undefined;
  }
  return (pages as unknown[]).filter(
    (p): p is Record<string, unknown> => typeof p === "object" && p !== null,
  );
}

export function Handwriting() {
  const { siteId = "" } = useParams();
  const queries = useQueryClient();
  const base = `/api/sites/${encodeURIComponent(siteId)}/handwriting`;
  const [state, setState] = useState<State>("waiting");
  const key = ["site", siteId, "handwriting"];
  const found = useQuery({
    queryKey: [...key, state],
    queryFn: () => api<Pages>(`${base}?state=${state}`),
    retry: false,
  });
  const [picked, setPicked] = useState<Picked>();
  const [languages, setLanguages] = useState("eng");
  const [said, setSaid] = useState<string>();
  const refresh = () => queries.invalidateQueries({ queryKey: key });
  const add = useMutation({
    mutationFn: (record: Picked) =>
      api<{ added: number; pictures: number }>(base, {
        method: "POST",
        body: { recordId: record.id, languages: languages.trim() },
      }),
    onSuccess: async ({ added, pictures }, record) => {
      setPicked(undefined);
      setSaid(
        t("handwriting.added", { count: added, left: pictures - added, title: record.title }),
      );
      await refresh();
    },
  });
  const download = useMutation({
    mutationFn: async (set: number) => {
      save(
        await apiFile(`${base}/sets/${String(set)}`, { type: "application/zip" }),
        `handwriting-pages-${String(set)}.zip`,
      );
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      api(`${base}/${encodeURIComponent(id)}`, { method: "DELETE", body: {} }),
    onSuccess: async () => {
      setSaid(t("handwriting.removed"));
      await refresh();
    },
  });
  // One page at a time, so a long file never makes one long request.
  const give = useMutation({
    mutationFn: async (file: File): Promise<Given> => {
      const pages = file.size > MAX_RESULTS_BYTES ? undefined : pagesOf(await file.text());
      if (pages === undefined) return { kept: 0, problems: [t("handwriting.not_results")] };
      let kept = 0;
      const problems: string[] = [];
      for (const [n, { id, ...reading }] of pages.entries()) {
        try {
          await api(`${base}/${encodeURIComponent(typeof id === "string" ? id : "-")}/reading`, {
            method: "PUT",
            body: reading,
          });
          kept += 1;
        } catch (error) {
          problems.push(
            t("handwriting.page_problem", {
              page: n + 1,
              why:
                error instanceof ApiError && error.status === 404
                  ? t("handwriting.not_here")
                  : problemText(error),
            }),
          );
        }
      }
      return { kept, problems };
    },
    onSuccess: refresh,
  });

  const heading = (
    <div>
      <p>
        <Link to={`/sites/${siteId}/transcriptions`}>{t("handwriting.back")}</Link>
      </p>
      <h1 className={records.pageTitle}>{t("handwriting.title")}</h1>
      <p className={records.lead}>{t("handwriting.lead")}</p>
    </div>
  );
  if (found.error instanceof ApiError && found.error.status === 404) {
    return (
      <>
        {heading}
        <Note tone="blue">{t("handwriting.not_yours")}</Note>
      </>
    );
  }
  const waiting = found.data?.counts.waiting ?? 0;
  const sets = Array.from(
    { length: Math.min(20, Math.ceil(waiting / SET_PAGES)) },
    (_, n) => n + 1,
  );
  const pages = found.data?.pages ?? [];
  return (
    <>
      {heading}
      <div role="status">{said === undefined ? null : <Note tone="green">{said}</Note>}</div>
      <section className={records.panel} aria-labelledby="handwriting-add">
        <h2 id="handwriting-add" className={records.sectionTitle}>
          {t("handwriting.choose")}
        </h2>
        <p className={records.meta}>{t("handwriting.choose_help")}</p>
        <RecordPicker
          label={t("handwriting.record")}
          siteId={siteId}
          value={picked}
          onChange={setPicked}
        />
        <Field
          name="languages"
          label={t("handwriting.languages")}
          help={t("handwriting.languages_help")}
          value={languages}
          onChange={setLanguages}
          maxLength={40}
        />
        <Problems error={add.error} />
        <div className={records.actions}>
          <Button
            isDisabled={picked === undefined || add.isPending}
            onPress={() => {
              setSaid(undefined);
              if (picked !== undefined) add.mutate(picked);
            }}
          >
            {t("handwriting.add")}
          </Button>
        </div>
      </section>

      <section className={records.panel} aria-labelledby="handwriting-read">
        <h2 id="handwriting-read" className={records.sectionTitle}>
          {t("handwriting.read")}
        </h2>
        <p className={records.meta}>{t("handwriting.read_help")}</p>
        {sets.length === 0 ? null : (
          <div className={records.actions}>
            {sets.map((set) => (
              <Button
                key={set}
                variant="secondary"
                isDisabled={download.isPending}
                onPress={() => {
                  download.mutate(set);
                }}
              >
                {t("handwriting.download", {
                  from: (set - 1) * SET_PAGES + 1,
                  to: Math.min(set * SET_PAGES, waiting),
                })}
              </Button>
            ))}
          </div>
        )}
        <div role="status">
          {download.isPending ? <p>{t("handwriting.downloading")}</p> : null}
          {give.isPending ? <p>{t("handwriting.giving")}</p> : null}
          {give.data === undefined ? null : (
            <Note tone={give.data.problems.length === 0 ? "green" : "amber"}>
              {t("handwriting.given", { count: give.data.kept })}
              {give.data.problems.length === 0 ? null : (
                <ul className={records.issues}>
                  {give.data.problems.slice(0, 20).map((why, n) => (
                    <li key={n}>{why}</li>
                  ))}
                </ul>
              )}
            </Note>
          )}
        </div>
        {download.error === null ? null : (
          <Note tone="amber" alert>
            {download.error instanceof ApiError && download.error.code === "nothing_to_send"
              ? t("handwriting.nothing_to_send")
              : problemText(download.error)}
          </Note>
        )}
        <label className={styles.file}>
          <span>{t("handwriting.results")}</span>
          <input
            type="file"
            accept=".json,application/json"
            disabled={give.isPending}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              const [file] = event.currentTarget.files ?? [];
              event.currentTarget.value = "";
              if (file !== undefined) give.mutate(file);
            }}
          />
        </label>
      </section>

      {(found.data?.engines ?? []).length === 0 ? null : (
        <section className={records.panel} aria-labelledby="handwriting-rate">
          <h2 id="handwriting-rate" className={records.sectionTitle}>
            {t("handwriting.rate")}
          </h2>
          <p className={records.meta}>{t("handwriting.rate_help")}</p>
          <div className={records.tableWrap}>
            <table className={records.table}>
              <thead>
                <tr>
                  <th scope="col">{t("handwriting.engine")}</th>
                  <th scope="col">{t("handwriting.pages_checked")}</th>
                  <th scope="col">{t("handwriting.letters_wrong")}</th>
                  <th scope="col">{t("handwriting.words_wrong")}</th>
                </tr>
              </thead>
              <tbody>
                {(found.data?.engines ?? []).map((e) => (
                  <tr key={e.engine}>
                    <th scope="row">{e.engine}</th>
                    <td>{e.pages}</td>
                    <td>{ofHundred(e.wrongCharacters, e.characters)}</td>
                    <td>{ofHundred(e.wrongWords, e.words)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className={records.panel} aria-labelledby="handwriting-pages">
        <h2 id="handwriting-pages" className={records.sectionTitle}>
          {t("handwriting.pages")}
        </h2>
        <div role="group" aria-label={t("handwriting.which")}>
          <ul className={filters.filters}>
            {STATES.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  className={filters.filter}
                  aria-pressed={state === s}
                  onClick={() => {
                    setState(s);
                  }}
                >
                  {t(`handwriting.state.${s}`, { count: found.data?.counts[s] ?? 0 })}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <Problems error={remove.error} />
        {found.data === undefined ? (
          found.error === null ? (
            <p role="status">{t("common.loading")}</p>
          ) : (
            <Note tone="amber" alert>
              {problemText(found.error)}
            </Note>
          )
        ) : pages.length === 0 ? (
          <p className={records.meta}>{t(`handwriting.none_${state}`)}</p>
        ) : (
          <ul className={styles.pages}>
            {pages.map((page) => (
              <li key={page.id}>
                <div>
                  {page.state === "waiting" ? (
                    <strong>{titleOf(page)}</strong>
                  ) : (
                    <Link to={`/sites/${siteId}/transcriptions/handwriting/${page.id}`}>
                      {t(page.state === "draft" ? "handwriting.check" : "handwriting.see", {
                        title: titleOf(page),
                      })}
                    </Link>
                  )}
                  <div className={records.meta}>
                    {[
                      page.fileName,
                      ...(page.engine === null ? [] : [page.engine]),
                      whenText(page.reviewedAt ?? page.readAt ?? page.addedAt),
                      ...(page.errors === null
                        ? []
                        : [
                            t("handwriting.page_rate", {
                              rate: ofHundred(page.errors.wrongCharacters, page.errors.characters),
                            }),
                          ]),
                    ].join(" · ")}
                  </div>
                  {page.note === null ? null : <div>{page.note}</div>}
                </div>
                {page.state === "waiting" || page.state === "draft" ? (
                  <Button
                    variant="secondary"
                    isDisabled={remove.isPending}
                    aria-label={t("handwriting.remove_named", { title: titleOf(page) })}
                    onPress={() => {
                      remove.mutate(page.id);
                    }}
                  >
                    {t("handwriting.remove")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
