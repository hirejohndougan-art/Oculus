/**
 * `/sites/:siteId/item-messages` (T-196b; D-474's T-196 bullets): what
 * visitors sent from "Do you know more about this item? · Report a
 * problem" on the site's public pages, for the site's managers and system
 * managers and the people they choose (T-196c5; the server decides: anyone
 * else's list is 404, and the screen says so). Managers alone see "Who else
 * reads these" (`Readers.tsx`) and Delete. Urgent messages (harmful content, privacy or takedown) first,
 * then newest; by state (New, Read, Answered, Closed, or all) and, from a
 * record's page, by item (`?record=`). Each card: the kind, the item linked
 * to its record here and on the public site, the sender's details (shown
 * here and nowhere else), the message, "how do you know this?", the state
 * buttons, staff's note and delete (asked first). Loaded on first use
 * (`lazy.tsx`), so the admin's first download stays within its budget.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useOutletContext, useParams, useSearchParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { t } from "../i18n";
import { EmptyPicture } from "../icons/EmptyPicture";
import { Choice, TextInput } from "../records/controls";
import { isRecordId, recordPath } from "../records/model";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import { useMorePages } from "../shares/paging";
import { AlertSetting, Readers } from "./Readers";
import { ShowMore } from "../shares/ShowMore";
import styles from "../submissions/Submissions.module.css";

export type ItemMessageState = "new" | "read" | "answered" | "closed";
export type ItemMessageKind = "know_more" | "wrong" | "broken" | "harmful" | "privacy";

export interface ItemMessage {
  readonly id: string;
  readonly siteId: string;
  readonly recordId: string;
  readonly recordTitle: string;
  readonly kind: ItemMessageKind;
  readonly urgent: boolean;
  readonly senderName: string;
  readonly senderEmail: string;
  readonly senderPhone: string | null;
  readonly message: string;
  readonly howKnown: string | null;
  readonly receivedAt: string;
  readonly state: ItemMessageState;
  readonly stateChangedAt: string | null;
  readonly note: string | null;
  readonly noteAt: string | null;
  /** A photo or document the visitor sent with it (T-196c2), staff only. */
  readonly file?: ItemMessageFile | null;
}

export interface ItemMessageFile {
  readonly name: string;
  readonly size: number;
  readonly mediaType: string;
  readonly scan: string;
}

/** A file's size in words: KB under a megabyte, else MB with one decimal. */
function fileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? t("itemmessages.file_size_kb", { n: Math.max(1, Math.round(bytes / 1024)) })
    : t("itemmessages.file_size_mb", { n: (bytes / (1024 * 1024)).toFixed(1) });
}

/** The visitor's file: a download, or why it can't be downloaded yet (its virus scan). */
function FileLine({ siteId, message }: { siteId: string; message: ItemMessage }) {
  const file = message.file;
  if (file === undefined || file === null) return null;
  const words =
    file.scan === "pending"
      ? "itemmessages.file_scan_pending"
      : file.scan === "infected"
        ? "itemmessages.file_quarantined"
        : file.scan === "failed"
          ? "itemmessages.file_scan_failed"
          : undefined;
  return (
    <div className={styles.answer}>
      <dt>{t("itemmessages.file")}</dt>
      <dd>
        {words === undefined ? (
          <a
            href={`/api/sites/${encodeURIComponent(siteId)}/item-messages/${encodeURIComponent(message.id)}/file`}
            download
          >
            {t("itemmessages.file_download", { name: file.name, size: fileSize(file.size) })}
          </a>
        ) : (
          t(words, { name: file.name })
        )}
      </dd>
    </div>
  );
}

interface ItemMessagePage {
  readonly messages: readonly ItemMessage[];
  readonly next: {
    readonly urgent: boolean;
    readonly receivedAt: string;
    readonly id: string;
  } | null;
}

const STATES: readonly ItemMessageState[] = ["new", "read", "answered", "closed"];
const LIMIT = 25;

const KINDS: readonly ItemMessageKind[] = ["know_more", "wrong", "broken", "harmful", "privacy"];

function messagesPath(
  siteId: string,
  state: ItemMessageState | "all",
  kind: ItemMessageKind | "",
  record: string | undefined,
  before?: string,
) {
  const query = new URLSearchParams({ limit: String(LIMIT) });
  if (state !== "all") query.set("state", state);
  if (kind !== "") query.set("kind", kind);
  if (record !== undefined) query.set("record", record);
  if (before !== undefined) query.set("before", before);
  return `/api/sites/${encodeURIComponent(siteId)}/item-messages?${query.toString()}`;
}

