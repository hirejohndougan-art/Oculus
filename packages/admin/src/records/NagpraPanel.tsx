/**
 * A record's NAGPRA panel (T-171b3, D-602, D-603; D-503's design). Loaded
 * when shown, outside the admin's first load.
 *
 * - Anyone who may see the record sees its handling instructions, when its
 *   mark gives some (D-503: whoever handles it knows how), and nothing else
 *   of the mark.
 * - Holders of `nagpra.view` see the mark (category, note, handling) and its
 *   consents; holders of `nagpra.edit`, with the tools on, mark the record,
 *   change or take off its mark, record consents and withdraw them.
 *
 * The server decides everything: this screen shows what it answers.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  NAGPRA_CATEGORIES,
  NAGPRA_CONSENT_USES,
  type NagpraCategory,
  type NagpraConsentUse,
} from "@oculus/core/nagpra";
import { ApiError, api, problemText, serverWords } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { RecordPanel } from "./RecordPanel";
import styles from "./Records.module.css";

interface HandlingView {
  readonly recordId: string;
  readonly handling: string | null;
  readonly canView: boolean;
}

interface MarkView {
  readonly recordId: string;
  readonly mark: {
    readonly category: NagpraCategory;
    readonly note: string;
    readonly handling: string;
    readonly setAt: string;
  } | null;
  readonly canChange: boolean;
}

interface ConsentView {
  readonly id: string;
  readonly parties: readonly string[];
  readonly givenOn: string;
  readonly uses: readonly NagpraConsentUse[];
  readonly conditions: string;
  readonly endsOn: string | null;
  readonly withdrawnAt: string | null;
  readonly withdrawnReason: string | null;
  readonly inForce: readonly NagpraConsentUse[];
}

interface ConsentsView {
  readonly recordId: string;
  readonly marked: boolean;
  readonly today: string;
  readonly consents: readonly ConsentView[];
  readonly canChange: boolean;
}

export const nagpraKey = (recordId: string, part: "handling" | "mark" | "consents") =>
  ["record", recordId, "nagpra", part] as const;

const categoryName = (c: NagpraCategory) => t(`nagpra.category.${c}`);
const labelOfUse = (u: NagpraConsentUse) => t(`nagpra.use.${u}`);

export function NagpraPanel(props: { readonly siteId: string; readonly recordId: string }) {
  const base = `/api/records/${encodeURIComponent(props.recordId)}/nagpra`;
  const handling = useQuery({
    queryKey: nagpraKey(props.recordId, "handling"),
    queryFn: () => api<HandlingView>(`${base}/handling`, { site: props.siteId }),
    retry: false,
  });
  const view = handling.data;
  if (view === undefined) {
    // Safety information never fails silently; a missing record says nothing.
    if (
      !handling.isError ||
      (handling.error instanceof ApiError && [403, 404].includes(handling.error.status))
    ) {
      return null;
    }
    return (
      <Note tone="amber" alert>
        {t("nagpra.record.handling_unreadable", { problem: problemText(handling.error) })}
      </Note>
    );
  }
  if (!view.canView) {
    return view.handling === null ? null : <Handling text={view.handling} />;
  }
  return (
    <NagpraTools
      siteId={props.siteId}
      recordId={props.recordId}
      base={base}
      handling={view.handling}
    />
  );
}

/** The handling instructions alone. */
function Handling(props: { readonly text: string }) {
  return (
    <section className={styles.panel} aria-labelledby="nagpra-handling-title">
      <h2 id="nagpra-handling-title" className={styles.sectionTitle}>
        {t("nagpra.record.handling_title")}
      </h2>
      <Note tone="amber">{props.text}</Note>
    </section>
  );
}

