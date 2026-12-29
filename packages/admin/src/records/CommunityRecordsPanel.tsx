/**
 * A record's "Community records" panel (T-174, D-661): other people's
 * descriptions of it, each with who it is credited to, its state and its own
 * cultural protocol. Whoever the server says may change them writes one
 * down, changes it, sends it for review and invites a community, family or
 * person to write theirs through a one-time link; whoever may publish the
 * record publishes, sends back and withdraws. Someone who may do neither
 * sees the panel only when the public can read one. Loaded when shown,
 * outside the admin's first load.
 */
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { useCulturalProtocols } from "../sitesettings/CulturalProtocolsSection";
import { Choice, ConfirmPanel, StatePill, TextInput } from "./controls";
import { issuesIn, whenText } from "./model";
import { RecordPanel } from "./RecordPanel";
import styles from "./Records.module.css";

type Voice = "community" | "family" | "person";
type State = "draft" | "review" | "published" | "withdrawn";

interface CommunityRecord {
  readonly id: string;
  readonly voice: Voice;
  readonly credit: string;
  readonly author: string;
  readonly title: string;
  readonly description: string;
  readonly dates: string;
  readonly names: readonly string[];
  readonly language: string | null;
  readonly contactEmail: string | null;
  readonly staffNote: string;
  readonly state: State;
  readonly version: number;
  readonly protocol: {
    readonly id: string;
    readonly name: string;
    readonly access: "open" | "group" | "strict";
  } | null;
  readonly invited: boolean;
  readonly shown: boolean;
  readonly changedAt: string;
}

interface Invitation {
  readonly id: string;
  readonly voice: Voice;
  readonly invited: string;
  readonly expiresAt: string;
  readonly expired: boolean;
}

export interface CommunityRecordsView {
  readonly recordId: string;
  readonly communityRecords: readonly CommunityRecord[];
  readonly invitations: readonly Invitation[];
  readonly canEdit: boolean;
  readonly canPublish: boolean;
}

export const communityRecordsKey = (recordId: string) =>
  ["record", recordId, "community-records"] as const;

const VOICES: readonly Voice[] = ["community", "family", "person"];
/** The record's own states' words (StatePill), as the review means them here. */
const PILL: Readonly<Record<State, string>> = {
  draft: "draft",
  review: "ready_for_review",
  published: "published",
  withdrawn: "withdrawn",
};

const voices = () => VOICES.map((v) => ({ id: v, label: t(`voices.voice.${v}`) }));

/** The refusals said in the panel's own words; the rest as `problemText` says them. */
function problemOf(error: unknown): string {
  if (error instanceof ApiError) {
    const code = issuesIn(error.body)[0]?.code ?? error.code;
    if (code === "version_conflict") return t("voices.problem.changed");
    if (code === "not_permitted") return t("voices.problem.publisher_only");
    if (code === "mail_not_set_up") return t("voices.problem.mail_not_set_up");
    if (code === "site_not_public") return t("voices.problem.site_not_public");
    if (code === "mail_failed") return t("voices.problem.mail_failed");
  }
  return problemText(error);
}

/** The server's problems with one field, in its words. */
const errorsOn = (error: unknown, field: string): string[] =>
  error instanceof ApiError
    ? issuesIn(error.body)
        .filter((i) => i.path[0] === field)
        .map((i) => i.message)
    : [];

interface Draft {
  readonly voice: Voice;
  readonly credit: string;
  readonly author: string;
  readonly title: string;
  readonly description: string;
  readonly dates: string;
  readonly names: string;
  readonly language: string;
  readonly contactEmail: string;
  readonly staffNote: string;
}

/** The word before each field. */
const FIELD_WORDS: Readonly<Record<Exclude<keyof Draft, "voice">, string>> = {
  credit: "voices.field.credit",
  author: "voices.field.author",
  title: "voices.field.title",
  description: "voices.field.description",
  dates: "voices.field.dates",
  names: "voices.field.names",
  language: "voices.field.language",
  contactEmail: "voices.field.contact_email",
  staffNote: "voices.field.staff_note",
};

