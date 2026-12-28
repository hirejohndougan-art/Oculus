/**
 * The Claude panel (T-107c; T-107b, D-211): beside every screen, for people
 * whose organization has Claude on and who have a level. A conversation at
 * a time; files added here stay in this browser until the person confirms
 * an upload, which this page then sends itself, marked as Claude's
 * (`X-Oculus-Assistant: 1`), so the server holds it to the person's level.
 *
 * Changes Claude proposes wait in a card with Confirm and Cancel; nothing
 * Claude says can press either. What Claude did is in System settings ›
 * Claude and in each record's history.
 */
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText, uploadFile } from "../api";
import { Button, Note } from "../components/ui";
import { Choice } from "../records/controls";
import { t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import { ProposedAbout } from "./ProposedCall";
import styles from "./ClaudePanel.module.css";

type Block =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "tool_use";
      readonly id: string;
      readonly name: string;
      readonly input: Record<string, unknown>;
    }
  | {
      readonly type: "tool_result";
      readonly tool_use_id: string;
      readonly content: string;
      readonly is_error?: boolean;
    };
interface Turn {
  readonly role: "user" | "assistant";
  readonly content: readonly Block[];
}
interface Call {
  readonly toolUseId: string;
  readonly tool: string;
  readonly kind: string;
  readonly input: Record<string, unknown>;
}
interface Pending {
  readonly id: string;
  readonly calls: readonly Call[];
}
interface Conversation {
  readonly conversationId: string;
  readonly version: number;
  readonly messages: readonly Turn[];
  readonly pending: Pending | null;
  readonly stopped?: string;
}
interface MyClaude {
  readonly enabled: boolean;
  readonly level: { readonly reach: string };
}

export const CLAUDE_ME_KEY = ["claude-me"] as const;
const OPEN_EVENT = "oculus:open-claude";

/** Opens the panel, at a conversation when given (Problems › Ask Claude). */
export function openClaude(conversationId?: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: conversationId ?? null }));
}

/** What a proposed change says, in plain words. */
export function describeCall(call: Call): string {
  const verb = call.tool.replaceAll("_", " ");
  const input = call.input;
  const draft =
    typeof input.draft === "object" && input.draft !== null
      ? (input.draft as Record<string, unknown>)
      : undefined;
  // The page, news post or event it saves (S-1501).
  const saved = [draft, input.document, input.post, input.event].flatMap((part) => {
    const title = (part as { title?: unknown } | null | undefined)?.title;
    return typeof title === "string" ? [`“${title}”`] : [];
  });
  const bits = [
    ...saved,
    // Such as "withdraw", which the tool's own name doesn't say.
    typeof input.action === "string"
      ? t("claude_card.action", { action: input.action })
      : undefined,
    typeof input.attachment === "string"
      ? t("admin.assistant.claude_panel.file_attachment", { attachment: input.attachment })
      : undefined,
    typeof input.recordId === "string"
      ? t("admin.assistant.claude_panel.record_record_id", { recordId: input.recordId.slice(0, 8) })
      : undefined,
    typeof input.name === "string" ? `“${input.name}”` : undefined,
    typeof input.state === "string"
      ? t("admin.assistant.claude_panel.as_state", { state: input.state })
      : undefined,
    typeof input.hidden === "boolean"
      ? t(input.hidden ? "hidden.call.hide" : "hidden.call.show")
      : undefined,
  ].filter((b): b is string => b !== undefined);
  return `${verb[0]?.toUpperCase() ?? ""}${verb.slice(1)}${bits.length === 0 ? "" : `: ${bits.join(", ")}`}`;
}

const STOPPED: Readonly<Record<string, string>> = {
  get assistant_off() {
    return t("admin.assistant.claude_panel.claude_is_off_for_you_right");
  },
  get claude_unreachable() {
    return t("admin.assistant.claude_panel.claude_couldn_t_be_reached_check");
  },
  get claude_key_rejected() {
    return t("admin.assistant.claude_panel.anthropic_refused_the_organization_s_api");
  },
  get claude_busy() {
    return t("admin.assistant.claude_panel.claude_is_busy_just_now_try");
  },
  get claude_refused() {
    return t("admin.assistant.claude_panel.claude_declined_to_help_with_that");
  },
  get claude_error() {
    return t("admin.assistant.claude_panel.something_went_wrong_talking_to_claude");
  },
  get max_steps() {
    return t("admin.assistant.claude_panel.claude_stopped_after_many_steps_say");
  },
};

/**
 * The next file's name in a conversation, past every one used in it: after a
 * reload the names would start at a1 again, and a change Claude proposed for
 * the first a1 would be given the new file (S-1500).
 */
