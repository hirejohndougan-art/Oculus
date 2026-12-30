/**
 * Design › News and Design › Events (T-088j4, D-176, D-178): a site's news
 * posts and events, each saved on its own as a draft or published (not with
 * the design draft: a post goes up when it is ready). Posts and events are
 * plain text; the server checks each whole and its reasons are shown by the
 * field they are about. Times are entered in this computer's time zone and
 * sent as UTC instants (T-088b's helpers).
 *
 * News is cards, newest first; one dated ahead waits for its day. Events is a
 * month's calendar with the coming ones listed under it (S-2850).
 *
 * The Events tab also lists other sites' published, coming events (D-028,
 * the one exception to keeping organizations apart) and imports a copy this
 * site owns; nothing stays linked.
 */
import { localToday } from "../localDay";
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import { AskBeforeLeaving } from "./AskBeforeLeaving";
import { useSaved } from "./saved";
import styles from "./SiteDesign.module.css";
import { instantOf, localInputOf } from "./HeadersFootersTab";
import { EventCalendar } from "./EventCalendar";
import { reasonsAt } from "./links";
import news from "./News.module.css";
import { NewsCard } from "./NewsCard";
import { PictureChoice, mediaAddress } from "./PictureChoice";
import { t } from "../i18n";

type State = "draft" | "published";

interface NewsPost {
  readonly title: string;
  readonly slug: string;
  readonly date: string;
  readonly paragraphs: readonly string[];
  readonly mediaId?: string;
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

/** Whether nothing was typed over what the form was opened with. */
const same = (form: PostForm | EventForm, start: PostForm | EventForm): boolean =>
  JSON.stringify(form) === JSON.stringify(start);

const siteUrl = (siteId: string, rest: string) =>
  `/api/sites/${encodeURIComponent(siteId)}/${rest}`;

/** A time as this computer shows it. */
function shownTime(instant: string): string {
  const date = new Date(instant);
  return Number.isNaN(date.getTime())
    ? instant
    : date.toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });
}

/** A post's day in words. */
const shownDay = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    dateStyle: "long",
    timeZone: "UTC",
  });

// ---------------------------------------------------------------------------
// News

interface PostForm {
  readonly title: string;
  readonly slug: string;
  readonly date: string;
  readonly text: string;
  readonly mediaId?: string | undefined;
  readonly state: State;
}

