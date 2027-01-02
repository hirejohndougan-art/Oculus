/**
 * The site's exhibits (T-088i2, D-175; T-207d; laid out anew by S-2940;
 * John, 2026-12-27): On the site, Drafts, Past exhibits and Trash, each
 * listed a screenful at a time and searched on the server (T-208c, D-1032).
 * One is opened in the builder (S-3240), and made by the steps of
 * ExhibitWizard.tsx.
 *
 * Moving one between them, and what is asked first, is in ExhibitMoves.tsx;
 * several at once, and emptying the Trash, in ExhibitsTogether.tsx.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { api, problemText } from "../api";
import { Pictures } from "../builder/blueprint/adapter/pictures";
import { Button, Note, TextLink } from "../components/ui";
import { newTab } from "../frame/openPublic";
import { useMe } from "../frame/useMe";
import { publicHomeAddress } from "../frame/ViewPublicSite";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import { useCopies } from "./copies";
import { ExhibitBar } from "./ExhibitBar";
import { dayOfMoment, momentInWords, onView } from "./exhibitDays";
import { AskMove, AskPublish, useMove, type Move } from "./ExhibitMoves";
import styles from "./ExhibitsTab.module.css";
import { PickOne, Together } from "./ExhibitsTogether";
import { ShowMore } from "./PageList";
import {
  usePagesSummary,
  usePartList,
  useSettled,
  type ExhibitPlace,
  type ListedPart,
} from "./pageLists";
import design from "./SiteDesign.module.css";

const PLACES = ["site", "drafts", "past", "trash"] as const satisfies readonly ExhibitPlace[];
const DAY_MS = 86_400_000;

/** The page's name, with "Create exhibit" across from it. */
export function ExhibitsHeading(props: { readonly siteId: string; readonly siteName: string }) {
  return (
    <div className={styles.top}>
      <h1 className={records.pageTitle}>{t("exhibits.of_site", { site: props.siteName })}</h1>
      <Link className={styles.create} to={`/sites/${props.siteId}/design/exhibits/new`}>
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
        >
          <path d="M12 4v16M4 12h16" />
        </svg>
        {t("exhibits.create")}
      </Link>
    </div>
  );
}

