/**
 * What a site asks people to accept when they leave things there (S-631,
 * D-712), below the list of intakes: read, written and changed, starting
 * from words Oculus offers. Left out when the server doesn't give them.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button } from "../components/ui";
import { useMe } from "../frame/useMe";
import { siteToStart } from "../frame/workingSite";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";

interface Terms {
  readonly text: string;
  readonly version: number;
  readonly starter?: string;
  readonly mayEdit: boolean;
}

function TermsForm(props: {
  readonly siteId: string;
  readonly terms: Terms;
  readonly onDone: () => void;
}) {
  // As it was when the form was opened: read again meanwhile, a newer
  // version is someone else's change, never to be saved over (S-1980).
  const [terms] = useState(props.terms);
  const queries = useQueryClient();
  const [text, setText] = useState(terms.version === 0 ? (terms.starter ?? "") : terms.text);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api("/api/entry-terms", {
        method: "PUT",
        body: { siteId: props.siteId, text, expectedVersion: terms.version },
      });
      await queries.invalidateQueries({ queryKey: ["entry-terms"] });
      props.onDone();
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <TextInput
        label={t("entry_terms.text")}
        help={t("entry_terms.help")}
        value={text}
        onChange={setText}
        maxLength={10_000}
        multiline
      />
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button isDisabled={busy} onPress={() => void save()}>
          {t("entry_terms.save")}
        </Button>
        <Button variant="secondary" onPress={props.onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </>
  );
}

export default function EntryTerms() {
  const me = useMe();
  const sites = (me.data?.sites ?? []).filter((s) => s.organizationId === me.data?.organizationId);
  const [chosen, setChosen] = useState<string>();
  const [changing, setChanging] = useState(false);
  const siteId =
    chosen ?? siteToStart(me.data === undefined ? undefined : { userId: me.data.userId, sites });
  const read = useQuery({
    queryKey: ["entry-terms", siteId],
    queryFn: () => api<Terms>(`/api/entry-terms?siteId=${encodeURIComponent(siteId ?? "")}`),
    enabled: siteId !== undefined,
    retry: false,
  });
  const terms = read.data;
  if (siteId === undefined || (terms === undefined && sites.length < 2)) return null;
  return (
    <section className={styles.panel} aria-labelledby="entry-terms">
      <h2 id="entry-terms" className={styles.sectionTitle}>
        {t("entry_terms.title")}
      </h2>
      {sites.length < 2 ? null : (
        <Choice
          label={t("admin.movements.movements.site")}
          value={siteId}
          options={sites.map((s) => ({ id: s.siteId, label: s.siteName }))}
          onChange={(site) => {
            setChosen(site);
            setChanging(false);
          }}
        />
      )}
      {terms === undefined ? null : changing ? (
        <TermsForm
          key={siteId}
          siteId={siteId}
          terms={terms}
          onDone={() => {
            setChanging(false);
          }}
        />
      ) : (
        <>
          {terms.version === 0 ? (
            <p className={styles.meta}>{t("entry_terms.none")}</p>
          ) : (
            <p style={{ whiteSpace: "pre-wrap" }}>{terms.text}</p>
          )}
          {terms.mayEdit ? (
            <Button
              variant="secondary"
              onPress={() => {
                setChanging(true);
              }}
            >
              {terms.version === 0 ? t("entry_terms.write") : t("entry_terms.change")}
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}
