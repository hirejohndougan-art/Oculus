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
import { t } from "../i18n";
import { AreaWizards } from "../wizard/AreaWizards";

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
  if (props.attention.length === 0)
    return <span className={styles.meta}>{t("admin.authorities.authorities.nothing")}</span>;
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
  const [importing, setImporting] = useState(false);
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
          <h1 className={styles.pageTitle}>{t("admin.authorities.authorities.authorities")}</h1>
          <p className={styles.lead}>
            {t("admin.authorities.authorities.the_people_families_organizations_places_and", {
              siteName: props.siteName,
            })}
          </p>
        </div>
        <div className={styles.actions}>
          <TextLink href={`/sites/${siteId}/data-cleaning`}>
            {t("admin.authorities.authorities.data_cleaning")}
          </TextLink>
          <TextLink href={`/sites/${siteId}/link-names`}>
            {t("admin.authorities.authorities.link_typed_names")}
          </TextLink>
          <Button
            variant="link"
            expanded={importing}
            onPress={() => {
              setImporting(!importing);
            }}
          >
            {t("admin.authorities.eac_cpf_import.import_an_eac_cpf_file")}
          </Button>
        </div>
      </div>
      {/* A new person: the wizard (T-138g) or the usual new-record form (T-138b2), as last picked. */}
      <AreaWizards
        home="people"
        siteId={siteId}
        main={{
          key: "add-person",
          label: t("admin.authorities.authorities.new_person_family_or_organization"),
        }}
      />
      {importing ? (
        <EacCpfImport
          siteId={props.siteId}
          onClose={() => {
            setImporting(false);
          }}
        />
      ) : null}

      <form
        className={styles.filters}
        role="search"
        aria-label={t("admin.authorities.authorities.authorities")}
        onSubmit={(event) => {
          event.preventDefault();
          filter({ q: words });
        }}
      >
        <Choice
          label={t("admin.authorities.authorities.kind")}
          value={params.kind}
          onChange={(kind) => {
            if ((AUTHORITY_KINDS as readonly string[]).includes(kind)) {
              filter({ kind: kind as AuthorityKind });
            }
          }}
          options={AUTHORITY_KINDS.map((k) => ({ id: k, label: `${KIND_NAMES[k]}${count(k)}` }))}
        />
        <Choice
          label={t("admin.authorities.authorities.needs_attention")}
          value={params.attention}
          onChange={(attention) => {
            filter({
              attention: (ATTENTION as readonly string[]).includes(attention)
                ? (attention as Attention)
                : "",
            });
          }}
          options={[
            { id: "", label: t("admin.authorities.authorities.show_all") },
            ...ATTENTION.map((a) => ({
              id: a,
              label: `${ATTENTION_LABELS[a]}${attentionCount(a)}`,
            })),
          ]}
        />
        <div className={styles.search}>
          <TextInput
            className={styles.searchField}
            label={t("admin.authorities.authorities.search_by_name")}
            help={t("admin.authorities.authorities.words_of_the_name_in")}
            value={words}
            onChange={setWords}
            name="q"
          />
          <Button variant="secondary" type="submit">
            {t("admin.authorities.authorities.search")}
          </Button>
          {params.q.trim() === "" ? null : (
            <Button
              variant="secondary"
              onPress={() => {
                setWords("");
                filter({ q: "" });
              }}
            >
              {t("admin.authorities.authorities.clear_search")}
            </Button>
          )}
        </div>
      </form>

      {data?.truncated === true ? (
        <Note tone="amber">{t("admin.authorities.authorities.this_site_has_more_of")}</Note>
      ) : null}

      <div aria-live="polite" aria-busy={list.isFetching}>
        {list.isPending ? (
          <p role="status">{t("admin.authorities.authorities.loading_authorities")}</p>
        ) : list.isError ? (
          <div className={styles.actions}>
            <Note tone="amber" alert>
              {t("admin.authorities.authorities.the_authorities_couldn_t_be_loaded", {
                problem: problemText(list.error),
              })}
            </Note>
            <Button
              variant="secondary"
              onPress={() => {
                void list.refetch();
              }}
            >
              {t("admin.authorities.authorities.load_them_again")}
            </Button>
          </div>
        ) : authorities.length === 0 ? (
          <div className={styles.empty}>
            <EmptyPicture icons={["address-book", "catalog-card", "map"]} />
            {filtered ? (
              <p>{t("admin.authorities.authorities.none_match_try_other_words")}</p>
            ) : (
              <p>
                {t("admin.authorities.authorities.this_site_has_no_kind_yet", {
                  kind: KIND_NAMES[params.kind].toLowerCase(),
                })}
              </p>
            )}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={`${styles.table} ${styles.cardTable}`}>
              <caption>
                {t("admin.authorities.authorities.kind_page_pages_number", {
                  kind: KIND_NAMES[params.kind],
                  pages: pages.length,
                })}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("admin.authorities.authorities.name")}</th>
                  <th scope="col">{t("admin.authorities.authorities.used_by")}</th>
                  <th scope="col">{t("admin.authorities.authorities.needs_attention")}</th>
                  <th scope="col">{t("admin.authorities.authorities.status")}</th>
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
                        {t("admin.authorities.authorities.n_records", {
                          linkedRecords: a.linkedRecords,
                        })}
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
        <nav className={styles.pager} aria-label={t("admin.authorities.authorities.pages")}>
          <Button
            variant="secondary"
            isDisabled={pages.length <= 1}
            onPress={() => {
              const back = pages.slice(0, -1);
              update({ ...params, after: back.at(-1) }, back);
            }}
          >
            {t("admin.authorities.authorities.previous_page")}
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
            {t("admin.authorities.authorities.next_page")}
          </Button>
        </nav>
      ) : null}
    </>
  );
}