function NagpraTools(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly base: string;
  /** How it is handled: its own mark's words, or those of the record it is a scan of. */
  readonly handling: string | null;
}) {
  const queries = useQueryClient();
  const { base, siteId, recordId } = props;
  const mark = useQuery({
    queryKey: nagpraKey(recordId, "mark"),
    queryFn: () => api<MarkView>(base, { site: siteId }),
    retry: false,
  });
  const consents = useQuery({
    queryKey: nagpraKey(recordId, "consents"),
    queryFn: () => api<ConsentsView>(`${base}/consents`, { site: siteId }),
    retry: false,
  });
  const refresh = () => {
    void queries.invalidateQueries({ queryKey: ["record", recordId, "nagpra"] });
  };
  const current = mark.data?.mark ?? null;
  const [category, setCategory] = useState<NagpraCategory | "">("");
  const [note, setNote] = useState<string | undefined>(undefined);
  const [handlingText, setHandlingText] = useState<string | undefined>(undefined);
  const saveMark = useMutation({
    mutationFn: (body: { mark: unknown }) =>
      api<MarkView>(base, { method: "PUT", body, site: siteId }),
    onSuccess: (reply) => {
      queries.setQueryData(nagpraKey(recordId, "mark"), reply);
      setCategory("");
      setNote(undefined);
      setHandlingText(undefined);
      refresh();
    },
  });

  const m = mark.data;
  // A scan's own mark may say nothing where the record it shows does: say it outside the panel.
  const inherited =
    props.handling === null || (current !== null && current.handling !== "") ? null : (
      <Handling text={props.handling} />
    );
  if (mark.isError && mark.error instanceof ApiError && [403, 404].includes(mark.error.status)) {
    return inherited;
  }
  if (m?.mark === null && !m.canChange) return inherited;
  const chosen: NagpraCategory | "" = category !== "" ? category : (current?.category ?? "");

  return (
    <>
      {inherited}
      <RecordPanel
        titleId="nagpra-title"
        title={t("nagpra.record.title")}
        status={m === undefined ? undefined : t("nagpra.record.not_marked")}
        alwaysOpen={current !== null}
      >
        <p className={styles.meta}>{t("nagpra.record.help")}</p>
        {m === undefined ? (
          mark.isError ? (
            <Note tone="amber" alert>
              {problemText(mark.error)}
            </Note>
          ) : (
            <p role="status">{t("common.loading")}</p>
          )
        ) : (
          <>
            {current === null ? (
              <p>{t("nagpra.record.not_marked")}</p>
            ) : (
              <>
                <Note tone="amber">
                  {t("nagpra.record.marked", { category: categoryName(current.category) })}
                </Note>
                {current.handling === "" ? null : (
                  <p>
                    <strong>{t("nagpra.record.handling")}</strong> {current.handling}
                  </p>
                )}
                {current.note === "" ? null : (
                  <p className={styles.meta}>
                    {t("nagpra.record.note")} {current.note}
                  </p>
                )}
              </>
            )}
            {m.canChange ? (
              <div className={styles.actions}>
                <label>
                  {t("nagpra.record.category")}{" "}
                  <select
                    name="nagpra-category"
                    value={chosen}
                    disabled={saveMark.isPending}
                    onChange={(event) => {
                      setCategory(event.currentTarget.value as NagpraCategory);
                    }}
                  >
                    <option value="">{t("nagpra.record.choose")}</option>
                    {NAGPRA_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {categoryName(c)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("nagpra.record.handling")}{" "}
                  <textarea
                    name="nagpra-handling"
                    rows={3}
                    maxLength={4000}
                    value={handlingText ?? current?.handling ?? ""}
                    disabled={saveMark.isPending}
                    onChange={(event) => {
                      setHandlingText(event.currentTarget.value);
                    }}
                  />
                </label>
                <label>
                  {t("nagpra.record.note")}{" "}
                  <textarea
                    name="nagpra-note"
                    rows={2}
                    maxLength={4000}
                    value={note ?? current?.note ?? ""}
                    disabled={saveMark.isPending}
                    onChange={(event) => {
                      setNote(event.currentTarget.value);
                    }}
                  />
                </label>
                <Button
                  variant="primary"
                  isDisabled={saveMark.isPending || chosen === ""}
                  onPress={() => {
                    saveMark.mutate({
                      mark: {
                        category: chosen,
                        note: note ?? current?.note ?? "",
                        handling: handlingText ?? current?.handling ?? "",
                      },
                    });
                  }}
                >
                  {current === null ? t("nagpra.record.mark") : t("nagpra.record.save")}
                </Button>
                {current === null ? null : (
                  <Button
                    variant="secondary"
                    isDisabled={saveMark.isPending}
                    onPress={() => {
                      saveMark.mutate({ mark: null });
                    }}
                  >
                    {t("nagpra.record.unmark")}
                  </Button>
                )}
              </div>
            ) : null}
            <div aria-live="polite">
              {saveMark.isError ? (
                <Note tone="amber">{serverWords(saveMark.error)}</Note>
              ) : saveMark.isSuccess ? (
                <Note tone="green">{t("nagpra.record.saved")}</Note>
              ) : null}
            </div>
            {current === null ? null : (
              <Consents
                siteId={siteId}
                recordId={recordId}
                base={base}
                view={consents.data}
                error={consents.error}
              />
            )}
          </>
        )}
      </RecordPanel>
    </>
  );
}

function Consents(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly base: string;
  readonly view: ConsentsView | undefined;
  readonly error: unknown;
}) {
  const queries = useQueryClient();
  const { view, siteId, recordId } = props;
  const address = `${props.base}/consents`;
  const [parties, setParties] = useState("");
  const [givenOn, setGivenOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [uses, setUses] = useState<readonly NagpraConsentUse[]>([]);
  const [conditions, setConditions] = useState("");
  const [reasons, setReasons] = useState<Readonly<Record<string, string>>>({});
  const put = (reply: ConsentsView) => {
    queries.setQueryData(nagpraKey(recordId, "consents"), reply);
  };
  const record = useMutation({
    mutationFn: (consent: unknown) =>
      api<ConsentsView>(address, { method: "POST", body: { consent }, site: siteId }),
    onSuccess: (reply) => {
      put(reply);
      setParties("");
      setGivenOn("");
      setEndsOn("");
      setUses([]);
      setConditions("");
    },
  });
  const withdraw = useMutation({
    mutationFn: (id: string) =>
      api<ConsentsView>(`${address}/${encodeURIComponent(id)}/withdraw`, {
        method: "POST",
        body: { reason: reasons[id] ?? "" },
        site: siteId,
      }),
    onSuccess: (reply, id) => {
      put(reply);
      setReasons((was) => ({ ...was, [id]: "" }));
    },
  });
  const busy = record.isPending || withdraw.isPending;

  return (
    <section aria-labelledby="nagpra-consents-title">
      <h3 id="nagpra-consents-title" className={styles.sectionTitle}>
        {t("nagpra.consent.title")}
      </h3>
      <p className={styles.meta}>{t("nagpra.consent.help")}</p>
      {view === undefined ? (
        props.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(props.error)}
          </Note>
        )
      ) : (
        <>
          {view.consents.length === 0 ? (
            <p>{t("nagpra.consent.none")}</p>
          ) : (
            <ul>
              {view.consents.map((c) => (
                <li key={c.id}>
                  <strong>{c.parties.join("; ")}</strong>{" "}
                  {t("nagpra.consent.given", {
                    day: c.givenOn,
                    uses: c.uses.map(labelOfUse).join(", "),
                  })}
                  {c.endsOn === null ? "" : ` ${t("nagpra.consent.ends", { day: c.endsOn })}`}
                  {c.conditions === "" ? null : <p className={styles.meta}>{c.conditions}</p>}
                  <p className={styles.meta}>
                    {c.withdrawnAt !== null
                      ? t("nagpra.consent.withdrawn", { reason: c.withdrawnReason ?? "" })
                      : c.inForce.length === 0
                        ? t("nagpra.consent.not_in_force")
                        : t("nagpra.consent.in_force", {
                            uses: c.inForce.map(labelOfUse).join(", "),
                          })}
                  </p>
                  {view.canChange && c.withdrawnAt === null ? (
                    <div className={styles.actions}>
                      <label>
                        {t("nagpra.consent.reason")}{" "}
                        <input
                          name={`nagpra-withdraw-reason-${c.id}`}
                          value={reasons[c.id] ?? ""}
                          maxLength={1000}
                          disabled={busy}
                          onChange={(event) => {
                            const typed = event.currentTarget.value;
                            setReasons((was) => ({ ...was, [c.id]: typed }));
                          }}
                        />
                      </label>
                      <Button
                        variant="secondary"
                        isDisabled={busy || (reasons[c.id] ?? "").trim() === ""}
                        onPress={() => {
                          withdraw.mutate(c.id);
                        }}
                      >
                        {t("nagpra.consent.withdraw", { parties: c.parties.join("; ") })}
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {view.canChange ? (
            <div className={styles.actions}>
              <label>
                {t("nagpra.consent.parties")}{" "}
                <textarea
                  name="nagpra-parties"
                  rows={2}
                  value={parties}
                  disabled={busy}
                  onChange={(event) => {
                    setParties(event.currentTarget.value);
                  }}
                />
              </label>
              <label>
                {t("nagpra.consent.given_on")}{" "}
                <input
                  type="date"
                  name="nagpra-given-on"
                  value={givenOn}
                  max={view.today}
                  disabled={busy}
                  onChange={(event) => {
                    setGivenOn(event.currentTarget.value);
                  }}
                />
              </label>
              <fieldset>
                <legend>{t("nagpra.consent.uses")}</legend>
                {NAGPRA_CONSENT_USES.map((u) => (
                  <label key={u}>
                    <input
                      type="checkbox"
                      name={`nagpra-use-${u}`}
                      checked={uses.includes(u)}
                      disabled={busy}
                      onChange={(event) => {
                        const on = event.currentTarget.checked;
                        setUses((was) => (on ? [...was, u] : was.filter((x) => x !== u)));
                      }}
                    />{" "}
                    {labelOfUse(u)}
                  </label>
                ))}
              </fieldset>
              <label>
                {t("nagpra.consent.conditions")}{" "}
                <textarea
                  name="nagpra-conditions"
                  rows={2}
                  maxLength={4000}
                  value={conditions}
                  disabled={busy}
                  onChange={(event) => {
                    setConditions(event.currentTarget.value);
                  }}
                />
              </label>
              <label>
                {t("nagpra.consent.ends_on")}{" "}
                <input
                  type="date"
                  name="nagpra-ends-on"
                  value={endsOn}
                  min={givenOn === "" ? undefined : givenOn}
                  disabled={busy}
                  onChange={(event) => {
                    setEndsOn(event.currentTarget.value);
                  }}
                />
              </label>
              <Button
                variant="primary"
                isDisabled={busy || parties.trim() === "" || givenOn === "" || uses.length === 0}
                onPress={() => {
                  record.mutate({
                    parties: parties
                      .split("\n")
                      .map((p) => p.trim())
                      .filter((p) => p !== ""),
                    givenOn,
                    uses,
                    conditions,
                    endsOn: endsOn === "" ? null : endsOn,
                  });
                }}
              >
                {t("nagpra.consent.record")}
              </Button>
            </div>
          ) : null}
          <div aria-live="polite">
            {record.isError ? (
              <Note tone="amber">{serverWords(record.error)}</Note>
            ) : withdraw.isError ? (
              <Note tone="amber">{serverWords(withdraw.error)}</Note>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
