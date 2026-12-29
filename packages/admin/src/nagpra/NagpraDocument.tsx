/**
 * One NAGPRA summary or inventory (T-171c2; rules T-171c1, D-607): its
 * fields and deadline (worked out, set by hand, or moved by an extension),
 * the day it was completed, its entries (marked records only, with their
 * counts and, in an inventory, the determination), its extensions (asked
 * for, then granted or denied once), its history, and drafts of the notice
 * of inventory completion and the notice of intended repatriation for staff
 * to edit and copy, and its consulting parties and record of consultation
 * (T-171d1, NagpraConsultation.tsx), and its repatriation requests
 * (T-171e, NagpraRequests.tsx). Nothing is sent or published (D-004). The server decides
 * who may see and change it; its words are shown as given.
 *
 * STAFF ONLY. Not legal advice.
 */
import { useState } from "react";
import { useParams } from "react-router";
import {
  draftNoticeOfIntendedRepatriation,
  draftNoticeOfInventoryCompletion,
} from "@oculus/core/nagpra";
import { problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { Consultation } from "./NagpraConsultation";
import { Requests } from "./NagpraRequests";
import { reminderText, situationOptions } from "./NagpraDocuments";
import { Problem, useSave } from "./save";
import {
  useDocument,
  useHistory,
  type DocumentFields,
  type DocumentView,
  type Entry,
} from "./queries";

const TEXT_FIELDS = ["description", "location", "acquisition", "hazards", "other"] as const;
const DETERMINATIONS = ["lineal_descendant", "clearly_identified", "reasonably_identified", "none"];

/** What the fields form shows, as stored: typed text is kept until this itself changes. */
const fieldsStored = (doc: DocumentView) =>
  JSON.stringify([
    doc.title,
    doc.situation,
    doc.situationOn,
    ...TEXT_FIELDS.map((key) => doc[key]),
    doc.dueSource,
    doc.dueOn,
    doc.completedOn,
  ]);

function FieldsForm(props: { readonly doc: DocumentView }) {
  const { doc } = props;
  const { save, problem, busy } = useSave(doc.id);
  const [fields, setFields] = useState<DocumentFields>({
    title: doc.title,
    situation: doc.situation,
    situationOn: doc.situationOn,
    description: doc.description,
    location: doc.location,
    acquisition: doc.acquisition,
    hazards: doc.hazards,
    other: doc.other,
  });
  const [dueOn, setDueOn] = useState(doc.dueSource === "staff" ? doc.dueOn : "");
  const [completedOn, setCompletedOn] = useState(doc.completedOn ?? "");
  const set = (key: keyof DocumentFields) => (value: string) => {
    setFields({ ...fields, [key]: value });
  };
  const submit = () =>
    save("", "PUT", {
      expectedVersion: doc.version,
      document: {
        ...fields,
        situationOn: fields.situation === "submitted_before_2024" ? null : fields.situationOn,
      },
      // Empty: worked out again; a day: set by hand. An extension's deadline is kept.
      ...(doc.dueSource === "extension" && dueOn === ""
        ? {}
        : { dueOn: dueOn === "" ? null : dueOn }),
      completedOn: completedOn === "" ? null : completedOn,
    });
  return (
    <section className={styles.panel} aria-labelledby="nagpra-doc-fields">
      <h2 id="nagpra-doc-fields" className={styles.sectionTitle}>
        {t("nagpra.docs.fields")}
      </h2>
      <TextInput
        label={t("nagpra.docs.field.title")}
        value={fields.title}
        onChange={set("title")}
        maxLength={300}
      />
      <Choice
        label={t("nagpra.docs.field.situation")}
        value={fields.situation}
        onChange={set("situation")}
        options={situationOptions(doc.kind)}
      />
      {fields.situation === "submitted_before_2024" ? null : (
        <TextInput
          label={t("nagpra.docs.field.situation_on")}
          value={fields.situationOn ?? ""}
          onChange={set("situationOn")}
          help={t("nagpra.docs.day_help")}
          maxLength={10}
        />
      )}
      {TEXT_FIELDS.map((key) => (
        <TextInput
          key={key}
          label={t(`nagpra.docs.field.${key}`)}
          value={fields[key]}
          onChange={set(key)}
          multiline
          maxLength={4000}
        />
      ))}
      <TextInput
        label={t("nagpra.docs.field.due_on")}
        value={dueOn}
        onChange={setDueOn}
        help={t("nagpra.docs.due_help", { day: doc.workedOutDue })}
        maxLength={10}
      />
      <TextInput
        label={t("nagpra.docs.field.completed_on")}
        value={completedOn}
        onChange={setCompletedOn}
        help={t("nagpra.docs.day_help")}
        maxLength={10}
      />
      <div className={styles.actions}>
        <Button isDisabled={busy} onPress={() => void submit()}>
          {t("nagpra.docs.save")}
        </Button>
      </div>
      <Problem text={problem} />
    </section>
  );
}

function EntryRow(props: { readonly doc: DocumentView; readonly entry: Entry }) {
  const { doc, entry } = props;
  const { save, problem, busy } = useSave(doc.id);
  const path = `/items/${encodeURIComponent(entry.recordId)}`;
  return (
    <tr>
      <td>
        {entry.title === null ? (
          t("nagpra.docs.entry_hidden")
        ) : (
          <TextLink href={`/records/${entry.recordId}`}>{entry.title}</TextLink>
        )}
        {entry.note === "" ? null : <p className={styles.meta}>{entry.note}</p>}
        <Problem text={problem} />
      </td>
      {doc.kind === "inventory" ? <td>{entry.individuals ?? 0}</td> : null}
      <td>{entry.objects}</td>
      {doc.kind === "inventory" ? (
        <td>
          {entry.determination === null
            ? t("nagpra.docs.determination.not_made")
            : t(`nagpra.docs.determination.${entry.determination}`)}
        </td>
      ) : null}
      <td>
        {doc.canChange ? (
          <Button variant="secondary" isDisabled={busy} onPress={() => void save(path, "DELETE")}>
            {t("nagpra.docs.entry_remove")}
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

function Entries(props: { readonly doc: DocumentView }) {
  const { doc } = props;
  const { save, problem, busy } = useSave(doc.id);
  const [recordId, setRecordId] = useState("");
  const [individuals, setIndividuals] = useState("");
  const [objects, setObjects] = useState("");
  const [determination, setDetermination] = useState("");
  const [note, setNote] = useState("");
  const number = (text: string) => (text.trim() === "" ? 0 : Number(text));
  const add = async () => {
    const item: Record<string, unknown> = { objects: number(objects), note };
    if (doc.kind === "inventory") {
      item.individuals = number(individuals);
      item.determination = determination === "" ? null : determination;
    }
    const ok = await save(`/items/${encodeURIComponent(recordId.trim())}`, "PUT", { item });
    if (ok) {
      setRecordId("");
      setIndividuals("");
      setObjects("");
      setDetermination("");
      setNote("");
    }
  };
  return (
    <section className={styles.panel} aria-labelledby="nagpra-doc-entries">
      <h2 id="nagpra-doc-entries" className={styles.sectionTitle}>
        {t("nagpra.docs.entries_title")}
      </h2>
      <p className={styles.meta}>
        {doc.kind === "inventory"
          ? t("nagpra.docs.totals_inventory", doc.totals)
          : t("nagpra.docs.totals_summary", doc.totals)}
      </p>
      {doc.entries.length === 0 ? (
        <p className={styles.meta}>{t("nagpra.docs.no_entries")}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{t("nagpra.docs.col.record")}</th>
                {doc.kind === "inventory" ? (
                  <th scope="col">{t("nagpra.docs.col.individuals")}</th>
                ) : null}
                <th scope="col">{t("nagpra.docs.col.objects")}</th>
                {doc.kind === "inventory" ? (
                  <th scope="col">{t("nagpra.docs.col.determination")}</th>
                ) : null}
                <th scope="col">
                  <span className="visually-hidden">{t("nagpra.docs.col.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {doc.entries.map((entry) => (
                <EntryRow key={entry.recordId} doc={doc} entry={entry} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {doc.canChange ? (
        <>
          <h3 className={styles.legend}>{t("nagpra.docs.entry_add")}</h3>
          <p className={styles.meta}>{t("nagpra.docs.entry_add_help")}</p>
          <TextInput
            label={t("nagpra.docs.field.record_id")}
            value={recordId}
            onChange={setRecordId}
            maxLength={36}
          />
          {doc.kind === "inventory" ? (
            <TextInput
              label={t("nagpra.docs.col.individuals")}
              value={individuals}
              onChange={setIndividuals}
              maxLength={7}
            />
          ) : null}
          <TextInput
            label={t("nagpra.docs.col.objects")}
            value={objects}
            onChange={setObjects}
            maxLength={7}
          />
          {doc.kind === "inventory" ? (
            <Choice
              label={t("nagpra.docs.col.determination")}
              value={determination}
              onChange={setDetermination}
              options={[
                { id: "", label: t("nagpra.docs.determination.not_made") },
                ...DETERMINATIONS.map((id) => ({
                  id,
                  label: t(`nagpra.docs.determination.${id}`),
                })),
              ]}
            />
          ) : null}
          <TextInput
            label={t("nagpra.docs.field.note")}
            value={note}
            onChange={setNote}
            maxLength={4000}
          />
          <div className={styles.actions}>
            <Button isDisabled={busy || recordId.trim() === ""} onPress={() => void add()}>
              {t("nagpra.docs.entry_save")}
            </Button>
          </div>
          <Problem text={problem} />
        </>
      ) : null}
    </section>
  );
}

function Extensions(props: { readonly doc: DocumentView }) {
  const { doc } = props;
  const { save, problem, busy } = useSave(doc.id);
  const [requestedOn, setRequestedOn] = useState("");
  const [agreedBy, setAgreedBy] = useState("");
  const [plan, setPlan] = useState("");
  const [funding, setFunding] = useState("");
  const [decidedOn, setDecidedOn] = useState("");
  const [newDueOn, setNewDueOn] = useState("");
  const waiting = doc.extensions.find((e) => e.outcome === "requested");
  const decide = async (extensionId: string, outcome: "granted" | "denied") => {
    const ok = await save(`/extensions/${encodeURIComponent(extensionId)}/decide`, "POST", {
      outcome,
      decidedOn,
      ...(outcome === "granted" ? { newDueOn } : {}),
    });
    if (ok) {
      setDecidedOn("");
      setNewDueOn("");
    }
  };
  const ask = async () => {
    const ok = await save("/extensions", "POST", {
      extension: {
        requestedOn,
        agreedBy: agreedBy
          .split("\n")
          .map((p) => p.trim())
          .filter((p) => p !== ""),
        plan,
        funding,
      },
    });
    if (ok) {
      setRequestedOn("");
      setAgreedBy("");
      setPlan("");
      setFunding("");
    }
  };
  return (
    <section className={styles.panel} aria-labelledby="nagpra-doc-extensions">
      <h2 id="nagpra-doc-extensions" className={styles.sectionTitle}>
        {t("nagpra.docs.extensions")}
      </h2>
      {doc.extensions.length === 0 ? (
        <p className={styles.meta}>{t("nagpra.docs.no_extensions")}</p>
      ) : (
        <ul>
          {doc.extensions.map((e) => (
            <li key={e.id}>
              <p>
                {t("nagpra.docs.extension_asked", { day: e.requestedOn, before: e.dueBefore })}{" "}
                {e.outcome === "requested"
                  ? t("nagpra.docs.extension_waiting")
                  : e.outcome === "granted"
                    ? t("nagpra.docs.extension_granted", {
                        day: e.decidedOn ?? "",
                        due: e.newDueOn ?? "",
                      })
                    : t("nagpra.docs.extension_denied", { day: e.decidedOn ?? "" })}
              </p>
              <p className={styles.meta}>
                {t("nagpra.docs.extension_agreed", { parties: e.agreedBy.join("; ") })}
              </p>
              <p className={styles.meta}>{e.plan}</p>
              {e.funding === "" ? null : (
                <p className={styles.meta}>
                  {t("nagpra.docs.extension_funding", { text: e.funding })}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {!doc.canChange || doc.completedOn !== null ? null : waiting !== undefined ? (
        <>
          <h3 className={styles.legend}>{t("nagpra.docs.extension_decide")}</h3>
          <TextInput
            label={t("nagpra.docs.field.decided_on")}
            value={decidedOn}
            onChange={setDecidedOn}
            help={t("nagpra.docs.day_help")}
            maxLength={10}
          />
          <TextInput
            label={t("nagpra.docs.field.new_due_on")}
            value={newDueOn}
            onChange={setNewDueOn}
            help={t("nagpra.docs.day_help")}
            maxLength={10}
          />
          <div className={styles.actions}>
            <Button
              isDisabled={busy || decidedOn === "" || newDueOn === ""}
              onPress={() => void decide(waiting.id, "granted")}
            >
              {t("nagpra.docs.extension_grant")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy || decidedOn === ""}
              onPress={() => void decide(waiting.id, "denied")}
            >
              {t("nagpra.docs.extension_deny")}
            </Button>
          </div>
        </>
      ) : (
        <>
          <h3 className={styles.legend}>{t("nagpra.docs.extension_request")}</h3>
          <TextInput
            label={t("nagpra.docs.field.requested_on")}
            value={requestedOn}
            onChange={setRequestedOn}
            help={t("nagpra.docs.day_help")}
            maxLength={10}
          />
          <TextInput
            label={t("nagpra.docs.field.agreed_by")}
            value={agreedBy}
            onChange={setAgreedBy}
            multiline
            maxLength={10000}
          />
          <TextInput
            label={t("nagpra.docs.field.plan")}
            value={plan}
            onChange={setPlan}
            multiline
            maxLength={4000}
          />
          <TextInput
            label={t("nagpra.docs.field.funding")}
            value={funding}
            onChange={setFunding}
            multiline
            maxLength={4000}
          />
          <div className={styles.actions}>
            <Button
              isDisabled={busy || requestedOn === "" || plan.trim() === ""}
              onPress={() => void ask()}
            >
              {t("nagpra.docs.extension_record")}
            </Button>
          </div>
        </>
      )}
      <Problem text={problem} />
    </section>
  );
}

function Drafts(props: { readonly doc: DocumentView; readonly institution: string }) {
  const { doc } = props;
  const [institution, setInstitution] = useState(props.institution);
  const [contact, setContact] = useState("");
  const [which, setWhich] = useState(doc.kind === "inventory" ? "completion" : "repatriation");
  const source = { ...doc, institution, contact };
  const draft =
    which === "completion"
      ? draftNoticeOfInventoryCompletion(source)
      : draftNoticeOfIntendedRepatriation(source);
  // The very text copied: another draft, or one changed since, isn't.
  const [copied, setCopied] = useState<string | undefined>();
  return (
    <section className={styles.panel} aria-labelledby="nagpra-doc-drafts">
      <h2 id="nagpra-doc-drafts" className={styles.sectionTitle}>
        {t("nagpra.docs.drafts")}
      </h2>
      <p className={styles.meta}>{t("nagpra.docs.drafts_help")}</p>
      {doc.kind === "inventory" ? (
        <Choice
          label={t("nagpra.docs.draft_which")}
          value={which}
          onChange={setWhich}
          options={[
            { id: "completion", label: t("nagpra.docs.draft_completion") },
            { id: "repatriation", label: t("nagpra.docs.draft_repatriation") },
          ]}
        />
      ) : null}
      <TextInput
        label={t("nagpra.docs.field.institution")}
        value={institution}
        onChange={setInstitution}
        maxLength={300}
      />
      <TextInput
        label={t("nagpra.docs.field.contact")}
        value={contact}
        onChange={setContact}
        multiline
        maxLength={2000}
      />
      <TextInput
        key={draft}
        label={t("nagpra.docs.draft_text")}
        value={draft}
        onChange={() => undefined}
        multiline
        isReadOnly
      />
      <div className={styles.actions}>
        <Button
          variant="secondary"
          onPress={() => {
            // No clipboard outside a secure page: the draft can still be selected and copied.
            const board = (navigator as { clipboard?: Clipboard }).clipboard;
            if (board === undefined) return;
            void board.writeText(draft).then(
              () => {
                setCopied(draft);
              },
              () => {
                setCopied(undefined);
              },
            );
          }}
        >
          {t("nagpra.docs.draft_copy")}
        </Button>
      </div>
      <div aria-live="polite">
        {copied === draft ? <p className={styles.meta}>{t("nagpra.docs.draft_copied")}</p> : null}
      </div>
    </section>
  );
}

function History(props: { readonly id: string }) {
  const [open, setOpen] = useState(false);
  const history = useHistory(props.id, open);
  return (
    <section className={styles.panel} aria-labelledby="nagpra-doc-history">
      <h2 id="nagpra-doc-history" className={styles.sectionTitle}>
        {t("nagpra.docs.history")}
      </h2>
      {!open ? (
        <Button
          variant="secondary"
          onPress={() => {
            setOpen(true);
          }}
        >
          {t("nagpra.docs.history_show")}
        </Button>
      ) : history.data === undefined ? (
        history.isError ? (
          <Problem text={problemText(history.error)} />
        ) : (
          <p role="status">{t("common.loading")}</p>
        )
      ) : (
        <ul>
          {history.data.map((e) => (
            <li key={e.id}>
              {localDayOf(e.at)} · {e.actorName} · {t(`nagpra.docs.did.${e.action}`)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function NagpraDocument() {
  const { documentId = "" } = useParams();
  const read = useDocument(documentId);
  const me = useMe();
  const doc = read.data;
  if (doc === undefined) {
    return read.isError ? (
      <Note tone="amber" alert>
        {problemText(read.error)}
      </Note>
    ) : (
      <p role="status">{t("common.loading")}</p>
    );
  }
  const own = reminderText(doc.reminder, doc.dueOn);
  const notice = doc.noticeDue === null ? null : reminderText(doc.noticeReminder, doc.noticeDue);
  const institution = me.data?.sites.find((s) => s.siteId === doc.siteId)?.organizationName ?? "";
  return (
    <>
      <div className={styles.header}>
        <div>
          <p className={styles.meta}>
            <TextLink href="/nagpra/documents">{t("nagpra.docs.title")}</TextLink>
          </p>
          <h1 className={styles.pageTitle}>{doc.title}</h1>
          <p className={styles.lead}>
            {t(`nagpra.docs.kind.${doc.kind}`)} ·{" "}
            {doc.completedOn === null
              ? t("nagpra.docs.due", { day: doc.dueOn })
              : t("nagpra.docs.completed", { day: doc.completedOn })}{" "}
            · {t(`nagpra.docs.due_source.${doc.dueSource}`)}
          </p>
          {doc.noticeDue === null ? null : (
            <p className={styles.meta}>{t("nagpra.docs.notice_due", { day: doc.noticeDue })}</p>
          )}
        </div>
      </div>
      {own === null ? null : (
        <Note tone={doc.reminder === "overdue" ? "amber" : "blue"}>{own}</Note>
      )}
      {notice === null ? null : (
        <Note tone={doc.noticeReminder === "overdue" ? "amber" : "blue"}>
          {t("nagpra.docs.notice_reminder", { text: notice })}
        </Note>
      )}
      {doc.canChange ? <FieldsForm key={fieldsStored(doc)} doc={doc} /> : null}
      <Entries doc={doc} />
      <Extensions doc={doc} />
      <Consultation doc={doc} />
      <Requests doc={doc} institution={institution} />
      <Drafts doc={doc} institution={institution} />
      <History id={doc.id} />
    </>
  );
}
