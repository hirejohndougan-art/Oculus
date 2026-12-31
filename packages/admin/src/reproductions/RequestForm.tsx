/**
 * The form that records or changes a request for copies (S-630, D-711): who
 * asked, what for, of which records and what of each, its fee and license.
 * Its answer and its copies have forms of their own (RequestSteps.tsx).
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button } from "../components/ui";
import { localToday } from "../events/RecordEvents";
import { t } from "../i18n";
import { RecordPicker } from "../records/RecordPicker";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { RIGHTS_KEY, type RightsList } from "../rights/rights-words";
import {
  PURPOSES,
  REQUESTS_KEY,
  emptyRequest,
  formOfRequest,
  requestBody,
  type RequestForm as Form,
  type RequestView,
} from "./reproduction-words";

export function RequestForm(props: {
  readonly siteId: string;
  /** The request being changed, or undefined for a new one. */
  readonly view?: RequestView;
  readonly onDone: (saved: RequestView | undefined) => void;
}) {
  const { siteId } = props;
  // As it was when the form opened: saved over a newer version, it would undo
  // someone else's change without a word (S-1969).
  const [view] = useState(props.view);
  const queries = useQueryClient();
  const [form, setForm] = useState<Form>(() =>
    view === undefined ? emptyRequest(localToday()) : formOfRequest(view, t("copies.unseen")),
  );
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const licenses = useQuery({
    queryKey: [...RIGHTS_KEY, siteId],
    queryFn: () => api<RightsList>(`/api/rights-records?siteId=${encodeURIComponent(siteId)}`),
    retry: false,
  });
  const set = (patch: Partial<Form>) => {
    setForm((now) => ({ ...now, ...patch }));
  };

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      const request = requestBody(form, view?.request);
      const saved =
        view === undefined
          ? await api<RequestView>("/api/reproduction-requests", {
              method: "POST",
              body: { siteId, request },
            })
          : await api<RequestView>(`/api/reproduction-requests/${encodeURIComponent(view.id)}`, {
              method: "PUT",
              body: { request, expectedVersion: view.version },
            });
      await queries.invalidateQueries({ queryKey: REQUESTS_KEY });
      props.onDone(saved);
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  const line = (
    key: "askedOn" | "neededBy" | "amount" | "currency" | "feePaidOn" | "credit",
    label: string,
    maxLength: number,
  ) => (
    <TextInput
      day={maxLength === 10}
      label={label}
      value={form[key]}
      onChange={(value) => {
        set({ [key]: value });
      }}
      maxLength={maxLength}
    />
  );
  const granted = (licenses.data?.rights ?? []).filter(
    (r) => r.kind === "granted" && (r.state !== "closed" || r.id === form.rightsId),
  );
  return (
    <section
      className={styles.panel}
      aria-label={view === undefined ? t("copies.add") : t("copies.change")}
    >
      <TextInput
        label={t("copies.requester")}
        value={form.requester}
        onChange={(requester) => {
          set({ requester });
        }}
        maxLength={200}
        isRequired
      />
      <RecordPicker
        label={t("copies.requester_record")}
        siteId={siteId}
        source="agents"
        value={form.requesterRecord}
        onChange={(requesterRecord) => {
          set({
            requesterRecord,
            ...(requesterRecord !== undefined && form.requester.trim() === ""
              ? { requester: requesterRecord.title.slice(0, 200) }
              : {}),
          });
        }}
      />
      {line("askedOn", t("copies.asked_on"), 10)}
      <Choice
        label={t("copies.purpose")}
        value={form.purpose}
        options={PURPOSES.map((p) => ({ id: p, label: t(`copies.purpose.${p}`) }))}
        onChange={(purpose) => {
          set({ purpose });
        }}
        isRequired
      />
      <TextInput
        label={t("copies.details")}
        value={form.details}
        onChange={(details) => {
          set({ details });
        }}
        maxLength={5_000}
        multiline
      />
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t("copies.items")}</legend>
        {form.items.map((item, i) => (
          <div key={item.id} role="group" aria-label={item.title}>
            <p>
              {item.title}{" "}
              <Button
                variant="link"
                onPress={() => {
                  set({ items: form.items.filter((x) => x.id !== item.id) });
                }}
              >
                {t("copies.take_off", { title: item.title })}
              </Button>
            </p>
            <TextInput
              label={t("copies.what")}
              value={item.what}
              onChange={(what) => {
                set({ items: form.items.map((x, at) => (at === i ? { ...x, what } : x)) });
              }}
              maxLength={1_000}
            />
          </div>
        ))}
        <RecordPicker
          label={t("copies.find_item")}
          siteId={siteId}
          kinds={["object", "archival_unit", "digital_asset"]}
          value={undefined}
          onChange={(picked) => {
            if (picked === undefined || form.items.some((x) => x.id === picked.id)) return;
            set({ items: [...form.items, { ...picked, what: "" }] });
          }}
        />
      </fieldset>
      {line("neededBy", t("copies.needed_by"), 10)}
      {line("amount", t("copies.fee"), 16)}
      {form.amount.trim() === "" ? null : (
        <>
          {line("currency", t("copies.currency"), 3)}
          {line("feePaidOn", t("copies.fee_paid_on"), 10)}
        </>
      )}
      {granted.length === 0 && form.rightsId === "" ? null : (
        <Choice
          label={t("copies.license")}
          help={t("copies.license_help")}
          value={form.rightsId}
          options={[
            { id: "", label: t("copies.license_none") },
            ...granted.map((r) => ({
              id: r.id,
              label: r.reference === "" ? r.party : `${r.party} (${r.reference})`,
            })),
          ]}
          onChange={(rightsId) => {
            set({ rightsId });
          }}
        />
      )}
      {line("credit", t("copies.credit"), 200)}
      <TextInput
        label={t("copies.note")}
        value={form.note}
        onChange={(note) => {
          set({ note });
        }}
        maxLength={5_000}
        multiline
      />
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button isDisabled={busy} onPress={() => void save()}>
          {t("copies.save")}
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
