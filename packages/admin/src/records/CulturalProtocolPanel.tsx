/**
 * A record's "Cultural protocol" panel (T-172d, D-502, D-507): the protocol
 * it is under, if any, and a choice of its site's protocols. The server
 * says what the person may do: put a record that has none under one
 * (editing or publishing it: it only ever takes something off the public),
 * and change or take off its protocol (publishing it). Someone who may do
 * neither doesn't see the panel.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { useCulturalProtocols } from "../sitesettings/CulturalProtocolsSection";
import { issuesIn, whenText } from "./model";
import { RecordPanel } from "./RecordPanel";
import styles from "./Records.module.css";

interface RecordProtocolView {
  readonly recordId: string;
  readonly protocol: {
    readonly id: string;
    readonly name: string;
    readonly access: "open" | "group" | "strict";
  } | null;
  readonly setAt: string | null;
  readonly canSet: boolean;
  readonly canChange: boolean;
}

export const recordProtocolKey = (recordId: string) =>
  ["record", recordId, "cultural-protocol"] as const;

/** The refusals the panel says in its own words; the rest as `problemText` says them. */
const PROBLEMS: Readonly<Record<string, string>> = {
  not_permitted: "protocols.record.publisher_only",
};

export function CulturalProtocolPanel(props: {
  readonly siteId: string;
  readonly recordId: string;
}) {
  const queries = useQueryClient();
  const address = `/api/records/${encodeURIComponent(props.recordId)}/cultural-protocol`;
  const read = useQuery({
    queryKey: recordProtocolKey(props.recordId),
    queryFn: () => api<RecordProtocolView>(address, { site: props.siteId }),
    retry: false,
  });
  const protocols = useCulturalProtocols(props.siteId);
  const [chosen, setChosen] = useState("");
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  const [busy, setBusy] = useState(false);
  // A ref, not only state: a second press before the re-render must not send twice.
  const sending = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status !== undefined) statusRef.current?.focus();
  }, [status]);

  async function change(protocolId: string | null) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    let result: { tone: "green" | "amber"; text: string };
    try {
      const reply = await api<RecordProtocolView>(address, {
        method: "PUT",
        body: { protocolId },
        site: props.siteId,
      });
      queries.setQueryData(recordProtocolKey(props.recordId), reply);
      result = { tone: "green", text: t("protocols.record.done") };
      setChosen("");
    } catch (error) {
      const code =
        error instanceof ApiError && (error.status === 422 || error.status === 403)
          ? (issuesIn(error.body)[0]?.code ?? error.code)
          : undefined;
      const key = code !== undefined && Object.hasOwn(PROBLEMS, code) ? PROBLEMS[code] : undefined;
      result = { tone: "amber", text: key === undefined ? problemText(error) : t(key) };
      await queries.invalidateQueries({ queryKey: recordProtocolKey(props.recordId) });
    }
    setStatus(result);
    setBusy(false);
    sending.current = false;
  }

  // Out of sight or not theirs to change: nothing to show here.
  if (read.isError && read.error instanceof ApiError && [403, 404].includes(read.error.status)) {
    return null;
  }
  if (read.isSuccess && !read.data.canSet && !read.data.canChange) return null;

  const current = read.data?.protocol ?? null;
  const may =
    read.data === undefined ? false : current === null ? read.data.canSet : read.data.canChange;
  const choices = (protocols.data ?? []).filter((p) => p.id !== current?.id);

  return (
    <RecordPanel
      titleId="cultural-protocol-title"
      title={t("protocols.record.title")}
      status={read.data === undefined ? undefined : (current?.name ?? t("records.panel.none"))}
    >
      <p className={styles.meta}>{t("protocols.record.help")}</p>
      <div ref={statusRef} tabIndex={-1} aria-live="polite" aria-atomic="true">
        {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
      </div>
      {read.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : read.isError ? (
        <Note tone="amber" alert>
          {t("protocols.record.unreadable", { problem: problemText(read.error) })}
        </Note>
      ) : (
        <>
          <p>
            {current === null
              ? t("protocols.record.none")
              : t("protocols.record.under", {
                  name: current.name,
                  access: t(`protocols.access.${current.access}`),
                  when: read.data.setAt === null ? "" : whenText(read.data.setAt),
                })}
          </p>
          <p className={styles.meta}>{t("protocols.record.from_above")}</p>
          {!may ? (
            <p className={styles.meta}>{t("protocols.record.publisher_only")}</p>
          ) : protocols.data?.length === 0 ? (
            <p className={styles.meta}>{t("protocols.record.no_protocols")}</p>
          ) : (
            <div className={styles.actions}>
              {choices.length === 0 ? null : (
                <>
                  <label>
                    {t("protocols.record.choose")}{" "}
                    <select
                      name="cultural-protocol"
                      value={chosen}
                      disabled={busy}
                      onChange={(event) => {
                        setChosen(event.currentTarget.value);
                      }}
                    >
                      <option value="">{t("protocols.record.choose_none")}</option>
                      {choices.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({t(`protocols.access.${p.access}`)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button
                    variant="primary"
                    isDisabled={busy || chosen === ""}
                    onPress={() => void change(chosen)}
                  >
                    {current === null ? t("protocols.record.put") : t("protocols.record.change")}
                  </Button>
                </>
              )}
              {current === null ? null : (
                <Button variant="secondary" isDisabled={busy} onPress={() => void change(null)}>
                  {t("protocols.record.take_off")}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </RecordPanel>
  );
}
