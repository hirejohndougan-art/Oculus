/**
 * A site's home (T-204f, John's mockup): what needs the person today, what
 * they left half done, a way to start something, and what changed last. It
 * makes no lists of its own: the first part is the bell's (T-202, so what is
 * put off here is snoozed there too), and every part shows only what its own
 * answer from the server allows.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { isActiveNotification, type StaffNotification } from "@oculus/core/notifications";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { ArtifactIcon } from "../icons/ArtifactIcon";
import { artifactIconFor } from "../icons/artifact-icons";
import { useNotifications } from "../notifications/data";
import { useNotificationActions } from "../notifications/useActions";
import { groupsOf, notificationText, timeText } from "../notifications/words";
import { Thumbnail, VIEWABLE, servable, type FileListReply } from "../records/FilesPanel";
import { fileUrl } from "../records/FileViewer";
import { recordPath, shortWhenText, type ListedRecord } from "../records/model";
import { scansKey, type ScanEntry } from "../records/ItemFiles";
import { filesKey, useItems } from "../records/queries";
import panels from "../records/Records.module.css";
import { DraftList, draftsKey } from "../wizard/DraftList";
import { listWizardDrafts } from "../wizard/drafts";
import { t } from "../i18n";
import type { NavEntry } from "./SidebarNav";
import styles from "./HomeScreen.module.css";

/** The most shown of each at once; the rest are a link away. */
const NEEDS = 6;
const DRAFTS = 5;
const RECENT = 4;
const START = 4;

