/**
 * Design › News and Design › Events (T-088j4, D-176, D-178): a site's news
 * posts and events, each saved on its own as a draft or published (not with
 * the design draft: a post goes up when it is ready). Posts and events are
 * plain text; the server checks each whole and its reasons are shown by the
 * field they are about. Times are entered in this computer's time zone and
 * sent as UTC instants (T-088b's helpers).
 *
 * The Events tab also lists other sites' published, coming events (D-028,
 * the one exception to keeping organizations apart) and imports a copy this
 * site owns; nothing stays linked.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import { instantOf, localInputOf } from "./HeadersFootersTab";
import { reasonsAt } from "./links";

type State = "draft" | "published";

interface NewsPost {
  readonly title: string;
  readonly slug: string;
  readonly date: string;
  readonly paragraphs: readonly string[];
}

interface NewsPostView {
  readonly id: string;
  readonly post: NewsPost;
  readonly state: State;
  readonly version: number;
}

interface SiteEvent {
  readonly title: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly place?: string;
  readonly paragraphs: readonly string[];
}

interface SiteEventView {
  readonly id: string;
  readonly event: SiteEvent;
  readonly state: State;
  readonly importedFrom: Readonly<Record<string, string>> | null;
  readonly version: number;
}

interface ImportableEvent {
  readonly sourceSiteId: string;
  readonly eventId: string;
  readonly site: string;
  readonly organization: string;
  readonly event: SiteEvent;
}

const STATES = [
  { id: "draft", label: "Draft: not shown on the public site" },
  { id: "published", label: "Published" },
];

/** Paragraphs separated by blank lines; a single line break joins (as the Pages tab's text). */
function paragraphsOf(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter((p) => p !== "");
}

const siteUrl = (siteId: string, rest: string) =>
  `/api/sites/${encodeURIComponent(siteId)}/${rest}`;

/** A time as this computer shows it. */
function shownTime(instant: string): string {
  const date = new Date(instant);
  return Number.isNaN(date.getTime()) ? instant : date.toLocaleString();
}

