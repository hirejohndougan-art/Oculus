/**
 * Merging another authority into this one (T-138d2, D-315): find it by
 * name among this site's authorities of the same kind, read what will
 * happen, merge, and undo straight after if it was the wrong one. The
 * server checks everything, and never names records the person can't see.
 */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { authoritiesUrl, type AuthorityListReply, type ListedAuthority } from "./queries";
import { t } from "../i18n";
import { tx } from "../tx";

interface MergeReply {
  readonly mergeId: string;
  readonly moved: number;
}

export function MergePanel(props: {
  readonly siteId: string;
  readonly authority: ListedAuthority;
  /** Opens it with these words looked for (the card's "Find the duplicate"). */
  readonly find?: string;
}) {
  const { siteId, authority } = props;
  const queries = useQueryClient();
  const [open, setOpen] = useState(props.find !== undefined);
  const [words, setWords] = useState(props.find ?? "");
  const [found, setFound] = useState<readonly ListedAuthority[]>();
  const [chosen, setChosen] = useState<ListedAuthority>();
  const [done, setDone] = useState<{ merge: MergeReply; title: string }>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    await queries.invalidateQueries({ queryKey: ["authority-uses", siteId] });
    await queries.invalidateQueries({ queryKey: ["authorities", siteId] });
  };
  async function attempt(work: () => Promise<void>) {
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

  const look = (text: string) =>
    attempt(async () => {
      const reply = await api<AuthorityListReply>(
        authoritiesUrl({ kind: authority.kind, attention: "", q: text, after: undefined }),
        { site: siteId },
      );
      setFound(reply.authorities.filter((a) => a.recordId !== authority.recordId));
      setChosen(undefined);
    });
  const heading = useRef<HTMLHeadingElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (props.find === undefined || asked.current) return;
    asked.current = true;
    heading.current?.focus();
    void look(props.find);
  });

  if (done !== undefined) {
    return (
      <section aria-labelledby="merge-heading">
        <h2 id="merge-heading">{t("admin.authorities.merge_panel.merged")}</h2>
        <Note tone="blue">
          {t("admin.authorities.merge_panel.title_was_merged_into_this_one", {
            title: done.title,
            moved: done.merge.moved,
          })}
        </Note>
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
        <Button
          variant="secondary"
          isDisabled={busy}
          onPress={() => {
            void attempt(async () => {
              await api(`/api/authority-merges/${encodeURIComponent(done.merge.mergeId)}/undo`, {
                method: "POST",
                site: siteId,
              });
              setDone(undefined);
              await refresh();
            });
          }}
        >
          {t("admin.authorities.merge_panel.undo_the_merge")}
        </Button>
      </section>
    );
  }
  if (!open) {
    return (
      <Button
        variant="link"
        onPress={() => {
          setOpen(true);
        }}
      >
        {t("admin.authorities.merge_panel.merge_a_duplicate_into_this")}
      </Button>
    );
  }
  return (
    <section aria-labelledby="merge-heading">
      <h2 id="merge-heading" ref={heading} tabIndex={-1}>
        {t("admin.authorities.merge_panel.merge_a_duplicate_into_this")}
      </h2>
      <p className={styles.meta}>{t("admin.authorities.merge_panel.every_record_that_links_to")}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const q = words.trim();
          if (q === "") return;
          void look(q);
        }}
      >
        <TextInput
          label={t("admin.authorities.merge_panel.find_the_duplicate_by_name")}
          value={words}
          onChange={setWords}
          maxLength={200}
        />
        <Button type="submit" variant="secondary" isDisabled={busy || words.trim() === ""}>
          {t("admin.authorities.merge_panel.find")}
        </Button>
      </form>
      {found === undefined ? null : found.length === 0 ? (
        <p role="status">{t("admin.authorities.merge_panel.no_other_record_of_this")}</p>
      ) : (
        <ul aria-label={t("admin.authorities.merge_panel.possible_duplicates")}>
          {found.map((a) => (
            <li key={a.recordId}>
              <Button
                variant="link"
                onPress={() => {
                  setChosen(a);
                }}
              >
                {t("admin.authorities.merge_panel.merge_title_into_this_one", { title: a.title })}
              </Button>
              <span className={styles.meta}>
                {" · "}
                {t("admin.authorities.merge_panel.used_by_linked_records_number", {
                  linkedRecords: a.linkedRecords,
                })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {chosen === undefined ? null : (
        <div role="group" aria-label={t("admin.authorities.merge_panel.confirm_the_merge")}>
          <p>
            {tx("admin.authorities.merge_panel.merge_name_into_name2", {
              name: <strong>{chosen.title}</strong>,
              name2: <strong>{authority.title}</strong>,
            })}
          </p>
          <Button
            variant="primary"
            isDisabled={busy}
            onPress={() => {
              void attempt(async () => {
                const merge = await api<MergeReply>(
                  `/api/authorities/${encodeURIComponent(authority.recordId)}/merge`,
                  {
                    method: "POST",
                    site: siteId,
                    body: {
                      mergedId: chosen.recordId,
                      keptVersion: authority.version,
                      mergedVersion: chosen.version,
                    },
                  },
                );
                setDone({ merge, title: chosen.title });
                setFound(undefined);
                setChosen(undefined);
                await refresh();
              });
            }}
          >
            {t("admin.authorities.merge_panel.merge")}
          </Button>{" "}
          <Button
            variant="link"
            onPress={() => {
              setChosen(undefined);
            }}
          >
            {t("admin.authorities.merge_panel.cancel")}
          </Button>
        </div>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </section>
  );
}