function Needs(props: { readonly siteId: string }) {
  const list = useNotifications();
  const top = useRef<HTMLHeadingElement>(null);
  const { act, busy, done, undo } = useNotificationActions(() => top.current?.focus());
  const here = (list.data?.notifications ?? []).filter(
    (n) => isActiveNotification(n) && (n.siteId === undefined || n.siteId === props.siteId),
  );
  // The urgent ones are in the frame's own notes just above this.
  const active = here.filter((n) => !n.urgent);
  // As the bell orders them: review first, then what is due, then the rest.
  const ordered: StaffNotification[] = groupsOf(active).flatMap((g) => [...g.items]);
  const shown = ordered.slice(0, NEEDS);
  return (
    <section className={styles.needs}>
      <h1 ref={top} tabIndex={-1} className={styles.title}>
        {t("home.needs")}
      </h1>
      <div className={panels.panel}>
        {list.isPending ? (
          <p role="status">{t("common.loading")}</p>
        ) : list.isError ? (
          <Note tone="amber">{problemText(list.error)}</Note>
        ) : shown.length === 0 ? (
          <p>{here.length > 0 ? t("home.nothing_else") : t("home.nothing_needed")}</p>
        ) : (
          <ul className={styles.rows}>
            {shown.map((n) => {
              const text = notificationText(n);
              return (
                <li key={n.key} className={styles.need}>
                  <span className={styles.what}>
                    <Link to={n.link}>{text}</Link>
                    {n.on !== undefined || n.at === null ? null : (
                      <span className={styles.quiet}>{timeText(n.at)}</span>
                    )}
                  </span>
                  <Button
                    variant="link"
                    isDisabled={busy}
                    aria-label={t("home.not_today_one", { what: text })}
                    onPress={() => {
                      void act("snooze", [n], "tomorrow");
                    }}
                  >
                    {t("home.not_today")}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <p role="status" className={styles.done}>
          {done === undefined ? null : (
            <>
              {done.said}{" "}
              {done.undo === undefined ? null : (
                <Button variant="link" isDisabled={busy} onPress={undo}>
                  {t("notifications.undo")}
                </Button>
              )}
            </>
          )}
        </p>
        {ordered.length > shown.length ? (
          <TextLink href="/notifications">{t("home.see_all", { count: ordered.length })}</TextLink>
        ) : null}
      </div>
    </section>
  );
}

/** What the person started and what is still a draft; nothing when there is neither. */
function Unfinished(props: { readonly siteId: string }) {
  const { siteId } = props;
  const wizards = useQuery({
    queryKey: draftsKey(siteId),
    queryFn: () => listWizardDrafts(siteId),
    retry: false,
  });
  const drafts = useItems(siteId, {
    q: "",
    state: "draft",
    type: "",
    sort: "updated",
    after: undefined,
  });
  const forms = wizards.data?.drafts ?? [];
  const records = (drafts.data?.records ?? []).slice(0, DRAFTS);
  if (forms.length === 0 && records.length === 0) return null;
  return (
    <section className={panels.panel} aria-labelledby="home-unfinished">
      <h2 id="home-unfinished" className={panels.sectionTitle}>
        {t("home.unfinished")}
      </h2>
      {forms.length === 0 ? null : (
        <DraftList label={t("home.forms")} drafts={forms.map((d) => ({ ...d, siteId }))} />
      )}
      {records.length === 0 ? null : (
        <>
          <h3 id="home-drafts" className={styles.small}>
            {t("home.drafts")}
          </h3>
          <ul className={styles.rows} aria-labelledby="home-drafts">
            {records.map((r) => (
              <li key={r.recordId}>
                <RecordLink siteId={siteId} record={r} />{" "}
                <span className={styles.quiet}>{shortWhenText(r.updatedAt)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function RecordLink(props: { readonly siteId: string; readonly record: ListedRecord }) {
  const href = recordPath(props.siteId, props.record.recordId);
  return href === undefined ? (
    <>{props.record.title}</>
  ) : (
    <Link to={href}>{props.record.title}</Link>
  );
}

/** A record's first picture, its own or its first scan's; its kind's drawing when it has none. */
function RecordPicture(props: {
  readonly siteId: string;
  readonly record: ListedRecord;
  /** Its turn: the server makes one preview at a time. */
  readonly ask: boolean;
  readonly onSettled: () => void;
}) {
  const { siteId, record, ask, onSettled } = props;
  const own = record.kind === "digital_asset";
  const pictured = own || record.kind === "object" || record.kind === "archival_unit";
  const scans = useQuery({
    queryKey: scansKey(record.recordId),
    queryFn: () =>
      api<{ scans: ScanEntry[] }>(`/api/records/${encodeURIComponent(record.recordId)}/scans`, {
        site: siteId,
      }),
    enabled: ask && pictured && !own,
    retry: false,
  });
  const scan = own ? record.recordId : scans.data?.scans[0]?.id;
  const files = useQuery({
    queryKey: filesKey(scan ?? record.recordId),
    queryFn: () =>
      api<FileListReply>(`/api/records/${encodeURIComponent(scan ?? "")}/files`, { site: siteId }),
    enabled: ask && scan !== undefined,
    retry: false,
  });
  const file = files.data?.files.find((f) => VIEWABLE.has(f.mediaType) && servable(f))?.id;
  const none =
    !pictured ||
    scans.isError ||
    files.isError ||
    (scans.isSuccess && scan === undefined) ||
    (files.isSuccess && file === undefined);
  useEffect(() => {
    if (ask && none) onSettled();
  }, [ask, none, onSettled]);
  return (
    <span className={styles.picture} aria-hidden="true">
      {file === undefined || scan === undefined ? (
        <ArtifactIcon id={artifactIconFor(record.recordTypeKey ?? record.kind)} size={56} />
      ) : (
        <Thumbnail
          url={`${fileUrl(scan, file, "thumbnail")}?size=medium`}
          label=""
          onSettled={onSettled}
        />
      )}
    </span>
  );
}

function Recent(props: { readonly siteId: string }) {
  const { siteId } = props;
  const items = useItems(siteId, {
    q: "",
    state: "",
    type: "",
    sort: "updated",
    after: undefined,
  });
  const [settled, setSettled] = useState<readonly string[]>([]);
  const records = (items.data?.records ?? []).slice(0, RECENT);
  const turn = records.findIndex((r) => !settled.includes(r.recordId));
  const next = records[turn]?.recordId;
  const [settle] = useState(() => (id: string) => {
    setSettled((was) => (was.includes(id) ? was : [...was, id]));
  });
  return (
    <section className={styles.recent} aria-labelledby="home-recent">
      <h2 id="home-recent" className={panels.sectionTitle}>
        {t("home.recent")}
      </h2>
      {items.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : items.isError ? (
        <Note tone="amber">{problemText(items.error)}</Note>
      ) : records.length === 0 ? (
        <p>{t("admin.records.item_list.this_site_has_no_records")}</p>
      ) : (
        <ul className={styles.recentList}>
          {records.map((r) => (
            <li key={r.recordId} className={styles.recentItem}>
              <PictureInTurn
                siteId={siteId}
                record={r}
                ask={r.recordId === next || settled.includes(r.recordId)}
                settle={settle}
              />
              <span className={styles.what}>
                <RecordLink siteId={siteId} record={r} />
                <span className={styles.quiet}>
                  {t("home.changed", { when: shortWhenText(r.updatedAt) })}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <TextLink href={`/sites/${siteId}`}>{t("home.all_items")}</TextLink>
    </section>
  );
}

function PictureInTurn(props: {
  readonly siteId: string;
  readonly record: ListedRecord;
  readonly ask: boolean;
  readonly settle: (id: string) => void;
}) {
  const { settle } = props;
  const id = props.record.recordId;
  const [onSettled] = useState(() => () => {
    settle(id);
  });
  return (
    <RecordPicture
      siteId={props.siteId}
      record={props.record}
      ask={props.ask}
      onSettled={onSettled}
    />
  );
}

export function HomeScreen(props: {
  readonly siteId: string;
  /** What the Add menu offers this person, in its order. */
  readonly start: readonly NavEntry[];
}) {
  const start = props.start.slice(0, START);
  return (
    <div className={styles.home}>
      <div className={styles.main}>
        <Needs siteId={props.siteId} />
        <Unfinished siteId={props.siteId} />
        {start.length === 0 ? null : (
          <section aria-labelledby="home-start">
            <h2 id="home-start" className={panels.sectionTitle}>
              {t("home.start")}
            </h2>
            <ul className={styles.start}>
              {start.map((link) => (
                <li key={link.to}>
                  <Link className={styles.startLink} to={link.to}>
                    <ArtifactIcon id={link.icon} size={40} />
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <Recent siteId={props.siteId} />
    </div>
  );
}
