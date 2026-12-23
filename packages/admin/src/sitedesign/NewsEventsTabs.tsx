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
import { t } from "../i18n";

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
  {
    id: "draft",
    get label() {
      return t("admin.sitedesign.news_events_tabs.draft_not_shown_on_the_public");
    },
  },
  {
    id: "published",
    get label() {
      return t("admin.sitedesign.news_events_tabs.published");
    },
  },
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
        {t("admin.sitedesign.news_events_tabs.delete_props_for_good", { props: props.name })}
      </Button>
      <Button
        variant="secondary"
        onPress={() => {
          setAsking(false);
        }}
      >
        {t("admin.sitedesign.news_events_tabs.keep_it")}
      </Button>
    </>
  ) : (
    <Button
      variant="secondary"
      onPress={() => {
        setAsking(true);
      }}
    >
      {t("admin.sitedesign.news_events_tabs.delete")}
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
      <p role="status">{t("admin.sitedesign.news_events_tabs.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(list.error)}
      </Note>
    );
  }
  return (
    <section className={records.panel} aria-labelledby="news-title">
      <h2 id="news-title" className={records.sectionTitle}>
        {t("admin.sitedesign.news_events_tabs.news")}
      </h2>
      <p className={records.meta}>
        {t("admin.sitedesign.news_events_tabs.posts_shown_at_this_site")}
      </p>
      {list.data.posts.length === 0 ? (
        <p className={records.meta}>{t("admin.sitedesign.news_events_tabs.no_news_yet")}</p>
      ) : null}
      <ul className={styles.menuList}>
        {list.data.posts.map((p) => (
          <li
            key={p.id}
            className={styles.pageRow}
            role="group"
            aria-label={t("admin.sitedesign.news_events_tabs.post_title", { title: p.post.title })}
          >
            <span>
              <strong>{p.post.title}</strong>{" "}
              <span className={records.meta}>
                {t("admin.sitedesign.news_events_tabs.date_news_slug_what", {
                  date: p.post.date,
                  slug: p.post.slug,
                  what:
                    p.state === "published"
                      ? t("admin.sitedesign.news_events_tabs.published")
                      : t("admin.sitedesign.news_events_tabs.draft"),
                })}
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
                {t("admin.sitedesign.news_events_tabs.edit")}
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
          {t("admin.sitedesign.news_events_tabs.write_a_post")}
        </Button>
      ) : (
        <form
          aria-label={
            editing.id === null
              ? t("admin.sitedesign.news_events_tabs.a_new_post")
              : t("admin.sitedesign.news_events_tabs.edit_the_post")
          }
          onSubmit={submit}
        >
          <fieldset className={styles.menu}>
            <legend className={records.sectionTitle}>
              {editing.id === null
                ? t("admin.sitedesign.news_events_tabs.a_new_post")
                : t("admin.sitedesign.news_events_tabs.edit_the_post")}
            </legend>
            <TextInput
              label={t("admin.sitedesign.news_events_tabs.title")}
              value={form.title}
              maxLength={200}
              isRequired
              errors={at("title")}
              onChange={(title) => {
                setForm((f) => ({ ...f, title }));
              }}
            />
            <TextInput
              label={t("admin.sitedesign.news_events_tabs.address")}
              help={t("admin.sitedesign.news_events_tabs.after_news_lower_case_letters")}
              value={form.slug}
              maxLength={80}
              isRequired
              errors={at("slug")}
              onChange={(slug) => {
                setForm((f) => ({ ...f, slug }));
              }}
            />
            <TextInput
              label={t("admin.sitedesign.news_events_tabs.date")}
              help={t("admin.sitedesign.news_events_tabs.written_2026_12_01")}
              value={form.date}
              isRequired
              errors={at("date")}
              onChange={(date) => {
                setForm((f) => ({ ...f, date }));
              }}
            />
            <TextInput
              label={t("admin.sitedesign.news_events_tabs.text")}
              help={t("admin.sitedesign.news_events_tabs.plain_text_leave_a_blank")}
              multiline
              value={form.text}
              isRequired
              errors={at("paragraphs")}
              onChange={(text) => {
                setForm((f) => ({ ...f, text }));
              }}
            />
            <Choice
              label={t("admin.sitedesign.news_events_tabs.shown")}
              value={form.state}
              options={STATES}
              onChange={(value) => {
                setForm((f) => ({ ...f, state: value === "published" ? "published" : "draft" }));
              }}
            />
            <Problems error={save.error} />
            <div className={records.actions}>
              <Button type="submit" variant="primary" isDisabled={save.isPending}>
                {t("admin.sitedesign.news_events_tabs.save_the_post")}
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setEditing(undefined);
                }}
              >
                {t("admin.sitedesign.news_events_tabs.cancel")}
              </Button>
            </div>
          </fieldset>
        </form>
      )}
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">{t("admin.sitedesign.news_events_tabs.post_saved")}</Note>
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
      setSaved(t("admin.sitedesign.news_events_tabs.event_saved"));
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
      setSaved(
        t("admin.sitedesign.news_events_tabs.title_imported_as_a_draft_of", {
          title: event.event.title,
        }),
      );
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
      <p role="status">{t("admin.sitedesign.news_events_tabs.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(list.error)}
      </Note>
    );
  }
  return (
    <section className={records.panel} aria-labelledby="events-title">
      <h2 id="events-title" className={records.sectionTitle}>
        {t("admin.sitedesign.news_events_tabs.events")}
      </h2>
      <p className={records.meta}>
        {t("admin.sitedesign.news_events_tabs.events_shown_at_this_site_s", {
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        })}
      </p>
      {list.data.events.length === 0 ? (
        <p className={records.meta}>{t("admin.sitedesign.news_events_tabs.no_events_yet")}</p>
      ) : null}
      <ul className={styles.menuList}>
        {list.data.events.map((e) => (
          <li
            key={e.id}
            className={styles.pageRow}
            role="group"
            aria-label={t("admin.sitedesign.news_events_tabs.event_title", {
              title: e.event.title,
            })}
          >
            <span>
              <strong>{e.event.title}</strong>{" "}
              <span className={records.meta}>
                {shownTime(e.event.startsAt)} ·{" "}
                {e.state === "published"
                  ? t("admin.sitedesign.news_events_tabs.published")
                  : t("admin.sitedesign.news_events_tabs.draft")}
                {e.importedFrom === null
                  ? ""
                  : ` · ${t("admin.sitedesign.news_events_tabs.imported_from_site", { site: e.importedFrom.site ?? t("admin.sitedesign.news_events_tabs.another_site") })}`}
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
                {t("admin.sitedesign.news_events_tabs.edit")}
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
          {t("admin.sitedesign.news_events_tabs.add_an_event")}
        </Button>
      ) : (
        <form
          aria-label={
            editing.id === null
              ? t("admin.sitedesign.news_events_tabs.a_new_event")
              : t("admin.sitedesign.news_events_tabs.edit_the_event")
          }
          onSubmit={submit}
        >
          <fieldset className={styles.menu}>
            <legend className={records.sectionTitle}>
              {editing.id === null
                ? t("admin.sitedesign.news_events_tabs.a_new_event")
                : t("admin.sitedesign.news_events_tabs.edit_the_event")}
            </legend>
            <TextInput
              label={t("admin.sitedesign.news_events_tabs.title")}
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
                label={t("admin.sitedesign.news_events_tabs.starts")}
                name="event-starts"
                type="datetime-local"
                value={form.start}
                error={at("startsAt").length === 0 ? undefined : at("startsAt").join(" ")}
                onChange={(start) => {
                  setForm((f) => ({ ...f, start }));
                }}
              />
              <Field
                label={t("admin.sitedesign.news_events_tabs.ends")}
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
              label={t("admin.sitedesign.news_events_tabs.place_optional")}
              value={form.place}
              maxLength={200}
              errors={at("place")}
              onChange={(place) => {
                setForm((f) => ({ ...f, place }));
              }}
            />
            <TextInput
              label={t("admin.sitedesign.news_events_tabs.description_optional")}
              help={t("admin.sitedesign.news_events_tabs.plain_text_leave_a_blank")}
              multiline
              value={form.text}
              errors={at("paragraphs")}
              onChange={(text) => {
                setForm((f) => ({ ...f, text }));
              }}
            />
            <Choice
              label={t("admin.sitedesign.news_events_tabs.shown")}
              value={form.state}
              options={STATES}
              onChange={(value) => {
                setForm((f) => ({ ...f, state: value === "published" ? "published" : "draft" }));
              }}
            />
            <Problems error={save.error} />
            <div className={records.actions}>
              <Button type="submit" variant="primary" isDisabled={save.isPending}>
                {t("admin.sitedesign.news_events_tabs.save_the_event")}
              </Button>
              <Button
                variant="secondary"
                onPress={() => {
                  setEditing(undefined);
                }}
              >
                {t("admin.sitedesign.news_events_tabs.cancel")}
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
      <h3 className={records.sectionTitle}>
        {t("admin.sitedesign.news_events_tabs.other_sites_events")}
      </h3>
      <p className={records.meta}>
        {t("admin.sitedesign.news_events_tabs.the_published_coming_events_of")}
      </p>
      {!browsing ? (
        <Button
          variant="secondary"
          onPress={() => {
            setBrowsing(true);
          }}
        >
          {t("admin.sitedesign.news_events_tabs.show_other_sites_events")}
        </Button>
      ) : importable.data === undefined ? (
        importable.error === null ? (
          <p role="status">{t("admin.sitedesign.news_events_tabs.loading")}</p>
        ) : (
          <Note tone="amber">{problemText(importable.error)}</Note>
        )
      ) : importable.data.events.length === 0 ? (
        <p className={records.meta}>
          {t("admin.sitedesign.news_events_tabs.no_other_site_has_coming")}
        </p>
      ) : (
        <ul
          className={styles.menuList}
          aria-label={t("admin.sitedesign.news_events_tabs.other_sites_events")}
        >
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
                {t("admin.sitedesign.news_events_tabs.import_title", { title: e.event.title })}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {bring.error === null ? null : <Note tone="amber">{problemText(bring.error)}</Note>}
    </section>
  );
}
