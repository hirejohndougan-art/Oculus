/**
 * The form that records or changes a rights record (S-629, D-710): what it
 * is, whose, where someone looked for a holder, from when to when and where,
 * what it covers and asks, its fee, its reminder, and the records it is
 * about. The server checks it and says what is missing.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button } from "../components/ui";
import { localToday } from "../events/RecordEvents";
import { t } from "../i18n";
import { RecordPicker, type Picked } from "../records/RecordPicker";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import {
  HOLDERS,
  KINDS,
  RIGHTS_KEY,
  STATUSES,
  TYPES,
  emptyRights,
  formOfRights,
  rightsBody,
  type RightsForm as Form,
  type RightsView,
} from "./rights-words";

export function RightsForm(props: {
  readonly siteId: string;
  /** The rights record being changed, or undefined for a new one. */
  readonly view?: RightsView;
  /** The record a new one is about, when it is made from its page. */
  readonly object?: Picked;
  readonly onDone: (saved: RightsView | undefined) => void;
}) {
  const { view } = props;
  const queries = useQueryClient();
  const [form, setForm] = useState<Form>(() =>
    view === undefined ? emptyRights(props.object) : formOfRights(view, t("rights.unseen")),
  );
  // The version the form was filled from: the screen may read a newer one meanwhile.
  const [version] = useState(view?.version);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Form>) => {
    setForm((now) => ({ ...now, ...patch }));
  };
  const isRight = form.kind === "right";
  const known = !isRight || form.holder === "known";

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      const rights = rightsBody(form);
      const saved =
        view === undefined
          ? await api<RightsView>("/api/rights-records", {
              method: "POST",
              body: { siteId: props.siteId, rights },
            })
          : await api<RightsView>(`/api/rights-records/${encodeURIComponent(view.id)}`, {
              method: "PUT",
              body: { rights, expectedVersion: version },
            });
      await queries.invalidateQueries({ queryKey: RIGHTS_KEY });
      props.onDone(saved);
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  const line = (
    key: "startsOn" | "endsOn" | "territory" | "reference" | "credit" | "feePaidOn" | "remindDays",
    label: string,
    maxLength: number,
    help?: string,
  ) => (
    <TextInput
      day={maxLength === 10}
      label={label}
      value={form[key]}
      onChange={(value) => {
        set({ [key]: value });
      }}
      maxLength={maxLength}
      help={help}
    />
  );
  const text = (key: "covers" | "terms" | "note", label: string) => (
    <TextInput
      label={label}
      value={form[key]}
      onChange={(value) => {
        set({ [key]: value });
      }}
      maxLength={5_000}
      multiline
    />
  );

  return (
    <section
      className={styles.panel}
      aria-label={view === undefined ? t("rights.add") : t("rights.change")}
    >
      <Choice
        label={t("rights.kind")}
        value={form.kind}
        options={KINDS.map((k) => ({ id: k, label: t(`rights.kind.${k}`) }))}
        onChange={(kind) => {
          set({
            kind,
            ...(kind === "right" && form.status !== "ended" ? { status: "active" } : {}),
          });
        }}
        isRequired
      />
      <Choice
        label={t("rights.type")}
        value={form.type}
        options={TYPES.map((k) => ({ id: k, label: t(`rights.type.${k}`) }))}
        onChange={(type) => {
          set({ type });
        }}
        isRequired
      />
      {isRight ? (
        <Choice
          label={t("rights.holder")}
          value={form.holder}
          options={HOLDERS.map((k) => ({ id: k, label: t(`rights.holder.${k}`) }))}
          onChange={(holder) => {
            set({ holder });
          }}
        />
      ) : null}
      {known ? (
        <>
          <TextInput
            label={t(`rights.party.${form.kind}`)}
            value={form.party}
            onChange={(party) => {
              set({ party });
            }}
            maxLength={200}
            isRequired
          />
          <RecordPicker
            label={t("rights.party_record")}
            siteId={props.siteId}
            source="agents"
            value={form.partyRecord}
            onChange={(partyRecord) => {
              set({
                partyRecord,
                ...(partyRecord !== undefined && form.party.trim() === ""
                  ? { party: partyRecord.title.slice(0, 200) }
                  : {}),
              });
            }}
          />
        </>
      ) : null}
      {isRight || form.searches.length > 0 ? (
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>{t("rights.searches")}</legend>
          <p className={styles.meta}>{t("rights.searches_help")}</p>
          {form.searches.map((s, i) => {
            const change = (patch: Partial<typeof s>) => {
              set({ searches: form.searches.map((x, at) => (at === i ? { ...x, ...patch } : x)) });
            };
            return (
              // Rows have no ID of their own; each is edited in place.
              <div key={i} role="group" aria-label={t("rights.search_row", { n: i + 1 })}>
                <TextInput
                  day
                  label={t("rights.search.on")}
                  value={s.on}
                  onChange={(on) => {
                    change({ on });
                  }}
                  maxLength={10}
                />
                <TextInput
                  label={t("rights.search.where")}
                  value={s.where}
                  onChange={(where) => {
                    change({ where });
                  }}
                  maxLength={200}
                />
                <TextInput
                  label={t("rights.search.result")}
                  value={s.result}
                  onChange={(result) => {
                    change({ result });
                  }}
                  maxLength={1_000}
                  multiline
                />
                <Button
                  variant="link"
                  onPress={() => {
                    set({ searches: form.searches.filter((_, at) => at !== i) });
                  }}
                >
                  {t("rights.search_remove", { n: i + 1 })}
                </Button>
              </div>
            );
          })}
          <Button
            variant="secondary"
            onPress={() => {
              set({ searches: [...form.searches, { on: localToday(), where: "", result: "" }] });
            }}
          >
            {t("rights.search_add")}
          </Button>
        </fieldset>
      ) : null}
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t("rights.objects")}</legend>
        {form.objects.length === 0 ? null : (
          <ul aria-label={t("rights.objects")}>
            {form.objects.map((o) => (
              <li key={o.id}>
                {o.title}{" "}
                <Button
                  variant="link"
                  onPress={() => {
                    set({ objects: form.objects.filter((x) => x.id !== o.id) });
                  }}
                >
                  {t("rights.take_off", { title: o.title })}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <RecordPicker
          label={t("rights.find_object")}
          siteId={props.siteId}
          kinds={["object", "archival_unit", "digital_asset"]}
          value={undefined}
          onChange={(picked) => {
            if (picked === undefined || form.objects.some((o) => o.id === picked.id)) return;
            set({ objects: [...form.objects, picked] });
          }}
        />
      </fieldset>
      {line("startsOn", t("rights.starts_on"), 10)}
      {line("endsOn", t("rights.ends_on"), 10, t("rights.ends_on_help"))}
      {line("remindDays", t("rights.remind_days"), 4)}
      {line("territory", t("rights.territory"), 200, t("rights.territory_help"))}
      {text("covers", t(`rights.covers.${form.kind}`))}
      {text("terms", t("rights.terms"))}
      {line("credit", t("rights.credit"), 200)}
      {line("reference", t("rights.reference"), 200)}
      {isRight ? null : (
        <>
          <TextInput
            label={t("rights.fee")}
            value={form.amount}
            onChange={(amount) => {
              set({ amount });
            }}
            maxLength={16}
          />
          {form.amount.trim() === "" ? null : (
            <>
              <TextInput
                label={t("rights.currency")}
                value={form.currency}
                onChange={(currency) => {
                  set({ currency });
                }}
                maxLength={3}
              />
              {line("feePaidOn", t("rights.fee_paid_on"), 10)}
            </>
          )}
        </>
      )}
      {text("note", t("rights.note"))}
      <Choice
        label={t("rights.status")}
        value={form.status}
        options={STATUSES.filter((s) => !isRight || s === "active" || s === "ended").map((s) => ({
          id: s,
          label: t(`rights.status.${s}`),
        }))}
        onChange={(status) => {
          set({ status });
        }}
      />
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button isDisabled={busy} onPress={() => void save()}>
          {t("rights.save")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            props.onDone(undefined);
          }}
        >
          {t("common.cancel")}
        </Button>
      </div>
    </section>
  );
}