function nextRef(held: Iterable<string>, messages: readonly Turn[]): string {
  const told = messages.flatMap((turn) =>
    turn.role === "user" ? turn.content.map((b) => (b.type === "text" ? b.text : "")) : [],
  );
  const used = [
    ...held,
    ...told.flatMap((words) => [...words.matchAll(/\b(a\d{1,4}) = "/g)].map((m) => m[1] ?? "")),
  ].map((ref) => Number(ref.slice(1)));
  return `a${String(Math.max(0, ...used) + 1)}`;
}

/** The launcher in the top bar and the panel it opens; nothing for people without Claude. */
export function ClaudeLauncher() {
  const mine = useQuery({
    queryKey: CLAUDE_ME_KEY,
    queryFn: () => api<MyClaude>("/api/assistant/me", { background: true }),
    staleTime: 60_000,
  });
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState<string | null>(null);
  useEffect(() => {
    const listen = (event: Event) => {
      setStart((event as CustomEvent<string | null>).detail);
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, listen);
    return () => {
      window.removeEventListener(OPEN_EVENT, listen);
    };
  }, []);
  if (mine.data === undefined || !mine.data.enabled || mine.data.level.reach === "none")
    return null;
  return (
    <>
      <span className={styles.launcher}>
        <Button
          variant="secondary"
          expanded={open}
          onPress={() => {
            setOpen((o) => !o);
          }}
        >
          {t("admin.assistant.claude_panel.claude")}
        </Button>
      </span>
      {open ? (
        <ClaudePanel
          key={start ?? "panel"}
          start={start}
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

function ClaudePanel(props: { readonly start: string | null; readonly onClose: () => void }) {
  const queries = useQueryClient();
  const list = useQuery({
    queryKey: ["claude-conversations"],
    queryFn: () =>
      api<{ conversations: readonly { id: string; title: string }[] }>(
        "/api/assistant/conversations",
      ),
  });
  const [current, setCurrent] = useState<string | null>(props.start);
  // The conversation on the screen now, for an answer that comes after another was chosen.
  const shown = useRef(props.start);
  const show = (id: string | null) => {
    shown.current = id;
    setCurrent(id);
  };
  // What the last turn answered; until then, the conversation as loaded.
  const [answered, setView] = useState<Conversation | undefined>();
  const [stopped, setStopped] = useState<string | undefined>();
  const [text, setText] = useState("");
  // The files added here, by conversation ("" until its first message) and then
  // name: a name means one file in one conversation only (S-1500).
  const files = useRef(new Map<string, Map<string, File>>());
  // Uploads stored already, by the call that asked for each (S-1500).
  const stored = useRef(new Map<string, string>());
  const [added, setAdded] = useState<readonly { ref: string; file: File }[]>([]);
  const bottom = useRef<HTMLDivElement>(null);

  const load = useQuery({
    queryKey: ["claude-conversation", current],
    queryFn: () => api<Conversation>(`/api/assistant/conversations/${current ?? ""}`),
    enabled: current !== null,
  });
  const view = answered ?? load.data;
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [view]);

  /** A turn's reply, also when the server says it stopped early (409 / 502 with the turn). */
  function took(reply: Conversation, why = reply.stopped) {
    queries.setQueryData(["claude-conversation", reply.conversationId], reply);
    void queries.invalidateQueries({ queryKey: ["claude-conversations"] });
    // Never over another conversation, chosen while Claude worked (S-1500).
    if (reply.conversationId !== shown.current) return;
    setView(reply);
    setStopped(why);
  }
  /** Whether an error holds the turn so far, which `failed` shows. */
  const holdsTurn = (error: unknown): error is ApiError =>
    error instanceof ApiError && Array.isArray(error.body.messages);
  function failed(error: unknown) {
    if (!holdsTurn(error)) return;
    took(
      error.body as unknown as Conversation,
      typeof error.body.error === "string" ? error.body.error : undefined,
    );
  }

  const send = useMutation({
    mutationFn: async (message: {
      readonly text: string;
      readonly added: readonly { ref: string; file: File }[];
    }) => {
      let id = current;
      if (id === null) {
        const made = await api<Conversation>("/api/assistant/conversations", {
          method: "POST",
          body: {
            title: message.text.slice(0, 80) || t("admin.assistant.claude_panel.new_conversation"),
          },
        });
        id = made.conversationId;
        files.current.set(id, files.current.get("") ?? new Map<string, File>());
        files.current.delete("");
        // Unless another was chosen meanwhile.
        if (shown.current === null) show(id);
      }
      return api<Conversation>(`/api/assistant/conversations/${id}/messages`, {
        method: "POST",
        body: {
          text: message.text,
          ...(message.added.length === 0
            ? {}
            : {
                attachments: message.added.map((a) => ({
                  ref: a.ref,
                  name: a.file.name,
                  type: a.file.type,
                  size: a.file.size,
                })),
              }),
        },
      });
    },
    onSuccess: (reply, message) => {
      // What was sent, not what was typed or added since.
      setText((now) => (now.trim() === message.text ? "" : now));
      setAdded((now) => now.filter((a) => !message.added.includes(a)));
      took(reply);
    },
    onError: failed,
  });

  const decide = useMutation({
    mutationFn: async (decision: "confirm" | "cancel") => {
      const pending = view?.pending;
      if (pending === null || pending === undefined || view === undefined)
        throw new Error("nothing waits");
      const uploads: { toolUseId: string; fileId?: string; error?: string }[] = [];
      if (decision === "confirm") {
        for (const call of pending.calls.filter((c) => c.kind === "upload")) {
          // Confirm runs again after the password is asked for: sent once all the same.
          const before = stored.current.get(call.toolUseId);
          if (before !== undefined) {
            uploads.push({ toolUseId: call.toolUseId, fileId: before });
            continue;
          }
          const file = files.current.get(view.conversationId)?.get(String(call.input.attachment));
          if (file === undefined) {
            uploads.push({ toolUseId: call.toolUseId, error: "attachment_missing" });
            continue;
          }
          // Where each kind of upload goes, and the ID its reply names.
          const site = encodeURIComponent(String(call.input.siteId));
          const described = `?description=${encodeURIComponent(typeof call.input.description === "string" ? call.input.description : "")}`;
          try {
            let fileId: string;
            if (call.tool === "upload_site_media") {
              const sent = await uploadFile<{ media: { id: string } }>(
                `/api/sites/${site}/media${described}`,
                file,
                { site: String(call.input.siteId), assistant: true },
              );
              fileId = sent.media.id;
            } else if (call.tool === "set_site_logo") {
              const sent = await uploadFile<{ logo: { id: string } }>(
                `/api/sites/${site}/logo${described}`,
                file,
                { site: String(call.input.siteId), assistant: true },
              );
              fileId = sent.logo.id;
            } else {
              const recordId = encodeURIComponent(String(call.input.recordId));
              const record = await api<{ version: number }>(`/api/records/${recordId}`);
              const sent = await uploadFile<{ file: { id: string } }>(
                `/api/records/${recordId}/files`,
                file,
                { ifMatch: record.version, assistant: true },
              );
              fileId = sent.file.id;
            }
            stored.current.set(call.toolUseId, fileId);
            uploads.push({ toolUseId: call.toolUseId, fileId });
          } catch (error) {
            uploads.push({
              toolUseId: call.toolUseId,
              error: error instanceof ApiError ? error.code : "upload_failed",
            });
          }
        }
      }
      return api<Conversation>(`/api/assistant/conversations/${view.conversationId}/decide`, {
        method: "POST",
        body: { proposal: pending.id, decision, uploads },
      });
    },
    onSuccess: (reply) => {
      took(reply);
    },
    onError: (error) => {
      failed(error);
      // Answered in another window: what waits here is out of date.
      if (
        error instanceof ApiError &&
        (error.code === "conversation_busy" || error.code === "no_such_proposal")
      ) {
        setView(undefined);
        void queries.invalidateQueries({ queryKey: ["claude-conversation"] });
      }
    },
  });

  // A risky change asks for the password again first, as by hand (S-147).
  const reauth = useReauthenticated(t("admin.assistant.claude_panel.to_confirm_claude_s_changes"));
  const confirmChanges = () => {
    void reauth
      .run(async () => {
        await decide.mutateAsync("confirm");
      })
      .catch(() => undefined);
  };

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (text.trim() === "" || send.isPending) return;
    send.mutate({ text: text.trim(), added });
  }

  const conversations = list.data?.conversations ?? [];
  const pending = view?.pending ?? null;
  return (
    <aside className={styles.panel} aria-label={t("admin.assistant.claude_panel.claude")}>
      <div className={styles.head}>
        <h2 className={styles.title}>{t("admin.assistant.claude_panel.claude")}</h2>
        <Choice
          label={t("admin.assistant.claude_panel.conversation")}
          value={current ?? ""}
          options={[
            { id: "", label: t("admin.assistant.claude_panel.new_conversation") },
            ...conversations.map((c) => ({ id: c.id, label: c.title })),
          ]}
          onChange={(id) => {
            show(id === "" ? null : id);
            setView(undefined);
            setStopped(undefined);
            // Files are named within one conversation.
            setAdded([]);
            if (!send.isPending) send.reset();
            if (!decide.isPending) decide.reset();
          }}
        />
        <Button variant="link" onPress={props.onClose}>
          {t("admin.assistant.claude_panel.close")}
        </Button>
      </div>
      <div className={styles.messages} aria-live="polite">
        {view === undefined || view.messages.length === 0 ? (
          <Note tone="blue">{t("admin.assistant.claude_panel.ask_claude_to_find_catalog")}</Note>
        ) : (
          view.messages.map((turn, index) => <TurnView key={index} turn={turn} />)
        )}
        {pending === null ? null : (
          <div
            className={styles.proposal}
            role="group"
            aria-label={t("admin.assistant.claude_panel.changes_waiting_for_you")}
          >
            <strong>{t("admin.assistant.claude_panel.claude_wants_to")}</strong>
            <ul>
              {pending.calls.map((c) => (
                <li key={c.toolUseId}>
                  {describeCall(c)}
                  {c.kind === "risky"
                    ? t("admin.assistant.claude_panel.changes_what_the_public_sees")
                    : ""}
                  <ProposedAbout input={c.input} />
                </li>
              ))}
            </ul>
            <div className={styles.row}>
              <Button variant="primary" isDisabled={decide.isPending} onPress={confirmChanges}>
                {t("admin.assistant.claude_panel.confirm")}
              </Button>
              <Button
                variant="secondary"
                isDisabled={decide.isPending}
                onPress={() => {
                  decide.mutate("cancel");
                }}
              >
                {t("admin.assistant.claude_panel.cancel")}
              </Button>
            </div>
          </div>
        )}
        {stopped === undefined ? null : (
          <Note tone="amber">{STOPPED[stopped] ?? problemText(send.error)}</Note>
        )}
        {load.error === null ? null : (
          <Note tone="amber" alert>
            {problemText(load.error)}
          </Note>
        )}
        {decide.error === null ||
        holdsTurn(decide.error) ||
        // The form asking for the password says this one.
        (decide.error instanceof ApiError &&
          decide.error.code === "reauthentication_required") ? null : (
          <Note tone="amber" alert>
            {problemText(decide.error)}
          </Note>
        )}
        {send.error !== null && !holdsTurn(send.error) ? (
          <Note tone="amber" alert>
            {send.error instanceof ApiError && send.error.code === "proposal_waiting"
              ? t("admin.assistant.claude_panel.confirm_or_cancel_the_waiting")
              : problemText(send.error)}
          </Note>
        ) : null}
        {send.isPending || decide.isPending ? (
          <p role="status">{t("admin.assistant.claude_panel.claude_is_working")}</p>
        ) : null}
        <div ref={bottom} />
      </div>
      <form className={styles.compose} onSubmit={submit}>
        <label htmlFor="claude-message">
          {t("admin.assistant.claude_panel.message_to_claude")}
        </label>
        <textarea
          id="claude-message"
          className={styles.input}
          value={text}
          maxLength={20000}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
        {added.length === 0 ? null : (
          <p className={styles.used}>
            {t("admin.assistant.claude_panel.files_added", {
              added: added.map((a) => `${a.ref} ${a.file.name}`).join(", "),
            })}
          </p>
        )}
        <div className={styles.row}>
          <label>
            {t("admin.assistant.claude_panel.add_files")}{" "}
            <input
              type="file"
              multiple
              onChange={(e) => {
                const chosen = Array.from(e.target.files ?? []);
                const next = [...added];
                const held = files.current.get(current ?? "") ?? new Map<string, File>();
                files.current.set(current ?? "", held);
                for (const file of chosen.slice(0, 20 - next.length)) {
                  const ref = nextRef(held.keys(), view?.messages ?? []);
                  held.set(ref, file);
                  next.push({ ref, file });
                }
                setAdded(next);
                e.target.value = "";
              }}
            />
          </label>
          <Button type="submit" variant="primary" isDisabled={send.isPending || pending !== null}>
            {t("admin.assistant.claude_panel.send")}
          </Button>
        </div>
      </form>
      {reauth.form}
    </aside>
  );
}

function TurnView(props: { readonly turn: Turn }) {
  const { turn } = props;
  if (turn.role === "user") {
    const words = turn.content.filter((b): b is Block & { type: "text" } => b.type === "text");
    if (words.length === 0) return null;
    return <p className={styles.person}>{words.map((w) => w.text).join("\n")}</p>;
  }
  return (
    <div className={styles.claude}>
      {turn.content.map((b, i) =>
        b.type === "text" ? (
          <p key={i}>{b.text}</p>
        ) : b.type === "tool_use" ? (
          <p key={i} className={styles.used}>
            {t("admin.assistant.claude_panel.used_replace_all", {
              replaceAll: b.name.replaceAll("_", " "),
            })}
          </p>
        ) : null,
      )}
    </div>
  );
}
