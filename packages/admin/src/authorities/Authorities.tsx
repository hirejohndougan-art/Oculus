/**
 * Authorities (T-138a, D-293): the working site's people, families and
 * organizations, places and events, with how many records link to each and
 * what needs attention (no identifier URI, link labels that differ, a
 * likely duplicate, not used). Each opens its own page listing the records
 * that use it. The kind, filter and search words stay in this tab's memory,
 * never in the page's address or in storage.
 *
 * STAFF ONLY: names of unpublished records.
 */
import { useState } from "react";
import { problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { EacCpfImport } from "./EacCpfImport";
import { Choice, StatePill, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import { rememberOther, rememberedOther } from "../records/listMemory";
import styles from "../records/Records.module.css";
import { EmptyPicture } from "../icons/EmptyPicture";
import {
  ATTENTION,
  ATTENTION_LABELS,
  AUTHORITY_KINDS,
  KIND_NAMES,
  useAuthorities,
  type Attention,
  type AuthorityKind,
  type AuthorityParams,
} from "./queries";

const START: AuthorityParams = { kind: "agent", attention: "", q: "", after: undefined };

/** What the list showed last, per site: in memory, forgotten when a session ends or begins. */
interface Remembered {
  readonly params: AuthorityParams;
  readonly pages: readonly (string | undefined)[];
}

/** The page of one authority, or `undefined` for IDs that can't be one. */
export function authorityPath(siteId: string, recordId: string): string | undefined {
  return recordPath(siteId, recordId) === undefined
    ? undefined
    : `/sites/${siteId}/authorities/${recordId}`;
}

export function AttentionMarks(props: { readonly attention: readonly Attention[] }) {
  if (props.attention.length === 0) return <span className={styles.meta}>Nothing</span>;
  return (
    <>
      {props.attention.map((a, i) => (
        <span key={a}>
          {i === 0 ? null : " "}
          <span className={`${styles.pill} ${styles.amber}`}>{ATTENTION_LABELS[a]}</span>
        </span>
      ))}
    </>
  );
}

export function Authorities(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const saved = rememberedOther("authorities", siteId) as Remembered | undefined;
  const [params, setParamsState] = useState<AuthorityParams>(saved?.params ?? START);
  const [pages, setPagesState] = useState<(string | undefined)[]>(
    saved === undefined ? [undefined] : [...saved.pages],
  );
  const [words, setWords] = useState(saved?.params.q ?? "");
  const list = useAuthorities(siteId, params);

  function update(next: AuthorityParams, nextPages: (string | undefined)[]) {
    setParamsState(next);
    setPagesState(nextPages);
    rememberOther("authorities", siteId, { params: next, pages: nextPages });
  }
  function filter(change: Partial<AuthorityParams>) {
    update({ ...params, ...change, after: undefined }, [undefined]);
  }

  const data = list.data;
  const authorities = data?.authorities ?? [];
  const filtered = params.q.trim() !== "" || params.attention !== "";
  const count = (kind: AuthorityKind) =>
    data === undefined ? "" : ` (${String(data.counts[kind])})`;
  const attentionCount = (a: Attention) =>
    data === undefined ? "" : ` (${String(data.attentionCounts[a])})`;

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>Authorities</h1>
          <p className={styles.lead}>
            The people, families, organizations, places and events of {props.siteName} that records
            link to as creators, donors, subjects and places. Find the ones that need attention, and
            see every record that uses each.
          </p>
        </div>
        {/* New authorities through the usual new-record form, agent preselected (T-138b2). */}
        <div className={styles.actions}>
          <TextLink href={`/sites/${props.siteId}/records/new?kind=agent`}>
            + New person, family or organization
          </TextLink>
          {/* The same, one question at a time (T-138g). */}
          <TextLink href={`/sites/${props.siteId}/wizards/add-person`}>
            Add a person, guided
          </TextLink>
          <TextLink href={`/sites/${siteId}/data-cleaning`}>Data cleaning</TextLink>
          <TextLink href={`/sites/${siteId}/link-names`}>Link typed names</TextLink>
        </div>
      </div>
      <EacCpfImport siteId={props.siteId} />

      <form
        className={styles.filters}
        role="search"
        aria-label="Authorities"
        onSubmit={(event) => {
          event.preventDefault();
          filter({ q: words });
        }}
      >
        <Choice
          label="Kind"
          value={params.kind}
          onChange={(kind) => {
            if ((AUTHORITY_KINDS as readonly string[]).includes(kind)) {
              filter({ kind: kind as AuthorityKind });
            }
          }}
          options={AUTHORITY_KINDS.map((k) => ({ id: k, label: `${KIND_NAMES[k]}${count(k)}` }))}
        />
        <Choice
          label="Needs attention"
          value={params.attention}
          onChange={(attention) => {
            filter({
              attention: (ATTENTION as readonly string[]).includes(attention)
                ? (attention as Attention)
                : "",
            });
          }}
          options={[
            { id: "", label: "Show all" },
            ...ATTENTION.map((a) => ({
              id: a,
              label: `${ATTENTION_LABELS[a]}${attentionCount(a)}`,
            })),
          ]}
        />
        <div className={styles.search}>
          <TextInput
            className={styles.searchField}
            label="Search by name"
            help="Words of the name, in any order."
            value={words}
            onChange={setWords}
            name="q"
          />
          <Button variant="dark" type="submit">
            Search
          </Button>
          {params.q.trim() === "" ? null : (
            <Button
              variant="secondary"
              onPress={() => {
                setWords("");
                filter({ q: "" });
              }}
            >
              Clear search
            </Button>
          )}
        </div>
      </form>

      {data?.truncated === true ? (
        <Note tone="amber">
          This site has more of these than the list can check at once: only the first 20,000 by name
          are shown, searched and checked.
        </Note>
      ) : null}

      <div aria-live="polite" aria-busy={list.isFetching}>
        {list.isPending ? (
          <p role="status">Loading authorities…</p>
        ) : list.isError ? (
          <div className={styles.actions}>
            <Note tone="amber" alert>
              The authorities couldn't be loaded. {problemText(list.error)}
            </Note>
            <Button
              variant="secondary"
              onPress={() => {
                void list.refetch();
              }}
            >
              Load them again
            </Button>
          </div>
        ) : authorities.length === 0 ? (
          <div className={styles.empty}>
            <EmptyPicture icons={["address-book", "catalog-card", "map"]} />
            {filtered ? (
              <p>None match. Try other words, or show all.</p>
            ) : (
              <p>This site has no {KIND_NAMES[params.kind].toLowerCase()} yet.</p>
            )}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>
                {KIND_NAMES[params.kind]}, page {String(pages.length)}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Used by</th>
                  <th scope="col">Needs attention</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {authorities.map((a) => {
                  const href = authorityPath(siteId, a.recordId);
                  return (
                    <tr key={a.recordId}>
                      <td>
                        {href === undefined ? a.title : <TextLink href={href}>{a.title}</TextLink>}
                        {a.agentType === null ? null : (
                          <span className={styles.meta}> · {a.agentType}</span>
                        )}
                      </td>
                      <td>
                        {a.linkedRecords === 1 ? "1 record" : `${String(a.linkedRecords)} records`}
                      </td>
                      <td>
                        <AttentionMarks attention={a.attention} />
                      </td>
                      <td>
                        <StatePill state={a.state} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {pages.length > 1 || (data?.next ?? null) !== null ? (
        <nav className={styles.pager} aria-label="Pages">
          <Button
            variant="secondary"
            isDisabled={pages.length <= 1}
            onPress={() => {
              const back = pages.slice(0, -1);
              update({ ...params, after: back.at(-1) }, back);
            }}
          >
            Previous page
          </Button>
          <Button
            variant="secondary"
            isDisabled={(data?.next ?? null) === null}
            onPress={() => {
              const next = data?.next ?? undefined;
              if (next === undefined) return;
              update({ ...params, after: next }, [...pages, next]);
            }}
          >
            Next page
          </Button>
        </nav>
      ) : null}
    </>
  );
}