const emptyPost = (): PostForm => ({
  title: "",
  slug: "",
  date: localToday(),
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
  /** The form as it was opened, or as it was last saved. */
  const [start, setStart] = useState(form);
  const open = (post: { id: string | null; version: number }, as: PostForm) => {
    save.reset();
    changed();
    setEditing(post);
    setForm(as);
    setStart(as);
  };
  const { saved, changed, sent, done } = useSaved();
  const typed = (update: (old: PostForm) => PostForm) => {
    changed();
    setForm(update);
  };
  const save = useMutation({
    mutationFn: async (form: PostForm) => {
      const body = {
        title: form.title,
        slug: form.slug,
        date: form.date,
        paragraphs: paragraphsOf(form.text),
        ...(form.mediaId === undefined ? {} : { mediaId: form.mediaId }),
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
    onSuccess: async (reply, kept) => {
      setStart(kept);
      // Something typed meanwhile keeps the form open: it waits for the next save.
      setEditing(done() ? undefined : { id: reply.post.id, version: reply.post.version });
      await queries.invalidateQueries({ queryKey: key });
    },
    onError: () => queries.invalidateQueries({ queryKey: key }),
  });
  /** Published, or a draft again, from its card. */
  const show = useMutation({
    mutationFn: ({ post, published }: { post: NewsPostView; published: boolean }) =>
      api(siteUrl(siteId, `news/${encodeURIComponent(post.id)}`), {
        method: "PUT",
        body: { ...post.post, state: published ? "published" : "draft" },
        ifMatch: post.version,
      }),
    // Refused too: someone else may have changed it, and the next try starts from theirs.
    onSettled: () => queries.invalidateQueries({ queryKey: key }),
  });
  const remove = useMutation({
    mutationFn: (post: NewsPostView) =>
      api(siteUrl(siteId, `news/${encodeURIComponent(post.id)}`), {
        method: "DELETE",
        ifMatch: post.version,
      }),
    // Refused too: someone else may have changed it, and the next try starts from theirs.
    onSettled: () => queries.invalidateQueries({ queryKey: key }),
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    sent();
    save.mutate(form);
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
  const today = localToday();
  return (
    <section className={records.panel} aria-labelledby="news-title">
      <AskBeforeLeaving unsaved={editing !== undefined && !same(form, start)} />
      <h2 id="news-title" className={records.sectionTitle}>
        {t("admin.sitedesign.news_events_tabs.news")}
      </h2>
      <div className={news.top}>
        <p>{t("news.lead")}</p>
        <Button
          variant="primary"
          isDisabled={editing !== undefined}
          onPress={() => {
            open({ id: null, version: 0 }, emptyPost());
          }}
        >
          {t("admin.sitedesign.news_events_tabs.write_a_post")}
        </Button>
      </div>
      {editing === undefined ? null : (
        <form
          aria-label={
            editing.id === null
              ? t("admin.sitedesign.news_events_tabs.a_new_post")
              : t("admin.sitedesign.news_events_tabs.edit_the_post")
          }
          onSubmit={submit}
        >
          <fieldset className={`${styles.menu} ${records.stack}`}>
            <legend className={records.sectionTitle}>
              {editing.id === null
                ? t("admin.sitedesign.news_events_tabs.a_new_post")
                : t("admin.sitedesign.news_events_tabs.edit_the_post")}
            </legend>
            <TextInput
              autoFocus
              label={t("admin.sitedesign.news_events_tabs.title")}
              value={form.title}
              maxLength={200}
              isRequired
              errors={at("title")}
              onChange={(title) => {
                typed((f) => ({ ...f, title }));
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
                typed((f) => ({ ...f, slug }));
              }}
            />
            <Field
              label={t("admin.sitedesign.news_events_tabs.date")}
              name="post-date"
              type="date"
              help={t("news.date_help")}
              value={form.date}
              isRequired
              error={at("date").length === 0 ? undefined : at("date").join(" ")}
              onChange={(date) => {
                typed((f) => ({ ...f, date }));
              }}
            />
            <PictureChoice
              siteId={siteId}
              value={form.mediaId}
              errors={at("mediaId")}
              onChange={(mediaId) => {
                typed((f) => ({ ...f, mediaId }));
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
                typed((f) => ({ ...f, text }));
              }}
            />
            <Choice
              label={t("admin.sitedesign.news_events_tabs.shown")}
              value={form.state}
              options={STATES}
              onChange={(value) => {
                typed((f) => ({ ...f, state: value === "published" ? "published" : "draft" }));
              }}
            />
            <Problems error={save.error} />
            <div className={records.actions}>
              <Button type="submit" variant="primary" isDisabled={save.isPending}>
                {t("admin.sitedesign.news_events_tabs.save_the_post")}
              </Button>
              <Button
                variant="secondary"
                isDisabled={save.isPending}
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
      {list.data.posts.length === 0 ? (
        <p className={records.meta}>{t("admin.sitedesign.news_events_tabs.no_news_yet")}</p>
      ) : null}
      <ul className={news.cards}>
        {list.data.posts.map((p) => {
          const showing = p.state === "draft" ? "draft" : p.post.date > today ? "waiting" : "live";
          const date = shownDay(p.post.date);
          return (
            <NewsCard
              key={p.id}
              label={t("admin.sitedesign.news_events_tabs.post_title", { title: p.post.title })}
              title={p.post.title}
              pictured
              image={
                p.post.mediaId === undefined ? undefined : mediaAddress(siteId, p.post.mediaId)
              }
              when={t(`news.when.${showing}`, { date, slug: p.post.slug })}
              words={<p>{p.post.paragraphs[0]}</p>}
              showing={showing}
              busy={show.isPending || remove.isPending || editing?.id === p.id}
              editing={editing !== undefined}
              onEdit={() => {
                open(
                  { id: p.id, version: p.version },
                  {
                    title: p.post.title,
                    slug: p.post.slug,
                    date: p.post.date,
                    text: p.post.paragraphs.join("\n\n"),
                    mediaId: p.post.mediaId,
                    state: p.state,
                  },
                );
              }}
              onShow={(published) => {
                show.mutate({ post: p, published });
              }}
              onDelete={() => {
                remove.mutate(p);
              }}
            />
          );
        })}
      </ul>
      <Problems error={show.error ?? remove.error} />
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
  /** When the screen was opened: what is over by then is under Past events. */
  const [opened] = useState(() => Date.now());
  const importable = useQuery({
    queryKey: importableKey,
    queryFn: () => api<{ events: ImportableEvent[] }>(siteUrl(siteId, "events/importable")),
    enabled: browsing,
  });
  const [editing, setEditing] = useState<{ id: string | null; version: number } | undefined>();
  const [form, setForm] = useState<EventForm>(emptyEvent);
  /** The form as it was opened, or as it was last saved. */
  const [start, setStart] = useState(form);
  const [saved, setSaved] = useState<string>();
  const { changed, sent, done } = useSaved();
  const typed = (update: (old: EventForm) => EventForm) => {
    changed();
    setSaved(undefined);
    setForm(update);
  };
  const [showPast, setShowPast] = useState(false);
  const save = useMutation({
    mutationFn: async (form: EventForm) => {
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
    onSuccess: async (reply, kept) => {
      setStart(kept);
      if (done()) {
        setSaved(t("admin.sitedesign.news_events_tabs.event_saved"));
        setEditing(undefined);
      } else {
        // Something typed meanwhile keeps the form open: it waits for the next save.
        setEditing({ id: reply.event.id, version: reply.event.version });
      }
      await queries.invalidateQueries({ queryKey: key });
    },
    onError: () => queries.invalidateQueries({ queryKey: key }),
  });
  /** Published, or a draft again, from its card. */
  const show = useMutation({
    mutationFn: ({ event, published }: { event: SiteEventView; published: boolean }) =>
      api(siteUrl(siteId, `events/${encodeURIComponent(event.id)}`), {
        method: "PUT",
        body: { ...event.event, state: published ? "published" : "draft" },
        ifMatch: event.version,
      }),
    // Refused too: someone else may have changed it, and the next try starts from theirs.
    onSettled: () => queries.invalidateQueries({ queryKey: key }),
  });
  const remove = useMutation({
    mutationFn: (event: SiteEventView) =>
      api(siteUrl(siteId, `events/${encodeURIComponent(event.id)}`), {
        method: "DELETE",
        ifMatch: event.version,
      }),
    // Refused too: someone else may have changed it, and the next try starts from theirs.
    onSettled: () => queries.invalidateQueries({ queryKey: key }),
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
    sent();
    setSaved(undefined);
    save.mutate(form);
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
  const open = (event: { id: string | null; version: number }, as: EventForm) => {
    save.reset();
    setSaved(undefined);
    setEditing(event);
    setForm(as);
    setStart(as);
  };
  const edit = (e: SiteEventView) => {
    open(
      { id: e.id, version: e.version },
      {
        title: e.event.title,
        start: localInputOf(e.event.startsAt),
        end: localInputOf(e.event.endsAt),
        place: e.event.place ?? "",
        text: e.event.paragraphs.join("\n\n"),
        state: e.state,
      },
    );
  };
  const { events } = list.data;
  const over = (e: SiteEventView) => new Date(e.event.endsAt).getTime() <= opened;
  const card = (e: SiteEventView) => (
    <NewsCard
      key={e.id}
      label={t("admin.sitedesign.news_events_tabs.event_title", { title: e.event.title })}
      title={e.event.title}
      when={[
        shownTime(e.event.startsAt),
        ...(e.event.place === undefined ? [] : [e.event.place]),
      ].join(" · ")}
      words={
        e.importedFrom === null ? null : (
          <p className={records.meta}>
            {t("admin.sitedesign.news_events_tabs.imported_from_site", {
              site: e.importedFrom.site ?? t("admin.sitedesign.news_events_tabs.another_site"),
            })}
          </p>
        )
      }
      showing={e.state === "published" ? "live" : "draft"}
      busy={show.isPending || remove.isPending || editing?.id === e.id}
      editing={editing !== undefined}
      onEdit={() => {
        edit(e);
      }}
      onShow={(published) => {
        show.mutate({ event: e, published });
      }}
      onDelete={() => {
        remove.mutate(e);
      }}
    />
  );
  const [coming, past] = [events.filter((e) => !over(e)), events.filter(over).reverse()];
  return (
    <section className={records.panel} aria-labelledby="events-title">
      <AskBeforeLeaving unsaved={editing !== undefined && !same(form, start)} />
      <h2 id="events-title" className={records.sectionTitle}>
        {t("admin.sitedesign.news_events_tabs.events")}
      </h2>
      <div className={news.top}>
        <p className={records.meta}>
          {t("admin.sitedesign.news_events_tabs.events_shown_at_this_site_s", {
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          })}
        </p>
        <Button
          variant="primary"
          isDisabled={editing !== undefined}
          onPress={() => {
            open({ id: null, version: 0 }, emptyEvent());
          }}
        >
          {t("admin.sitedesign.news_events_tabs.add_an_event")}
        </Button>
      </div>
      {editing === undefined ? null : (
        <form
          aria-label={
            editing.id === null
              ? t("admin.sitedesign.news_events_tabs.a_new_event")
              : t("admin.sitedesign.news_events_tabs.edit_the_event")
          }
          onSubmit={submit}
        >
          <fieldset className={`${styles.menu} ${records.stack}`}>
            <legend className={records.sectionTitle}>
              {editing.id === null
                ? t("admin.sitedesign.news_events_tabs.a_new_event")
                : t("admin.sitedesign.news_events_tabs.edit_the_event")}
            </legend>
            <TextInput
              autoFocus
              label={t("admin.sitedesign.news_events_tabs.title")}
              value={form.title}
              maxLength={200}
              isRequired
              errors={at("title")}
              onChange={(title) => {
                typed((f) => ({ ...f, title }));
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
                  typed((f) => ({ ...f, start }));
                }}
              />
              <Field
                label={t("admin.sitedesign.news_events_tabs.ends")}
                name="event-ends"
                type="datetime-local"
                value={form.end}
                error={at("endsAt").length === 0 ? undefined : at("endsAt").join(" ")}
                onChange={(end) => {
                  typed((f) => ({ ...f, end }));
                }}
              />
            </div>
            <TextInput
              label={t("admin.sitedesign.news_events_tabs.place_optional")}
              value={form.place}
              maxLength={200}
              errors={at("place")}
              onChange={(place) => {
                typed((f) => ({ ...f, place }));
              }}
            />
            <TextInput
              label={t("admin.sitedesign.news_events_tabs.description_optional")}
              help={t("admin.sitedesign.news_events_tabs.plain_text_leave_a_blank")}
              multiline
              value={form.text}
              errors={at("paragraphs")}
              onChange={(text) => {
                typed((f) => ({ ...f, text }));
              }}
            />
            <Choice
              label={t("admin.sitedesign.news_events_tabs.shown")}
              value={form.state}
              options={STATES}
              onChange={(value) => {
                typed((f) => ({ ...f, state: value === "published" ? "published" : "draft" }));
              }}
            />
            <Problems error={save.error} />
            <div className={records.actions}>
              <Button type="submit" variant="primary" isDisabled={save.isPending}>
                {t("admin.sitedesign.news_events_tabs.save_the_event")}
              </Button>
              <Button
                variant="secondary"
                isDisabled={save.isPending}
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
      <EventCalendar
        events={events.map((e) => ({ id: e.id, ...e.event }))}
        disabled={editing !== undefined}
        onOpen={(id) => {
          const found = events.find((e) => e.id === id);
          if (found !== undefined) edit(found);
        }}
      />
      <h3 className={records.sectionTitle}>{t("events.coming")}</h3>
      {coming.length === 0 ? (
        <p className={records.meta}>
          {t(
            events.length === 0 ? "admin.sitedesign.news_events_tabs.no_events_yet" : "events.none",
          )}
        </p>
      ) : (
        <ul className={news.cards}>{coming.map(card)}</ul>
      )}
      {past.length === 0 ? null : (
        <>
          <div>
            <Button
              variant="secondary"
              expanded={showPast}
              onPress={() => {
                setShowPast(!showPast);
              }}
            >
              {t("events.past", { count: past.length })}
            </Button>
          </div>
          {showPast ? <ul className={news.cards}>{past.map(card)}</ul> : null}
        </>
      )}
      <Problems error={show.error ?? remove.error} />
      <h3 className={records.sectionTitle}>
        {t("admin.sitedesign.news_events_tabs.other_sites_events")}
      </h3>
      <p className={records.meta}>
        {t("admin.sitedesign.news_events_tabs.the_published_coming_events_of")}
      </p>
      {!browsing ? (
        <div className={records.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setBrowsing(true);
            }}
          >
            {t("admin.sitedesign.news_events_tabs.show_other_sites_events")}
          </Button>
        </div>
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