/** Delete, then confirm: two presses, so a slip doesn't lose a post. */
function DeleteButton(props: { readonly name: string; readonly onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  return asking ? (
    <>
      <Button variant="secondary" onPress={props.onConfirm}>
        {`Delete ${props.name} for good`}
      </Button>
      <Button
        variant="secondary"
        onPress={() => {
          setAsking(false);
        }}
      >
        Keep it
      </Button>
    </>
  ) : (
    <Button
      variant="secondary"
      onPress={() => {
        setAsking(true);
      }}
    >
      Delete
    </Button>
  );
}

// ---------------------------------------------------------------------------
// News

interface PostForm {
  readonly title: string;
  readonly slug: string;
  readonly date: string;
  readonly text: string;
  readonly state: State;
}

const today = () => new Date().toISOString().slice(0, 10);
const emptyPost = (): PostForm => ({
  title: "",
  slug: "",
  date: today(),
  text: "",
  state: "draft",
});

export function NewsTab(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const key = ["site", siteId, "news"] as const;
  const list = useQuery({
    queryKey: key,
    queryFn: () => api<{ posts: NewsPostView[] }>(siteUrl(siteId, "news")),
  });
  const [editing, setEditing] = useState<{ id: string | null; version: number } | undefined>();
  const [form, setForm] = useState<PostForm>(emptyPost);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: async () => {
      const body = {
        title: form.title,
        slug: form.slug,
        date: form.date,
        paragraphs: paragraphsOf(form.text),
        state: form.state,
      };
      const id = editing?.id ?? null;
      return id === null
        ? api<{ post: NewsPostView }>(siteUrl(siteId, "news"), { method: "POST", body })
        : api<{ post: NewsPostView }>(siteUrl(siteId, `news/${encodeURIComponent(id)}`), {
            method: "PUT",
            body,
            ifMatch: editing?.version ?? 0,
          });
    },
    onSuccess: async () => {
      setSaved(true);
      setEditing(undefined);
      await queries.invalidateQueries({ queryKey: key });
    },
  });
  const remove = useMutation({
    mutationFn: (post: NewsPostView) =>
      api(siteUrl(siteId, `news/${encodeURIComponent(post.id)}`), {
        method: "DELETE",
        ifMatch: post.version,
      }),
    onSuccess: () => queries.invalidateQueries({ queryKey: key }),
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    save.mutate();
  }

  const at = (field: string) => reasonsAt(save.error, [field]);
  if (list.data === undefined) {
    return list.error === null ? (
      <p role="status">Loading…</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(list.error)}
      </Note>
    );
  }
  return (
    <section className={records.panel} aria-labelledby="news-title">
      <h2 id="news-title" className={records.sectionTitle}>
        News
      </h2>
      <p className={records.meta}>
        Posts shown at this site&apos;s /news, newest first. A post is saved on its own; only
        published ones are on the public site.
      </p>
      {list.data.posts.length === 0 ? <p className={records.meta}>No news yet.</p> : null}
      <ul className={styles.menuList}>
        {list.data.posts.map((p) => (
          <li
            key={p.id}
            className={styles.pageRow}
            role="group"
            aria-label={`Post: ${p.post.title}`}
          >
            <span>
              <strong>{p.post.title}</strong>{" "}
              <span className={records.meta}>
                {p.post.date} · /news/{p.post.slug} ·{" "}
                {p.state === "published" ? "Published" : "Draft"}
              </span>
            </span>
            <div className={settings.row}>
              <Button
                variant="secondary"
                onPress={() => {
                  setSaved(false);
                  setEditing({ id: p.id, version: p.version });
                  setForm({
                    title: p.post.title,
                    slug: p.post.slug,
                    date: p.post.date,
                    text: p.post.paragraphs.join("\n\n"),
                    state: p.state,
                  });
                }}
              >
                Edit
              </Button>
              <DeleteButton
                name={p.post.title}
                onConfirm={() => {
                  remove.mutate(p);
                }}
              />
            </div>
          </li>
        ))}
      </ul>
      {remove.error === null ? null : <Note tone="amber">{problemText(remove.error)}</Note>}
      {editing === undefined ? (
        <Button
          variant="secondary"
          onPress={() => {
            setSaved(false);
            setForm(emptyPost());
            setEditing({ id: null, version: 0 });
          }}
        >
          Write a post
        </Button>
      ) : (
        <form aria-label={editing.id === null ? "A new post" : "Edit the post"} onSubmit={submit}>
          <fieldset className={styles.menu}>
            <legend className={records.sectionTitle}>
              {editing.id === null ? "A new post" : "Edit the post"}
            </legend>
            <TextInput
              label="Title"
              value={form.title}
              maxLength={200}
              isRequired
              errors={at("title")}
              onChange={(title) => {
                setForm((f) => ({ ...f, title }));
              }}
            />
            <TextInput
              label="Address"
              help="After /news/: lower-case letters, digits and hyphens, such as opening-hours."
              value={form.slug}
              maxLength={80}
              isRequired
              errors={at("slug")}
              onChange={(slug) => {
                setForm((f) => ({ ...f, slug }));
              }}
            />
            <TextInput
              label="Date"
              help="Written 2026-12-01."
              value={form.date}
              isRequired
              errors={at("date")}
              onChange={(date) => {
                setForm((f) => ({ ...f, date }));
              }}
            />
            <TextInput
              label="Text"
              help="Plain text. Leave a blank line between paragraphs."
              multiline
              value={form.text}
              isRequired
              errors={at("paragraphs")}
              onChange={(text) => {
                setForm((f) => ({ ...f, text }));
              }}
            />
            <Choice
              label="Shown"
              value={form.state}
              options={STATES}
              onChange={(value) => {
                setForm((f) => ({ ...f, state: value === "published" ? "published" : "draft" }));
              }}
            />
            <Problems error={save.error} />
            <div className={records.actions}>
              <Button type="submit" variant="primary" isDisabled={save.isPending}>
                Save the post
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setEditing(undefined);
                }}
              >
                Cancel
              </Button>
            </div>
          </fieldset>
        </form>
      )}
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">Post saved.</Note>
        </div>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Events

interface EventForm {
  readonly title: string;
  readonly start: string;
  readonly end: string;
  readonly place: string;
  readonly text: string;
  readonly state: State;
}

