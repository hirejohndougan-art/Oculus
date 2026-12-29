/**
 * A record's "TK and BC Labels" panel (T-173d, T-173a): the Local Contexts
 * Labels and Notices on it, in order, each with its community and the
 * community's own wording (in its language); for whoever the server says
 * may change them, adding one and removing one, the whole list sent each
 * time. Someone who can't change them sees the panel only when the record
 * has some. Loaded when shown, outside the admin's first load.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CULTURAL_LABEL_KINDS } from "@oculus/core/cultural-labels";
import { ApiError, api, problemText, serverWords } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { RecordPanel } from "./RecordPanel";
import styles from "./Records.module.css";

interface LabelView {
  readonly code: string;
  readonly name: string;
  readonly abbreviation: string;
  readonly community: string;
  readonly text: string;
  readonly language: string | null;
  readonly projectId: string | null;
}

interface LabelsView {
  readonly recordId: string;
  readonly labels: readonly LabelView[];
  readonly setAt: string | null;
  readonly canChange: boolean;
}

type LabelInput = Pick<LabelView, "code" | "community" | "text" | "language" | "projectId">;

interface HubProject {
  readonly projectId: string;
  readonly title: string;
  readonly labels: readonly LabelInput[];
  readonly unmatched: readonly string[];
}

export const recordLabelsKey = (recordId: string) =>
  ["record", recordId, "cultural-labels"] as const;

const input = (l: LabelInput): LabelInput => ({
  code: l.code,
  community: l.community,
  text: l.text,
  language: l.language,
  projectId: l.projectId,
});

/** Why a fetch from the Hub failed, in words staff can act on (S-612). */
function hubProblem(error: unknown): string {
  switch (error instanceof ApiError ? error.code : "") {
    case "hub_project_not_found":
      return t("labels.hub.not_found");
    case "hub_refused":
      return t("labels.hub.refused");
    case "hub_unavailable":
    case "hub_busy":
      return t("labels.hub.unavailable");
    default:
      return serverWords(error);
  }
}

