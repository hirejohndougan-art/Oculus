/**
 * Records that may be the same as Omeka items, copied by hand before the
 * import (S-1005): each likely match from the dry run, for a person to say
 * yes or no to. The server matches nothing by itself and starts no import
 * while any is unanswered. A yes leaves the record as it is.
 */
import { useState } from "react";
import { api, serverWords } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import styles from "../people/People.module.css";

export interface LikelyCopy {
  readonly omekaId: number;
  readonly kind: "item" | "item_set";
  readonly title: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly siteId: string | null;
  readonly same: boolean | null;
  readonly filesHere: number;
  readonly filesNew: number;
}

interface Answer {
  readonly omekaId: number;
  readonly recordId: string;
  readonly same: boolean;
}

/** Matches shown at a time, and answers sent at a time. */
const SHOWN = 50;
const SENT = 2_000;

const key = (c: Pick<LikelyCopy, "omekaId" | "recordId">) => `${String(c.omekaId)}:${c.recordId}`;
const plain = (title: string) => title.trim().replace(/\s+/gu, " ").toLowerCase();

/** A yes, with a no to every other match of the item and of the record: one is one. */
export function yesTo(copies: readonly LikelyCopy[], chosen: LikelyCopy): readonly Answer[] {
  return copies
    .filter((c) => c.omekaId === chosen.omekaId || c.recordId === chosen.recordId)
    .map((c) => ({ omekaId: c.omekaId, recordId: c.recordId, same: key(c) === key(chosen) }));
}

/** The unanswered matches where the item has one likely record and the record one item. */
export function singles(copies: readonly LikelyCopy[]): readonly LikelyCopy[] {
  const items = new Map<number, number>();
  const records = new Map<string, number>();
  for (const c of copies) {
    items.set(c.omekaId, (items.get(c.omekaId) ?? 0) + 1);
    records.set(c.recordId, (records.get(c.recordId) ?? 0) + 1);
  }
  return copies.filter(
    (c) => c.same === null && items.get(c.omekaId) === 1 && records.get(c.recordId) === 1,
  );
}

export function OmekaCopies(props: {
  readonly copies: readonly LikelyCopy[];
  readonly onAnswered: (copies: readonly LikelyCopy[]) => void;
}) {
  const { copies, onAnswered } = props;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [shown, setShown] = useState(SHOWN);
  if (copies.length === 0) return null;

  async function say(answers: readonly Answer[]): Promise<void> {
    setBusy(true);
    setProblem(undefined);
    let now = copies;
    try {
      for (let i = 0; i < answers.length; i += SENT) {
        const part = answers.slice(i, i + SENT);
        await api("/api/omeka-import/copies", { method: "PUT", body: { answers: part } });
        const said = new Map(part.map((a) => [key(a), a.same] as const));
        now = now.map((c) => ({ ...c, same: said.get(key(c)) ?? c.same }));
        onAnswered(now);
      }
    } catch (error) {
      setProblem(serverWords(error));
    } finally {
      setBusy(false);
    }
  }

  const left = copies.filter((c) => c.same === null).length;
  const one = singles(copies);
  const alike = one.filter((c) => plain(c.title) === plain(c.recordTitle));
  const yes = (all: readonly LikelyCopy[]) =>
    void say(all.map((c) => ({ omekaId: c.omekaId, recordId: c.recordId, same: true })));
  return (
    <section aria-labelledby="omeka-copies">
      <h4 id="omeka-copies">{t("omeka_copies.title")}</h4>
      <p>{t("omeka_copies.lead")}</p>
      <p role="status">
        {left === 0
          ? t("omeka_copies.none_left", {
              count: copies.filter((c) => c.same === true).length,
            })
          : t("omeka_copies.left", { count: left })}
      </p>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <div className={styles.actions}>
        {alike.length === 0 ? null : (
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              yes(alike);
            }}
          >
            {t("omeka_copies.yes_alike", { count: alike.length })}
          </Button>
        )}
        {one.length === alike.length ? null : (
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              yes(one);
            }}
          >
            {t("omeka_copies.yes_all", { count: one.length })}
          </Button>
        )}
      </div>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{t("omeka_copies.in_omeka")}</th>
            <th scope="col">{t("omeka_copies.here")}</th>
            <th scope="col">{t("omeka_copies.files")}</th>
            <th scope="col">{t("omeka_copies.same")}</th>
          </tr>
        </thead>
        <tbody>
          {copies.slice(0, shown).map((c) => {
            const about = { title: c.recordTitle, id: String(c.omekaId) };
            return (
              <tr key={key(c)}>
                <td>
                  {t(c.kind === "item" ? "omeka_report.example" : "omeka_copies.set", {
                    text: c.title,
                    id: String(c.omekaId),
                  })}
                </td>
                <td>
                  {c.siteId === null ? (
                    c.recordTitle
                  ) : (
                    <TextLink href={`/sites/${c.siteId}/records/${c.recordId}`}>
                      {c.recordTitle}
                    </TextLink>
                  )}
                </td>
                <td>{t("omeka_copies.file_counts", { here: c.filesHere, added: c.filesNew })}</td>
                <td>
                  <div role="radiogroup" aria-label={t("omeka_copies.ask", about)}>
                    {([true, false] as const).map((same) => (
                      <label key={String(same)}>
                        <input
                          type="radio"
                          name={`omeka-copy-${key(c)}`}
                          checked={c.same === same}
                          disabled={busy}
                          onChange={() =>
                            void say(
                              same
                                ? yesTo(copies, c)
                                : [{ omekaId: c.omekaId, recordId: c.recordId, same }],
                            )
                          }
                        />{" "}
                        {same ? t("omeka_copies.yes") : t("omeka_copies.no")}{" "}
                      </label>
                    ))}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {copies.length <= shown ? null : (
        <Button
          variant="link"
          onPress={() => {
            setShown(shown + SHOWN);
          }}
        >
          {t("omeka_copies.more", { count: Math.min(SHOWN, copies.length - shown) })}
        </Button>
      )}
    </section>
  );
}