const draftOf = (c?: CommunityRecord): Draft => ({
  voice: c?.voice ?? "community",
  credit: c?.credit ?? "",
  author: c?.author ?? "",
  title: c?.title ?? "",
  description: c?.description ?? "",
  dates: c?.dates ?? "",
  names: (c?.names ?? []).join("\n"),
  language: c?.language ?? "",
  contactEmail: c?.contactEmail ?? "",
  staffNote: c?.staffNote ?? "",
});

const bodyOf = (d: Draft) => ({
  ...d,
  names: d.names.split("\n").filter((n) => n.trim() !== ""),
  language: d.language.trim() === "" ? null : d.language.trim(),
  contactEmail: d.contactEmail.trim() === "" ? null : d.contactEmail.trim(),
});

function WordsForm(props: {
  readonly from?: CommunityRecord;
  readonly busy: boolean;
  readonly error: unknown;
  /** With the version the words were read at: never a later one (S-1689). */
  readonly onSave: (body: Record<string, unknown>, version: number | undefined) => void;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(props.from));
  const [readAt] = useState(props.from?.version);
  const set = (key: keyof Draft) => (value: string) => {
    setDraft((d) => ({ ...d, [key]: value }));
  };
  const field = (
    key: Exclude<keyof Draft, "voice">,
    max: number,
    more: { multiline?: boolean; isRequired?: boolean; help?: string; autoFocus?: boolean } = {},
  ) => (
    <TextInput
      key={key}
      name={`voice-${key}`}
      label={t(FIELD_WORDS[key])}
      value={draft[key]}
      onChange={set(key)}
      maxLength={max}
      errors={errorsOn(props.error, key)}
      {...more}
    />
  );
  return (
    <form
      className={styles.panel}
      aria-label={t(props.from === undefined ? "voices.form.new" : "voices.form.change")}
      onSubmit={(event) => {
        event.preventDefault();
        if (!props.busy) props.onSave(bodyOf(draft), readAt);
      }}
    >
      {props.from?.state === "published" ? (
        <Note tone="blue">{t("voices.form.published")}</Note>
      ) : null}
      <Choice
        label={t("voices.field.voice")}
        value={draft.voice}
        options={voices()}
        onChange={(v) => {
          setDraft((d) => ({ ...d, voice: VOICES.find((x) => x === v) ?? d.voice }));
        }}
      />
      {field("credit", 200, {
        isRequired: true,
        help: t("voices.field.credit.help"),
        autoFocus: true,
      })}
      {field("title", 300, { isRequired: true })}
      {field("description", 20_000, { isRequired: true, multiline: true })}
      {field("author", 200)}
      {field("dates", 200, { help: t("voices.field.dates.help") })}
      {field("names", 11_000, { multiline: true, help: t("voices.field.names.help") })}
      {field("language", 35, { help: t("voices.field.language.help") })}
      {field("staffNote", 2_000, { multiline: true, help: t("voices.field.staff_note.help") })}
      {field("contactEmail", 254, { help: t("voices.field.contact_email.help") })}
      <div className={styles.actions}>
        <Button variant="primary" type="submit" isDisabled={props.busy}>
          {t("common.save")}
        </Button>
        <Button variant="secondary" onPress={props.onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

function InviteForm(props: {
  readonly busy: boolean;
  readonly error: unknown;
  readonly onInvite: (body: Record<string, unknown>) => void;
  readonly onCancel: () => void;
}) {
  const [voice, setVoice] = useState<Voice>("community");
  const [invited, setInvited] = useState("");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  return (
    <form
      className={styles.panel}
      aria-label={t("voices.invite.title")}
      onSubmit={(event) => {
        event.preventDefault();
        if (props.busy) return;
        props.onInvite({
          voice,
          invited,
          message,
          ...(email.trim() === "" ? {} : { emailTo: email.trim() }),
        });
      }}
    >
      <p className={styles.meta}>{t("voices.invite.help")}</p>
      <Choice
        label={t("voices.field.voice")}
        value={voice}
        options={voices()}
        onChange={(v) => {
          setVoice(VOICES.find((x) => x === v) ?? voice);
        }}
      />
      <TextInput
        name="invite-invited"
        label={t("voices.invite.invited")}
        value={invited}
        onChange={setInvited}
        maxLength={200}
        isRequired
        autoFocus
        errors={errorsOn(props.error, "invited")}
      />
      <TextInput
        name="invite-message"
        label={t("voices.invite.message")}
        value={message}
        onChange={setMessage}
        maxLength={2000}
        multiline
        errors={errorsOn(props.error, "message")}
      />
      <TextInput
        name="invite-email"
        label={t("voices.invite.email")}
        help={t("voices.invite.email.help")}
        value={email}
        onChange={setEmail}
        maxLength={254}
        errors={errorsOn(props.error, "emailTo")}
      />
      <div className={styles.actions}>
        <Button variant="primary" type="submit" isDisabled={props.busy || invited.trim() === ""}>
          {t("voices.invite.make")}
        </Button>
        <Button variant="secondary" onPress={props.onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

interface Change {
  readonly path: string;
  readonly method: "POST" | "PUT" | "DELETE";
  readonly body?: Record<string, unknown>;
  readonly done: string;
}

function Card(props: {
  readonly siteId: string;
  readonly one: CommunityRecord;
  readonly view: CommunityRecordsView;
  readonly busy: boolean;
  readonly onChange: (change: Change) => void;
  readonly onEdit: () => void;
}) {
  const { one, view, busy } = props;
  const protocols = useCulturalProtocols(view.canEdit ? props.siteId : "");
  const [removing, setRemoving] = useState(false);
  const [note, setNote] = useState("");
  const at = `/${one.id}`;
  const move = (action: string, done: string) => () => {
    props.onChange({
      path: `${at}/move`,
      method: "POST",
      body: { action, version: one.version, ...(note.trim() === "" ? {} : { note }) },
      done: t(done, { title: one.title }),
    });
  };
  const titleId = `voice-${one.id}`;
  const mayChange = view.canPublish || (view.canEdit && one.state !== "published");
  return (
    <li aria-labelledby={titleId}>
      <h3 id={titleId} lang={one.language ?? undefined}>
        {one.title}
      </h3>
      <p className={styles.meta}>
        <StatePill state={PILL[one.state]} /> {t(`voices.by.${one.voice}`, { who: one.credit })}
        {one.author === "" ? "" : ` · ${t("voices.author", { who: one.author })}`}
        {one.invited ? ` · ${t("voices.sent")}` : ""} · {whenText(one.changedAt)}
      </p>
      {one.description.split(/\n{2,}/).map((p, i) => (
        <p key={String(i)} lang={one.language ?? undefined}>
          {p}
        </p>
      ))}
      {one.dates === "" ? null : (
        <p className={styles.meta}>{t("voices.dates", { dates: one.dates })}</p>
      )}
      {one.names.length === 0 ? null : (
        <p className={styles.meta}>{t("voices.names", { names: one.names.join("; ") })}</p>
      )}
      {one.staffNote === "" ? null : (
        <Note tone="amber">{t("voices.staff_note", { note: one.staffNote })}</Note>
      )}
      {one.contactEmail === null ? null : (
        <p className={styles.meta}>{t("voices.contact", { email: one.contactEmail })}</p>
      )}
      {one.protocol === null ? null : (
        <p>
          {t("voices.under", {
            name: one.protocol.name,
            access: t(`protocols.access.${one.protocol.access}`),
          })}
        </p>
      )}
      {one.state === "published" && !one.shown ? (
        <Note tone="blue">{t("voices.not_shown")}</Note>
      ) : null}
      {view.canEdit && (one.protocol === null || view.canPublish) ? (
        <Choice
          label={t("voices.protocol", { title: one.title })}
          value={one.protocol?.id ?? ""}
          options={[
            { id: "", label: t("voices.protocol.none") },
            ...(protocols.data ?? []).map((p) => ({ id: p.id, label: p.name })),
          ]}
          isDisabled={busy}
          onChange={(id) => {
            if (id === (one.protocol?.id ?? "")) return;
            props.onChange({
              path: `${at}/protocol`,
              method: "PUT",
              body: { protocolId: id === "" ? null : id },
              done: t("voices.done.protocol", { title: one.title }),
            });
          }}
        />
      ) : null}
      {view.canPublish && one.state === "review" ? (
        <TextInput
          name="voice-return-note"
          label={t("voices.return.note")}
          value={note}
          onChange={setNote}
          maxLength={2000}
        />
      ) : null}
      <div className={styles.actions}>
        {view.canEdit && (one.state === "draft" || one.state === "withdrawn") ? (
          <Button
            variant="primary"
            isDisabled={busy}
            aria-label={t("voices.submit.of", { title: one.title })}
            onPress={move("submit", "voices.done.submit")}
          >
            {t("voices.submit")}
          </Button>
        ) : null}
        {view.canPublish && one.state === "review" ? (
          <>
            <Button
              variant="primary"
              isDisabled={busy}
              aria-label={t("voices.publish.of", { title: one.title })}
              onPress={move("publish", "voices.done.publish")}
            >
              {t("voices.publish")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy}
              aria-label={t("voices.return.of", { title: one.title })}
              onPress={move("return", "voices.done.return")}
            >
              {t("voices.return")}
            </Button>
          </>
        ) : null}
        {view.canPublish && one.state === "published" ? (
          <Button
            variant="secondary"
            isDisabled={busy}
            aria-label={t("voices.withdraw.of", { title: one.title })}
            onPress={move("withdraw", "voices.done.withdraw")}
          >
            {t("voices.withdraw")}
          </Button>
        ) : null}
        {mayChange ? (
          <Button
            variant="secondary"
            isDisabled={busy}
            aria-label={t("voices.change.of", { title: one.title })}
            onPress={props.onEdit}
          >
            {t("voices.change")}
          </Button>
        ) : null}
        {view.canEdit && one.state !== "published" ? (
          <Button
            variant="secondary"
            isDisabled={busy}
            aria-label={t("voices.remove.of", { title: one.title })}
            onPress={() => {
              setRemoving(true);
            }}
          >
            {t("voices.remove")}
          </Button>
        ) : null}
      </div>
      <ConfirmPanel
        isOpen={removing}
        title={t("voices.remove.ask", { title: one.title })}
        confirmLabel={t("voices.remove")}
        danger
        busy={busy}
        onCancel={() => {
          setRemoving(false);
        }}
        onConfirm={() => {
          props.onChange({
            path: at,
            method: "DELETE",
            done: t("voices.done.remove", { title: one.title }),
          });
        }}
      >
        <p>{t("voices.remove.help")}</p>
      </ConfirmPanel>
    </li>
  );
}

export function CommunityRecordsPanel(props: {
  readonly siteId: string;
  readonly recordId: string;
}) {
  const queries = useQueryClient();
  const base = `/api/records/${encodeURIComponent(props.recordId)}`;
  const address = `${base}/community-records`;
  const read = useQuery({
    queryKey: communityRecordsKey(props.recordId),
    queryFn: () => api<CommunityRecordsView>(address, { site: props.siteId }),
    retry: false,
  });
  /** What is open: a new one, one being changed, or an invitation. */
  const [open, setOpen] = useState<"new" | "invite" | { readonly id: string }>();
  const [done, setDone] = useState<string>();
  const [link, setLink] = useState<{ invited: string; address: string; emailed: boolean }>();
  const status = useRef<HTMLDivElement>(null);

  const change = useMutation({
    mutationFn: (c: Change) =>
      api<CommunityRecordsView>(`${address}${c.path}`, {
        method: c.method,
        site: props.siteId,
        ...(c.body === undefined ? {} : { body: c.body }),
      }),
    onSuccess: async (reply, c) => {
      queries.setQueryData(communityRecordsKey(props.recordId), reply);
      setOpen(undefined);
      setDone(c.done);
      await queries.invalidateQueries({ queryKey: ["site", props.siteId, "community-waiting"] });
    },
  });
  const invite = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{ invitation: Invitation; path: string; url?: string; emailed: boolean }>(
        `${base}/community-invitations`,
        { method: "POST", body, site: props.siteId },
      ),
    onSuccess: async (reply) => {
      setOpen(undefined);
      setDone(undefined);
      setLink({
        invited: reply.invitation.invited,
        address: reply.url ?? reply.path,
        emailed: reply.emailed,
      });
      await read.refetch();
    },
  });
  const uninvite = useMutation({
    mutationFn: (i: Invitation) =>
      api<CommunityRecordsView>(`${base}/community-invitations/${i.id}`, {
        method: "DELETE",
        site: props.siteId,
      }),
    onSuccess: (reply, i) => {
      queries.setQueryData(communityRecordsKey(props.recordId), reply);
      setLink(undefined);
      setDone(t("voices.invite.withdrawn", { who: i.invited }));
    },
  });
  const busy = change.isPending || invite.isPending || uninvite.isPending;
  // The form or button just used may be gone: focus goes to what was said.
  useEffect(() => {
    if (done !== undefined || link !== undefined) status.current?.focus();
  }, [done, link]);

  if (read.isError && read.error instanceof ApiError && [403, 404].includes(read.error.status)) {
    return null;
  }
  const view = read.data;
  if (view !== undefined && !view.canEdit && view.communityRecords.length === 0) return null;
  const send = (c: Change) => {
    if (busy) return;
    setDone(undefined);
    setLink(undefined);
    // What failed before is over: only this one's answer is said (S-1689).
    invite.reset();
    uninvite.reset();
    change.mutate(c);
  };
  const show = (what: typeof open) => () => {
    change.reset();
    invite.reset();
    uninvite.reset();
    setDone(undefined);
    setLink(undefined);
    setOpen(what);
  };
  const failed = change.error ?? invite.error ?? uninvite.error;
  const close = show(undefined);

  return (
    <RecordPanel
      titleId="community-records-title"
      title={t("voices.title")}
      status={
        view === undefined
          ? undefined
          : t("records.panel.count", { count: view.communityRecords.length })
      }
    >
      <p className={styles.meta}>{t("voices.help")}</p>
      <div ref={status} tabIndex={-1} aria-live="polite">
        {done === undefined ? null : <Note tone="green">{done}</Note>}
        {link === undefined ? null : (
          <>
            <Note tone="green">
              {t(link.emailed ? "voices.invite.emailed" : "voices.invite.made", {
                who: link.invited,
              })}
            </Note>
            <p>
              <code>{link.address}</code>
            </p>
          </>
        )}
        {failed === null ? null : <Note tone="amber">{problemOf(failed)}</Note>}
      </div>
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
          {view.communityRecords.length === 0 ? (
            <p>{t("voices.none")}</p>
          ) : (
            <ul className={styles.panel}>
              {view.communityRecords.map((one) =>
                typeof open === "object" && open.id === one.id ? (
                  <li key={one.id}>
                    <WordsForm
                      from={one}
                      busy={busy}
                      error={change.error}
                      onCancel={close}
                      onSave={(body, version) => {
                        send({
                          path: `/${one.id}`,
                          method: "PUT",
                          body: { ...body, version },
                          done: t("voices.done.save", { title: String(body.title) }),
                        });
                      }}
                    />
                  </li>
                ) : (
                  <Card
                    key={`${one.id}-${String(one.version)}`}
                    siteId={props.siteId}
                    one={one}
                    view={view}
                    busy={busy}
                    onChange={send}
                    onEdit={show({ id: one.id })}
                  />
                ),
              )}
            </ul>
          )}
          {view.invitations.length === 0 ? null : (
            <>
              <h3>{t("voices.invite.open")}</h3>
              <ul>
                {view.invitations.map((i) => (
                  <li key={i.id}>
                    {t(i.expired ? "voices.invite.ran_out" : "voices.invite.until", {
                      who: i.invited,
                      when: whenText(i.expiresAt),
                    })}{" "}
                    <Button
                      variant="link"
                      isDisabled={busy}
                      aria-label={t("voices.invite.withdraw.of", { who: i.invited })}
                      onPress={() => {
                        change.reset();
                        invite.reset();
                        uninvite.mutate(i);
                      }}
                    >
                      {t("voices.invite.withdraw")}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {open === "new" ? (
            <WordsForm
              busy={busy}
              error={change.error}
              onCancel={close}
              onSave={(body) => {
                send({
                  path: "",
                  method: "POST",
                  body,
                  done: t("voices.done.save", { title: String(body.title) }),
                });
              }}
            />
          ) : open === "invite" ? (
            <InviteForm
              busy={busy}
              error={invite.error}
              onCancel={close}
              onInvite={(body) => {
                setDone(undefined);
                invite.mutate(body);
              }}
            />
          ) : view.canEdit ? (
            <div className={styles.actions}>
              <Button variant="secondary" isDisabled={busy} onPress={show("new")}>
                {t("voices.form.new")}
              </Button>
              <Button variant="secondary" isDisabled={busy} onPress={show("invite")}>
                {t("voices.invite.title")}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </RecordPanel>
  );
}
