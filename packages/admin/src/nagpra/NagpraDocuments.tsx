/**
 * NAGPRA summaries and inventories (T-171c2; storage and rules T-171c1,
 * D-607): every one the person may see, soonest deadline first, with the
 * reminder ahead of each deadline (90 days, then 30, then overdue) and of an
 * inventory's notice of inventory completion, on the organization's day.
 * Nothing is sent (D-004): the reminders are shown here. A form starts one
 * on a site the server allows. Fetched when opened (the admin's first load).
 *
 * STAFF ONLY. Not legal advice: Oculus works out the rule's deadlines; the
 * staff and the consulting parties decide.
 */
import { useState } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import {
  documentsKey,
  useDocuments,
  type DocumentSummary,
  type DocumentView,
  type Kind,
  type Reminder,
} from "./queries";
import { refusalText } from "./save";

const SITUATIONS: Record<Kind, readonly string[]> = {
  summary: ["acquired", "located", "federal_funds"],
  inventory: ["acquired", "located", "federal_funds", "submitted_before_2024"],
};

export function situationOptions(kind: Kind) {
  return SITUATIONS[kind].map((id) => ({ id, label: t(`nagpra.docs.situation.${id}`) }));
}

/** The reminder's words, or null for none. */
export function reminderText(reminder: Reminder | null, day: string): string | null {
  if (reminder === null) return null;
  return t(`nagpra.docs.reminder.${reminder}`, { day });
}

function ReminderNote(props: { readonly doc: DocumentSummary }) {
  const { doc } = props;
  const own = reminderText(doc.reminder, doc.dueOn);
  const notice = doc.noticeDue === null ? null : reminderText(doc.noticeReminder, doc.noticeDue);
  const request =
    doc.requestDueOn === null ? null : reminderText(doc.requestReminder, doc.requestDueOn);
  if (own === null && notice === null && request === null) return null;
  return (
    <>
      {own === null ? null : (
        <Note tone={doc.reminder === "overdue" ? "amber" : "blue"}>{own}</Note>
      )}
      {notice === null ? null : (
        <Note tone={doc.noticeReminder === "overdue" ? "amber" : "blue"}>
          {t("nagpra.docs.notice_reminder", { text: notice })}
        </Note>
      )}
      {request === null ? null : (
        <Note tone={doc.requestReminder === "overdue" ? "amber" : "blue"}>
          {t("nagpra.req.reminder", { text: request })}
        </Note>
      )}
    </>
  );
}

export function NagpraDocuments() {
  const list = useDocuments();
  const me = useMe();
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [siteId, setSiteId] = useState("");
  const [kind, setKind] = useState<Kind>("inventory");
  const [title, setTitle] = useState("");
  const [situation, setSituation] = useState("acquired");
  const [situationOn, setSituationOn] = useState("");
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const siteName = (id: string) =>
    me.data?.sites.find((s) => s.siteId === id)?.siteName ?? t("nagpra.docs.unknown_site");
  const view = list.data;
  const canCreateOn = view?.canCreateOn ?? [];
  const chosenSite =
    siteId !== "" ? siteId : canCreateOn.length === 1 ? (canCreateOn[0] ?? "") : "";

  const start = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      const made = await api<DocumentView>("/api/nagpra/documents", {
        body: {
          siteId: chosenSite,
          kind,
          document: {
            title,
            situation,
            situationOn: situation === "submitted_before_2024" ? null : situationOn,
          },
        },
      });
      await queries.invalidateQueries({ queryKey: documentsKey });
      void navigate(`/nagpra/documents/${made.id}`);
    } catch (error) {
      setProblem(refusalText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t("nagpra.docs.title")}</h1>
          <p className={styles.lead}>{t("nagpra.docs.lead")}</p>
        </div>
      </div>
      {view === undefined ? (
        list.isError ? (
          <Note tone="amber" alert>
            {problemText(list.error)}
          </Note>
        ) : (
          <p role="status">{t("common.loading")}</p>
        )
      ) : (
        <>
          <section className={styles.panel} aria-labelledby="nagpra-docs-list">
            <h2 id="nagpra-docs-list" className={styles.sectionTitle}>
              {t("nagpra.docs.by_deadline", { today: view.today })}
            </h2>
            {view.documents.length === 0 ? (
              <p className={styles.meta}>{t("nagpra.docs.none")}</p>
            ) : (
              <ul>
                {view.documents.map((doc) => (
                  <li key={doc.id}>
                    <TextLink href={`/nagpra/documents/${doc.id}`}>{doc.title}</TextLink>
                    <p className={styles.meta}>
                      {t(`nagpra.docs.kind.${doc.kind}`)} · {siteName(doc.siteId)} ·{" "}
                      {doc.completedOn === null
                        ? t("nagpra.docs.due", { day: doc.dueOn })
                        : t("nagpra.docs.completed", { day: doc.completedOn })}{" "}
                      · {t("nagpra.docs.entries", { count: doc.items })}
                      {doc.requestsOpen > 0
                        ? ` · ${t("nagpra.req.open_count", { count: doc.requestsOpen })}`
                        : ""}
                      {doc.extensionsWaiting > 0 ? ` · ${t("nagpra.docs.extension_waiting")}` : ""}
                    </p>
                    <ReminderNote doc={doc} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          {canCreateOn.length === 0 ? null : (
            <section className={styles.panel} aria-labelledby="nagpra-docs-start">
              <h2 id="nagpra-docs-start" className={styles.sectionTitle}>
                {t("nagpra.docs.start")}
              </h2>
              {canCreateOn.length > 1 ? (
                <Choice
                  label={t("nagpra.docs.site")}
                  value={chosenSite}
                  onChange={setSiteId}
                  options={canCreateOn.map((id) => ({ id, label: siteName(id) }))}
                />
              ) : null}
              <Choice
                label={t("nagpra.docs.kind_label")}
                value={kind}
                onChange={(v) => {
                  setKind(v as Kind);
                  if (v === "summary" && situation === "submitted_before_2024") {
                    setSituation("acquired");
                  }
                }}
                options={[
                  { id: "inventory", label: t("nagpra.docs.kind.inventory") },
                  { id: "summary", label: t("nagpra.docs.kind.summary") },
                ]}
              />
              <TextInput
                label={t("nagpra.docs.field.title")}
                value={title}
                onChange={setTitle}
                maxLength={300}
                name="title"
              />
              <Choice
                label={t("nagpra.docs.field.situation")}
                value={situation}
                onChange={setSituation}
                options={situationOptions(kind)}
              />
              {situation === "submitted_before_2024" ? null : (
                <TextInput
                  label={t("nagpra.docs.field.situation_on")}
                  value={situationOn}
                  onChange={setSituationOn}
                  help={t("nagpra.docs.day_help")}
                  maxLength={10}
                  name="situationOn"
                />
              )}
              <div className={styles.actions}>
                <Button
                  isDisabled={busy || chosenSite === "" || title.trim() === ""}
                  onPress={() => void start()}
                >
                  {t("nagpra.docs.start_button")}
                </Button>
              </div>
              {problem === undefined ? null : (
                <Note tone="amber" alert>
                  {problem}
                </Note>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}