export function ExhibitsTab(props: { readonly siteId: string }) {
  const { siteId } = props;
  const [asked, setAsked] = useSearchParams();
  const place = PLACES.find((p) => p === asked.get("show")) ?? "site";
  const [find, setFind] = useState("");
  const settled = useSettled(find.trim());
  const summary = usePagesSummary(siteId);
  const counts = summary.data?.places;
  return (
    <>
      <nav aria-label={t("exhibits.places")}>
        <ul className={design.designTabs}>
          {PLACES.map((one) => (
            <li key={one}>
              <Link
                className={design.designTab}
                aria-current={one === place ? "page" : undefined}
                to={one === "site" ? "?" : `?show=${one}`}
              >
                {counts === undefined
                  ? t(`exhibits.place.${one}`)
                  : t("exhibits.place_count", {
                      name: t(`exhibits.place.${one}`),
                      count: counts[one],
                    })}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <p>{t(`exhibits.place_note.${place}`)}</p>
      {(counts?.[place] ?? 0) === 0 && find === "" ? null : (
        <TextInput
          label={t("exhibits.find")}
          help={t("exhibits.find_hint")}
          value={find}
          onChange={setFind}
        />
      )}
      <Rows
        key={place}
        siteId={siteId}
        place={place}
        count={counts?.[place] ?? 0}
        find={settled}
        onMoved={(to) => {
          setAsked(to === "site" ? {} : { show: to });
        }}
      />
      {place === "site" ? <Leaving siteId={siteId} /> : null}
    </>
  );
}

/** What a line says under the exhibit's name. */
function aboutOf(part: ListedPart, place: ExhibitPlace): string {
  const pages = t("exhibits.page_count", { count: part.pages ?? 0 });
  if (place === "site") return t("exhibits.about.site", { pages, days: onView(part) });
  if (place === "drafts")
    return t("exhibits.about.drafts", { when: momentInWords(part.changedAt), pages });
  const at = part.away === undefined ? "" : dayOfMoment(part.away.at);
  if (place === "past") {
    return part.opensOn === undefined && part.closesOn === undefined
      ? t("exhibits.about.past", { day: at, pages })
      : t("exhibits.about.past_days", { days: onView(part), pages });
  }
  const { eraseAt } = part.away ?? {};
  if (eraseAt === undefined) return "";
  const left = Math.ceil((new Date(eraseAt).getTime() - Date.now()) / DAY_MS);
  return left <= 0
    ? t("exhibits.about.trash_due", { day: at })
    : t("exhibits.about.trash", { day: at, last: dayOfMoment(eraseAt), count: left });
}

function Rows(props: {
  readonly siteId: string;
  readonly place: ExhibitPlace;
  /** How many are here, found or not. */
  readonly count: number;
  readonly find: string;
  readonly onMoved: (to: ExhibitPlace) => void;
}) {
  const { siteId, place, find } = props;
  const list = usePartList(siteId, {
    kind: "exhibit",
    place,
    // The last put away, or worked on, first; those on the site as visitors see them.
    ...(place === "site" ? {} : { sort: "changed" as const }),
    ...(find === "" ? {} : { find }),
  });
  const [asking, setAsking] = useState<{ readonly id: string; readonly move: Move }>();
  const [said, setSaid] = useState<string>();
  /** Those ticked, to be moved together (S-3230). */
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const go = useNavigate();
  // A copied exhibit opens, as a new one does (T-207n).
  const copies = useCopies(siteId, "exhibits", (copy) =>
    go(`/sites/${siteId}/design/exhibits/${copy.id}`),
  );
  const back = useMove(siteId, () => undefined);
  const look = useLookThrough(siteId);
  const pictures = usePictures(siteId, list.parts);

  if (!list.loaded) {
    return list.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(list.error)}
      </Note>
    );
  }
  const ask = (part: ListedPart, move: Move, words: string, name: string) => (
    <Button
      variant="secondary"
      aria-label={name}
      expanded={asking?.id === part.id && asking.move === move}
      onPress={() => {
        setSaid(undefined);
        setAsking({ id: part.id, move });
      }}
    >
      {words}
    </Button>
  );
  const open = (part: ListedPart) => (
    <Button
      variant="secondary"
      aria-label={t(place === "drafts" ? "exhibits.keep_building_name" : "exhibits.edit_name", {
        name: part.name,
      })}
      onPress={() => {
        // One still being made opens at the step it was left at (S-2950).
        const step =
          place === "drafts" && part.setup !== undefined ? `/setup/${String(part.setup)}` : "";
        void go(`/sites/${siteId}/design/exhibits/${part.id}${step}`);
      }}
    >
      {t(place === "drafts" ? "exhibits.keep_building" : "exhibits.edit")}
    </Button>
  );
  const remove = (part: ListedPart) =>
    ask(part, "trash", t("exhibits.delete"), t("exhibits.delete_name", { name: part.name }));
  const buttons = (part: ListedPart) => {
    const { name } = part;
    switch (place) {
      case "site":
        return (
          <>
            {open(part)}
            {copies.button(part)}
            {ask(part, "past", t("exhibits.to_past"), t("exhibits.to_past_name", { name }))}
            {remove(part)}
          </>
        );
      case "drafts":
        return (
          <>
            {open(part)}
            {ask(part, "publish", t("exhibits.publish"), t("exhibits.publish_name", { name }))}
            {copies.button(part)}
            {remove(part)}
          </>
        );
      case "past":
        return (
          <>
            {look.button(part)}
            {open(part)}
            {copies.button(part)}
            {ask(part, "put-back", t("exhibits.back"), t("exhibits.back_name", { name }))}
            {remove(part)}
          </>
        );
      case "trash":
        return (
          <>
            <Button
              variant="secondary"
              aria-label={t("exhibits.out_of_trash_name", { name })}
              isDisabled={back.isPending}
              onPress={() => {
                setAsking(undefined);
                back.mutate(
                  { id: part.id, move: "put-back" },
                  {
                    onSuccess: () => {
                      setSaid(t("exhibits.said.out_of_trash", { name }));
                    },
                  },
                );
              }}
            >
              {t("exhibits.out_of_trash")}
            </Button>
            {ask(part, "erase", t("exhibits.erase"), t("exhibits.erase_name", { name }))}
          </>
        );
    }
  };
  return (
    <section aria-label={t(`exhibits.place.${place}`)}>
      <div aria-live="polite">{said === undefined ? null : <Note tone="green">{said}</Note>}</div>
      {/* After a move the list is read again; refused, it would still show what has gone. */}
      {list.error === null ? null : (
        <Note tone="amber" alert>
          {t("exhibits.list_old", { problem: problemText(list.error) })}
        </Note>
      )}
      <Together
        siteId={siteId}
        place={place}
        count={props.count}
        shown={list.parts}
        picked={picked}
        onPick={setPicked}
        onStart={() => {
          setSaid(undefined);
          setAsking(undefined);
        }}
      />
      {list.parts.length === 0 ? (
        <p role="status" className={records.meta}>
          {t(find === "" ? `exhibits.place_empty.${place}` : "exhibits.none_found")}
        </p>
      ) : (
        <ul className={styles.rows}>
          {list.parts.map((part) => (
            <li key={part.id}>
              <div className={styles.row}>
                <PickOne
                  name={part.name}
                  picked={picked.has(part.id)}
                  onChange={(on) => {
                    const next = new Set(picked);
                    if (on) next.add(part.id);
                    else next.delete(part.id);
                    setPicked(next);
                  }}
                />
                <div className={styles.photo}>
                  {pictures(part) === "" ? null : <img src={pictures(part)} alt="" />}
                </div>
                <div className={styles.words}>
                  <h2 className={styles.name}>
                    {place === "trash" ? (
                      part.name
                    ) : (
                      <TextLink href={`/sites/${siteId}/design/exhibits/${part.id}`}>
                        {part.name}
                      </TextLink>
                    )}
                  </h2>
                  <p className={styles.about}>{aboutOf(part, place)}</p>
                  {place === "site" && part.unpublished === true ? (
                    <span className={`${records.pill} ${records.amber}`}>
                      {t("exhibits.changes_waiting")}
                    </span>
                  ) : null}
                </div>
                <div className={styles.buttons}>{buttons(part)}</div>
              </div>
              {asking?.id === part.id && asking.move === "publish" ? (
                <AskPublish
                  siteId={siteId}
                  part={part}
                  onDone={(done) => {
                    if (done) setSaid(saidOf("publish", part.name));
                    setAsking(undefined);
                  }}
                />
              ) : asking?.id === part.id ? (
                <AskMove
                  key={asking.move}
                  siteId={siteId}
                  part={part}
                  move={asking.move}
                  onDone={(done) => {
                    if (done) setSaid(saidOf(asking.move, part.name));
                    setAsking(undefined);
                  }}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {copies.said}
      <Problems error={back.error ?? look.error} />
      <ShowMore list={list} />
    </section>
  );
}

function saidOf(move: Move, name: string): string {
  if (move === "publish") return t("exhibits.said.published", { name });
  if (move === "past") return t("exhibits.said.past", { name });
  if (move === "trash") return t("exhibits.said.trash", { name });
  return move === "erase" ? t("exhibits.said.erased", { name }) : t("exhibits.said.back", { name });
}

/** Those the draft takes off that visitors still see: each comes off once it is published (T-207b). */
function Leaving(props: { readonly siteId: string }) {
  const { siteId } = props;
  const leaving = usePartList(siteId, { kind: "exhibit", state: "changed" }).parts.filter(
    (p) => p.removed,
  );
  if (leaving.length === 0) return null;
  return (
    <section className={records.panel} aria-labelledby="exhibits-leaving">
      <h2 id="exhibits-leaving" className={records.sectionTitle}>
        {t("exhibit.coming_off")}
      </h2>
      {leaving.map((e) => (
        <div key={e.id} role="group" aria-label={e.name}>
          <p>
            <strong>{e.name}</strong>
          </p>
          <ExhibitBar siteId={siteId} exhibitId={e.id} onGone={() => undefined} />
        </div>
      ))}
    </section>
  );
}

/** Where each one's picture is, "" while it has none or isn't known yet. */
function usePictures(siteId: string, parts: readonly ListedPart[]): (part: ListedPart) => string {
  const pictures = useMemo(() => new Pictures(siteId, true), [siteId]);
  const [, setKnown] = useState(0);
  const wanted = JSON.stringify(parts.flatMap((p) => p.picture ?? []));
  useEffect(() => {
    let here = true;
    void pictures.know(JSON.parse(wanted)).then(() => {
      if (here) setKnown((n) => n + 1);
    });
    return () => {
      here = false;
    };
  }, [pictures, wanted]);
  return ({ picture }) =>
    picture?.recordId !== undefined
      ? pictures.url({ recordId: picture.recordId })
      : picture?.mediaId !== undefined
        ? pictures.url({ mediaId: picture.mediaId })
        : "";
}

/**
 * "Look through it": a past exhibit as visitors saw it, in a new tab, by a
 * preview link made for a day (T-207l). Where the site has no address of its
 * own there is no such page, so the exhibit's workspace opens instead.
 */
function useLookThrough(siteId: string) {
  const me = useMe();
  const go = useNavigate();
  const [error, setError] = useState<unknown>(null);
  const home = publicHomeAddress(me.data?.sites.find((s) => s.siteId === siteId)?.publicOrigin);
  const look = async (part: ListedPart) => {
    setError(null);
    if (home === undefined) {
      await go(`/sites/${siteId}/design/exhibits/${part.id}/pages`);
      return;
    }
    // Opened at the press, so the browser allows it.
    const tab = newTab();
    try {
      const { path } = await api<{ path: string }>(
        `/api/sites/${encodeURIComponent(siteId)}/exhibits/${encodeURIComponent(part.id)}/preview`,
        { body: { days: 1 } },
      );
      const address = `${home.replace(/\/$/, "")}${path}`;
      if (tab === undefined) window.location.assign(address);
      else tab.location.replace(address);
    } catch (failed) {
      tab?.close();
      setError(failed);
    }
  };
  return {
    error,
    button: (part: ListedPart) => (
      <Button
        variant="secondary"
        aria-label={t("exhibits.look_name", { name: part.name })}
        onPress={() => void look(part)}
      >
        {t("exhibits.look")}
      </Button>
    ),
  };
}