const emptyEvent = (): EventForm => ({
  title: "",
  start: "",
  end: "",
  place: "",
  text: "",
  state: "draft",
});

export function EventsTab(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const key = ["site", siteId, "events"] as const;
  const importableKey = ["site", siteId, "events", "importable"] as const;
  const list = useQuery({
    queryKey: key,
    queryFn: () => api<{ events: SiteEventView[] }>(siteUrl(siteId, "events")),
  });
  const [browsing, setBrowsing] = useState(false);
  const importable = useQuery({
    queryKey: importableKey,
    queryFn: () => api<{ events: ImportableEvent[] }>(siteUrl(siteId, "events/importable")),
    enabled: browsing,
  });
  const [editing, setEditing] = useState<{ id: string | null; version: number } | undefined>();
  const [form, setForm] = useState<EventForm>(emptyEvent);
  const [saved, setSaved] = useState<string>();
  const save = useMutation({
    mutationFn: async () => {
      const body = {
        title: form.title,
        startsAt: instantOf(form.start),
        endsAt: instantOf(form.end),
        ...(form.place.trim() === "" ? {} : { place: form.place }),
        paragraphs: paragraphsOf(form.text),
        state: form.state,
      };
      const id = editing?.id ?? null;
      return id === null
        ? api<{ event: SiteEventView }>(siteUrl(siteId, "events"), { method: "POST", body })
        : api<{ event: SiteEventView }>(siteUrl(siteId, `events/${encodeURIComponent(id)}`), {
            method: "PUT",
            body,
            ifMatch: editing?.version ?? 0,
          });
    },
    onSuccess: async () => {
      setSaved("Event saved.");
      setEditing(undefined);
      await queries.invalidateQueries({ queryKey: key });
    },
  });
  const remove = useMutation({
    mutationFn: (event: SiteEventView) =>
      api(siteUrl(siteId, `events/${encodeURIComponent(event.id)}`), {
        method: "DELETE",
        ifMatch: event.version,
      }),
    onSuccess: () => queries.invalidateQueries({ queryKey: key }),
  });
  const bring = useMutation({
    mutationFn: (event: ImportableEvent) =>
      api<{ event: SiteEventView }>(siteUrl(siteId, "events/import"), {
        method: "POST",
        body: { sourceSiteId: event.sourceSiteId, eventId: event.eventId },
      }),
    onSuccess: async (_reply, event) => {
      setSaved(`${event.event.title} imported as a draft of this site's own.`);
      await queries.invalidateQueries({ queryKey: key });
    },
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(undefined);
    save.mutate();
  }

  const at = (field: string) => reasonsAt(save.error, [field]);
  if (list.data === undefined) {
    return list.error === null ? (
      <p role="status">Loading…</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(list.error)}
      </Note>
    );
  }
  return (
    <section className={records.panel} aria-labelledby="events-title">
      <h2 id="events-title" className={records.sectionTitle}>
        Events
      </h2>
      <p className={records.meta}>
        Events shown at this site&apos;s /events while they haven&apos;t ended, soonest first. Times
        are in {Intl.DateTimeFormat().resolvedOptions().timeZone} here; the public site shows them
        in your organization&apos;s time zone.
      </p>
      {list.data.events.length === 0 ? <p className={records.meta}>No events yet.</p> : null}
      <ul className={styles.menuList}>
        {list.data.events.map((e) => (
          <li
            key={e.id}
            className={styles.pageRow}
            role="group"
            aria-label={`Event: ${e.event.title}`}
          >
            <span>
              <strong>{e.event.title}</strong>{" "}
              <span className={records.meta}>
                {shownTime(e.event.startsAt)} · {e.state === "published" ? "Published" : "Draft"}
                {e.importedFrom === null
                  ? ""
                  : ` · imported from ${e.importedFrom.site ?? "another site"}`}
              </span>
            </span>
            <div className={settings.row}>
              <Button
                variant="secondary"
                onPress={() => {
                  setSaved(undefined);
                  setEditing({ id: e.id, version: e.version });
                  setForm({
                    title: e.event.title,
                    start: localInputOf(e.event.startsAt),
                    end: localInputOf(e.event.endsAt),
                    place: e.event.place ?? "",
                    text: e.event.paragraphs.join("\n\n"),
                    state: e.state,
                  });
                }}
              >
                Edit
              </Button>
              <DeleteButton
                name={e.event.title}
                onConfirm={() => {
                  remove.mutate(e);
                }}
              />
            </div>
          </li>
        ))}
      </ul>
      {remove.error === null ? null : <Note tone="amber">{problemText(remove.error)}</Note>}
      {editing === undefined ? (
        <Button
          variant="secondary"
          onPress={() => {
            setSaved(undefined);
            setForm(emptyEvent());
            setEditing({ id: null, version: 0 });
          }}
        >
          Add an event
        </Button>
      ) : (
        <form aria-label={editing.id === null ? "A new event" : "Edit the event"} onSubmit={submit}>
          <fieldset className={styles.menu}>
            <legend className={records.sectionTitle}>
              {editing.id === null ? "A new event" : "Edit the event"}
            </legend>
            <TextInput
              label="Title"
              value={form.title}
              maxLength={200}
              isRequired
              errors={at("title")}
              onChange={(title) => {
                setForm((f) => ({ ...f, title }));
              }}
            />
            <div className={settings.row}>
              <Field
                label="Starts"
                name="event-starts"
                type="datetime-local"
                value={form.start}
                error={at("startsAt").length === 0 ? undefined : at("startsAt").join(" ")}
                onChange={(start) => {
                  setForm((f) => ({ ...f, start }));
                }}
              />
              <Field
                label="Ends"
                name="event-ends"
                type="datetime-local"
                value={form.end}
                error={at("endsAt").length === 0 ? undefined : at("endsAt").join(" ")}
                onChange={(end) => {
                  setForm((f) => ({ ...f, end }));
                }}
              />
            </div>
            <TextInput
              label="Place (optional)"
              value={form.place}
              maxLength={200}
              errors={at("place")}
              onChange={(place) => {
                setForm((f) => ({ ...f, place }));
              }}
            />
            <TextInput
              label="Description (optional)"
              help="Plain text. Leave a blank line between paragraphs."
              multiline
              value={form.text}
              errors={at("paragraphs")}
              onChange={(text) => {
                setForm((f) => ({ ...f, text }));
              }}
            />
            <Choice
              label="Shown"
              value={form.state}
              options={STATES}
              onChange={(value) => {
                setForm((f) => ({ ...f, state: value === "published" ? "published" : "draft" }));
              }}
            />
            <Problems error={save.error} />
            <div className={records.actions}>
              <Button type="submit" variant="primary" isDisabled={save.isPending}>
                Save the event
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setEditing(undefined);
                }}
              >
                Cancel
              </Button>
            </div>
          </fieldset>
        </form>
      )}
      {saved === undefined ? null : (
        <div aria-live="polite">
          <Note tone="green">{saved}</Note>
        </div>
      )}
      <h3 className={records.sectionTitle}>Other sites&apos; events</h3>
      <p className={records.meta}>
        The published, coming events of every other site on this server. Importing one makes a copy
        this site owns and can change; nothing stays linked.
      </p>
      {!browsing ? (
        <Button
          variant="secondary"
          onPress={() => {
            setBrowsing(true);
          }}
        >
          Show other sites&apos; events
        </Button>
      ) : importable.data === undefined ? (
        importable.error === null ? (
          <p role="status">Loading…</p>
        ) : (
          <Note tone="amber">{problemText(importable.error)}</Note>
        )
      ) : importable.data.events.length === 0 ? (
        <p className={records.meta}>No other site has coming events.</p>
      ) : (
        <ul className={styles.menuList} aria-label="Other sites' events">
          {importable.data.events.map((e) => (
            <li key={`${e.sourceSiteId}/${e.eventId}`} className={styles.pageRow}>
              <span>
                <strong>{e.event.title}</strong>{" "}
                <span className={records.meta}>
                  {shownTime(e.event.startsAt)} · {e.site} ({e.organization})
                </span>
              </span>
              <Button
                variant="secondary"
                isDisabled={bring.isPending}
                onPress={() => {
                  setSaved(undefined);
                  bring.mutate(e);
                }}
              >
                {`Import ${e.event.title}`}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {bring.error === null ? null : <Note tone="amber">{problemText(bring.error)}</Note>}
    </section>
  );
}