export function CulturalLabelsPanel(props: { readonly siteId: string; readonly recordId: string }) {
  const queries = useQueryClient();
  const address = `/api/records/${encodeURIComponent(props.recordId)}/cultural-labels`;
  const read = useQuery({
    queryKey: recordLabelsKey(props.recordId),
    queryFn: () => api<LabelsView>(address, { site: props.siteId }),
    retry: false,
  });
  const [code, setCode] = useState(CULTURAL_LABEL_KINDS[0]?.code ?? "");
  const [community, setCommunity] = useState("");
  const [wording, setWording] = useState("");
  const [language, setLanguage] = useState("");
  const [projectId, setProjectId] = useState("");
  const hubStatus = useQuery({
    queryKey: ["local-contexts", "status"] as const,
    queryFn: () => api<{ enabled: boolean }>("/api/local-contexts/status", { site: props.siteId }),
    retry: false,
    staleTime: 5 * 60_000,
  });
  const fetchHub = useMutation({
    mutationFn: (id: string) =>
      api<HubProject>(`/api/local-contexts/projects/${encodeURIComponent(id)}`, {
        site: props.siteId,
      }),
  });
  const save = useMutation({
    mutationFn: (labels: LabelInput[]) =>
      api<LabelsView>(address, { method: "PUT", body: { labels }, site: props.siteId }),
    onSuccess: (reply) => {
      queries.setQueryData(recordLabelsKey(props.recordId), reply);
    },
  });

  if (read.isError && read.error instanceof ApiError && [403, 404].includes(read.error.status)) {
    return null;
  }
  const view = read.data;
  if (view !== undefined && !view.canChange && view.labels.length === 0) return null;
  const current = (view?.labels ?? []).map(input);

  return (
    <RecordPanel
      titleId="cultural-labels-title"
      title={t("labels.record.title")}
      status={
        view === undefined ? undefined : t("records.panel.count", { count: view.labels.length })
      }
    >
      <p className={styles.meta}>{t("labels.record.help")}</p>
      {view === undefined ? (
        read.isError ? (
          <Note tone="amber" alert>
            {problemText(read.error)}
          </Note>
        ) : (
          <p role="status">{t("common.loading")}</p>
        )
      ) : (
        <>
          {view.labels.length === 0 ? (
            <p>{t("labels.record.none")}</p>
          ) : (
            <ul>
              {view.labels.map((label, at) => (
                <li key={`${label.code}-${label.community}`}>
                  <strong>
                    {label.name}
                    {label.abbreviation === "" ? "" : ` (${label.abbreviation})`}
                  </strong>
                  {label.community === "" ? "" : `: ${label.community}`}
                  {label.text === "" ? null : (
                    <p className={styles.meta} lang={label.language ?? undefined}>
                      {label.text}
                    </p>
                  )}
                  {view.canChange ? (
                    <Button
                      variant="secondary"
                      isDisabled={save.isPending}
                      onPress={() => {
                        save.mutate(current.filter((_, i) => i !== at));
                      }}
                    >
                      {t("labels.record.remove", { name: label.name })}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {view.canChange ? (
            <div className={styles.actions}>
              <label>
                {t("labels.record.kind")}{" "}
                <select
                  name="label-kind"
                  value={code}
                  disabled={save.isPending}
                  onChange={(event) => {
                    setCode(event.currentTarget.value);
                  }}
                >
                  {CULTURAL_LABEL_KINDS.map((k) => (
                    <option key={k.code} value={k.code}>
                      {k.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("labels.record.community")}{" "}
                <input
                  name="label-community"
                  value={community}
                  maxLength={200}
                  disabled={save.isPending}
                  onChange={(event) => {
                    setCommunity(event.currentTarget.value);
                  }}
                />
              </label>
              <label>
                {t("labels.record.wording")}{" "}
                <textarea
                  name="label-wording"
                  rows={2}
                  value={wording}
                  maxLength={3000}
                  disabled={save.isPending}
                  onChange={(event) => {
                    setWording(event.currentTarget.value);
                  }}
                />
              </label>
              <label>
                {t("labels.record.language")}{" "}
                <input
                  name="label-language"
                  value={language}
                  size={6}
                  maxLength={35}
                  disabled={save.isPending}
                  onChange={(event) => {
                    setLanguage(event.currentTarget.value);
                  }}
                />
              </label>
              <Button
                variant="primary"
                isDisabled={save.isPending}
                onPress={() => {
                  save.mutate(
                    [
                      ...current,
                      {
                        code,
                        community: community.trim(),
                        text: wording.trim(),
                        language: language.trim() === "" ? null : language.trim(),
                        projectId: null,
                      },
                    ],
                    {
                      // Only what was typed here and is now saved: never when the Hub's are used.
                      onSuccess: () => {
                        setCommunity("");
                        setWording("");
                        setLanguage("");
                      },
                    },
                  );
                }}
              >
                {t("labels.record.add")}
              </Button>
            </div>
          ) : null}
          {view.canChange && hubStatus.data !== undefined ? (
            hubStatus.data.enabled ? (
              <div className={styles.actions}>
                <label>
                  {t("labels.hub.project")}{" "}
                  <input
                    name="label-hub-project"
                    value={projectId}
                    size={38}
                    maxLength={36}
                    disabled={fetchHub.isPending || save.isPending}
                    onChange={(event) => {
                      setProjectId(event.currentTarget.value);
                    }}
                  />
                </label>
                <Button
                  variant="secondary"
                  isDisabled={fetchHub.isPending || projectId.trim() === ""}
                  onPress={() => {
                    fetchHub.mutate(projectId.trim());
                  }}
                >
                  {t("labels.hub.fetch")}
                </Button>
                {fetchHub.isError ? (
                  <Note tone="amber">{hubProblem(fetchHub.error)}</Note>
                ) : fetchHub.data === undefined ? null : (
                  <div role="status">
                    <p>
                      {t("labels.hub.found", {
                        count: fetchHub.data.labels.length,
                        title: fetchHub.data.title,
                      })}
                    </p>
                    {fetchHub.data.unmatched.length === 0 ? null : (
                      <p className={styles.meta}>
                        {t("labels.hub.unmatched", { names: fetchHub.data.unmatched.join(", ") })}
                      </p>
                    )}
                    <Button
                      variant="primary"
                      isDisabled={save.isPending || fetchHub.data.labels.length === 0}
                      onPress={() => {
                        const found = fetchHub.data;
                        save.mutate([
                          ...current.filter((l) => l.projectId !== found.projectId),
                          ...found.labels.map(input),
                        ]);
                      }}
                    >
                      {t("labels.hub.use")}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <p className={styles.meta}>{t("labels.hub.off")}</p>
            )
          ) : null}
          <div aria-live="polite">
            {save.isError ? (
              <Note tone="amber">{serverWords(save.error)}</Note>
            ) : save.isSuccess ? (
              <Note tone="green">{t("labels.record.saved")}</Note>
            ) : null}
          </div>
        </>
      )}
    </RecordPanel>
  );
}