/** "30 Nov 2026, 10:05": in the browser's own time. */
function whenText(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Sites › Item messages. */
export function ItemMessages() {
  const { me } = useOutletContext<FrameContext>();
  const { siteId = "" } = useParams();
  const [search] = useSearchParams();
  const raw = search.get("record") ?? undefined;
  const record = raw !== undefined && isRecordId(raw) ? raw : undefined;
  const site = me.sites.find((s) => s.siteId === siteId);
  const [state, setState] = useState<ItemMessageState | "all">(
    record === undefined ? "new" : "all",
  );
  const [kind, setKind] = useState<ItemMessageKind | "">("");
  const [announced, setAnnounced] = useState<string>();
  const access = useQuery({
    queryKey: ["site", siteId, "item-message-access"],
    queryFn: () =>
      api<{ read: boolean; manage: boolean }>(
        `/api/sites/${encodeURIComponent(siteId)}/item-message-access`,
      ),
  });
  const manage = access.data?.manage === true;
  const list = useQuery({
    queryKey: ["site", siteId, "item-messages", state, kind, record ?? ""],
    queryFn: () => api<ItemMessagePage>(messagesPath(siteId, state, kind, record)),
  });
  const page = (reply: ItemMessagePage) => ({
    shares: reply.messages,
    next: reply.next === null ? null : JSON.stringify(reply.next),
  });
  const first = list.data === undefined ? undefined : page(list.data);
  const pages = useMorePages(first, list.dataUpdatedAt, async (before) =>
    page(await api<ItemMessagePage>(messagesPath(siteId, state, kind, record, before))),
  );
  const heading = (
    <div>
      <h1 className={records.pageTitle}>
        {site === undefined
          ? t("itemmessages.title")
          : t("itemmessages.title_site", { site: site.siteName })}
      </h1>
      <p className={records.lead}>{t("itemmessages.lead")}</p>
      {record === undefined ? null : (
        <p className={records.meta}>
          {t("itemmessages.one_item")}{" "}
          <TextLink href={`/sites/${siteId}/item-messages`}>
            {t("itemmessages.every_item")}
          </TextLink>
        </p>
      )}
    </div>
  );
  if (list.error instanceof ApiError && list.error.status === 404) {
    return (
      <>
        {heading}
        <Note tone="blue">{t("itemmessages.managers_only")}</Note>
      </>
    );
  }
  return (
    <>
      {heading}
      <div role="group" aria-label={t("itemmessages.which")}>
        <ul className={styles.filters}>
          {[...STATES, "all" as const].map((s) => (
            <li key={s}>
              <button
                type="button"
                className={styles.filter}
                aria-pressed={state === s}
                onClick={() => {
                  setState(s);
                  setAnnounced(undefined);
                }}
              >
                {t(`itemmessages.state.${s}`)}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <Choice
        label={t("itemmessages.kind_filter")}
        value={kind}
        options={[
          { id: "", label: t("itemmessages.every_kind") },
          ...KINDS.map((k) => ({ id: k, label: t(`itemmessages.kind.${k}`) })),
        ]}
        onChange={(value) => {
          setKind(KINDS.find((k) => k === value) ?? "");
          setAnnounced(undefined);
        }}
      />
      <div aria-live="polite">
        {announced === undefined ? null : <Note tone="green">{announced}</Note>}
      </div>
      {list.data === undefined ? (
        list.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(list.error)}
          </Note>
        )
      ) : pages.rows.length === 0 ? (
        <>
          <EmptyPicture icons={["mailbox", "envelope", "postcard"]} />
          <p className={records.meta}>
            {state === "new" ? t("itemmessages.none_new") : t("itemmessages.none")}
          </p>
        </>
      ) : (
        <>
          <ul className={styles.list}>
            {pages.rows.map((m) => (
              <MessageCard
                key={m.id}
                siteId={siteId}
                publicOrigin={site?.publicOrigin ?? null}
                message={m}
                manage={manage}
                onDone={setAnnounced}
              />
            ))}
          </ul>
          <ShowMore pages={pages} what={t("itemmessages.what")} />
        </>
      )}
      {manage ? (
        <>
          <AlertSetting siteId={siteId} />
          <Readers siteId={siteId} />
        </>
      ) : null}
    </>
  );
}

function MessageCard(props: {
  readonly siteId: string;
  readonly publicOrigin: string | null;
  readonly message: ItemMessage;
  /** The site's managers delete; the readers they chose don't. */
  readonly manage: boolean;
  readonly onDone: (text: string | undefined) => void;
}) {
  const { siteId, message } = props;
  const queries = useQueryClient();
  const navigate = useNavigate();
  const setDone = props.onDone;
  const [note, setNote] = useState(message.note ?? "");
  const [asking, setAsking] = useState(false);
  const [hiding, setHiding] = useState(false);
  const path = `/api/sites/${encodeURIComponent(siteId)}/item-messages/${encodeURIComponent(message.id)}`;
  const refresh = () => queries.invalidateQueries({ queryKey: ["site", siteId, "item-messages"] });
  const change = useMutation({
    mutationFn: (body: { state?: ItemMessageState; note?: string }) =>
      api<{ message: ItemMessage }>(path, { method: "PUT", body }),
    onSuccess: async (reply, body) => {
      setDone(
        body.state === undefined
          ? t("itemmessages.note_saved", { name: message.senderName })
          : t("itemmessages.marked", {
              name: message.senderName,
              state: t(`itemmessages.state.${reply.message.state}`),
            }),
      );
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => api<null>(path, { method: "DELETE" }),
    onSuccess: async () => {
      setDone(t("itemmessages.deleted", { name: message.senderName }));
      await refresh();
    },
  });
  // A report about privacy, a takedown or harmful content: the item off the
  // public sites in one step while staff look into it (Unpublish, in the
  // record's change log with the reason).
  const hide = useMutation({
    mutationFn: async () => {
      const record = `/api/records/${encodeURIComponent(message.recordId)}`;
      const now = await api<{ version: number; state: string }>(record);
      if (now.state !== "published") return false;
      await api(`${record}/withdraw`, {
        method: "POST",
        ifMatch: now.version,
        body: {
          reason: t("itemmessages.hide_reason", { kind: t(`itemmessages.kind.${message.kind}`) }),
        },
        site: siteId,
      });
      return true;
    },
    onSuccess: (hidden) => {
      setHiding(false);
      setDone(hidden ? t("itemmessages.hidden") : t("itemmessages.not_published"));
    },
  });
  // What they know, as a draft community record in their own words (T-174):
  // staff read it, ask them, and send it for its review from the record.
  const keep = useMutation({
    mutationFn: () =>
      api(`/api/records/${encodeURIComponent(message.recordId)}/community-records`, {
        method: "POST",
        body: {
          voice: "person",
          credit: message.senderName,
          title: message.recordTitle,
          description: message.message,
          contactEmail: message.senderEmail,
          staffNote: [
            t("voices.from_message.note", { when: whenText(message.receivedAt) }),
            message.howKnown ?? "",
          ]
            .join("\n")
            .trim()
            .slice(0, 2000),
        },
        site: siteId,
      }),
    onSuccess: () => {
      setDone(
        t("voices.from_message.done", { record: message.recordTitle, name: message.senderName }),
      );
    },
  });
  const titleId = `item-message-${message.id}`;
  const adminHref = recordPath(siteId, message.recordId);
  const publicHref =
    props.publicOrigin === null ? undefined : `${props.publicOrigin}/records/${message.recordId}`;
  const busy = change.isPending || remove.isPending || hide.isPending;
  const item = message.recordTitle === "" ? t("itemmessages.untitled") : message.recordTitle;
  return (
    <li className={records.panel} aria-labelledby={titleId}>
      <h2 id={titleId} className={records.sectionTitle}>
        {t(`itemmessages.kind.${message.kind}`)}
        {message.urgent ? (
          <span className={styles.newMark}> {t("itemmessages.urgent")}</span>
        ) : null}
        {message.state === "new" ? (
          <span className={styles.newMark}> {t("itemmessages.state.new")}</span>
        ) : null}
      </h2>
      <p className={records.meta}>
        {t("itemmessages.about")}{" "}
        {adminHref === undefined ? item : <TextLink href={adminHref}>{item}</TextLink>}
        {publicHref === undefined ? null : (
          <>
            {" · "}
            <TextLink href={publicHref}>{t("itemmessages.on_public_site")}</TextLink>
          </>
        )}
        {" · "}
        {t("itemmessages.received", { when: whenText(message.receivedAt) })}
        {" · "}
        {t(`itemmessages.state.${message.state}`)}
      </p>
      <dl className={styles.answers}>
        <div className={styles.answer}>
          <dt>{t("itemmessages.sender")}</dt>
          <dd>{message.senderName}</dd>
        </div>
        <div className={styles.answer}>
          <dt>{t("itemmessages.email")}</dt>
          <dd>{message.senderEmail}</dd>
        </div>
        {message.senderPhone === null ? null : (
          <div className={styles.answer}>
            <dt>{t("itemmessages.phone")}</dt>
            <dd>{message.senderPhone}</dd>
          </div>
        )}
        <div className={styles.answer}>
          <dt>{t("itemmessages.message")}</dt>
          <dd className={styles.text}>{message.message}</dd>
        </div>
        {message.howKnown === null ? null : (
          <div className={styles.answer}>
            <dt>{t("itemmessages.how_known")}</dt>
            <dd className={styles.text}>{message.howKnown}</dd>
          </div>
        )}
        <FileLine siteId={message.siteId} message={message} />
      </dl>
      <div className={settings.row}>
        {adminHref === undefined ? null : (
          // The record's page with the photo tagger and this message beside it (T-196c4).
          <TextLink href={`${adminHref}?itemMessage=${encodeURIComponent(message.id)}`}>
            {t("itemmessages.tag_photos")}
          </TextLink>
        )}
        <Button
          variant="secondary"
          onPress={() => {
            // A person record through the normal steps, the sender's name filled in (T-196c4);
            // their email and phone stay on this card for staff to copy into its contact details.
            void navigate(`/sites/${siteId}/records/new?kind=agent`, {
              state: { fromItemMessage: { name: message.senderName } },
            });
          }}
        >
          {t("itemmessages.contact.make")}
        </Button>
        {message.kind === "know_more" ? (
          <Button
            variant="secondary"
            isDisabled={keep.isPending || keep.isSuccess}
            onPress={() => {
              setDone(undefined);
              keep.mutate();
            }}
          >
            {t("voices.from_message")}
          </Button>
        ) : null}
      </div>
      <div className={settings.row}>
        {STATES.filter((s) => s !== message.state).map((s) => (
          <Button
            key={s}
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              setDone(undefined);
              // A note typed and not saved goes with it: the card may leave the list (S-1758).
              change.mutate(note === (message.note ?? "") ? { state: s } : { state: s, note });
            }}
          >
            {t(`itemmessages.mark.${s}`)}
          </Button>
        ))}
      </div>
      {message.urgent ? (
        <div className={settings.row}>
          {hiding ? (
            <>
              <span role="alert">{t("itemmessages.hide_ask")}</span>
              <Button
                variant="primary"
                isDisabled={busy}
                onPress={() => {
                  setDone(undefined);
                  hide.mutate();
                }}
              >
                {t("itemmessages.hide_yes")}
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setHiding(false);
                }}
              >
                {t("common.cancel")}
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                setHiding(true);
              }}
            >
              {t("itemmessages.hide")}
            </Button>
          )}
        </div>
      ) : null}
      <TextInput
        label={t("itemmessages.note")}
        value={note}
        onChange={setNote}
        multiline
        maxLength={2000}
      />
      <div className={settings.row}>
        <Button
          variant="secondary"
          isDisabled={busy || note === (message.note ?? "")}
          onPress={() => {
            setDone(undefined);
            change.mutate({ note });
          }}
        >
          {t("itemmessages.save_note")}
        </Button>
        {!props.manage ? null : asking ? (
          <>
            <span role="alert">{t("itemmessages.delete_ask")}</span>
            <Button
              variant="primary"
              isDisabled={busy}
              onPress={() => {
                setDone(undefined);
                remove.mutate();
              }}
            >
              {t("itemmessages.delete_yes")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setAsking(false);
              }}
            >
              {t("common.cancel")}
            </Button>
          </>
        ) : (
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              setAsking(true);
            }}
          >
            {t("itemmessages.delete")}
          </Button>
        )}
      </div>
      <Problems error={change.error ?? remove.error ?? hide.error ?? keep.error} />
    </li>
  );
}
