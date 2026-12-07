/**
 * Merging another authority into this one (T-138d2, D-315): find it by
 * name among this site's authorities of the same kind, read what will
 * happen, merge, and undo straight after if it was the wrong one. The
 * server checks everything, and never names records the person can't see.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import {
  authoritiesUrl,
  type AuthorityListReply,
  type ListedAuthority,
} from "./queries";

interface MergeReply {
  readonly mergeId: string;
  readonly moved: number;
}

export function MergePanel(props: {
  readonly siteId: string;
  readonly authority: ListedAuthority;
}) {
  const { siteId, authority } = props;
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState("");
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

  if (done !== undefined) {
    return (
      <section aria-labelledby="merge-heading">
        <h2 id="merge-heading">Merged</h2>
        <Note tone="blue">
          {done.title} was merged into this one
          {done.merge.moved === 1
            ? ": 1 record's link moved."
            : `: ${String(done.merge.moved)} records' links moved.`}{" "}
          It stays as an unused record; delete it when you are sure.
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
          Undo the merge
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
        Merge a duplicate into this one
      </Button>
    );
  }
  return (
    <section aria-labelledby="merge-heading">
      <h2 id="merge-heading">Merge a duplicate into this one</h2>
      <p className={styles.meta}>
        Every record that links to the duplicate will link to this one instead, and its names are
        kept here as variant names. You can undo it while those records haven't changed again.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const q = words.trim();
          if (q === "") return;
          void attempt(async () => {
            const reply = await api<AuthorityListReply>(
              authoritiesUrl({ kind: authority.kind, attention: "", q, after: undefined }),
              { site: siteId },
            );
            setFound(reply.authorities.filter((a) => a.recordId !== authority.recordId));
            setChosen(undefined);
          });
        }}
      >
        <TextInput
          label="Find the duplicate by name"
          value={words}
          onChange={setWords}
          maxLength={200}
        />
        <Button type="submit" variant="secondary" isDisabled={busy || words.trim() === ""}>
          Find
        </Button>
      </form>
      {found === undefined ? null : found.length === 0 ? (
        <p role="status">No other record of this kind has that name here.</p>
      ) : (
        <ul aria-label="Possible duplicates">
          {found.map((a) => (
            <li key={a.recordId}>
              <Button
                variant="link"
                onPress={() => {
                  setChosen(a);
                }}
              >
                Merge {a.title} into this one
              </Button>
              <span className={styles.meta}> · used by {String(a.linkedRecords)}</span>
            </li>
          ))}
        </ul>
      )}
      {chosen === undefined ? null : (
        <div role="group" aria-label="Confirm the merge">
          <p>
            Merge <strong>{chosen.title}</strong> into <strong>{authority.title}</strong>?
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
            Merge
          </Button>{" "}
          <Button
            variant="link"
            onPress={() => {
              setChosen(undefined);
            }}
          >
            Cancel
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
