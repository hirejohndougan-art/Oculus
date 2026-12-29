/**
 * An exhibit's pages (T-207d): its main page, then the others in the order
 * they are read. A new page is made in it, or one the site has is put in it;
 * either gets a link in the exhibit's menu. One taken out leaves its menus
 * in the same save, and stays a page of the site unless it is deleted too.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { ConfirmPanel, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { EMPTY_BUILT } from "../builder/pages";
import { ArrangeList } from "./ArrangeList";
import { useCopies } from "./copies";
import { Saving, type ExhibitWork } from "./exhibitWork";
import { slugOf, withExhibitPage, withoutExhibitPages, type Exhibit } from "./exhibits";
import { reasonsAt } from "./links";
import { ShowMore } from "./PageList";
import { SCREENFUL, usePartNames, type ListedPart } from "./pageLists";
import { PartPicker, type FreshPart } from "./PartPicker";
import styles from "./SiteDesign.module.css";
import { MAX_PAGE_TITLE, type SitePage } from "./types";

const stateOf = (p: ListedPart) => (p.waiting ? "draft" : p.live ? "live" : "unpublished");

export function ExhibitPages(props: {
  readonly work: ExhibitWork;
  /** Counts the times the exhibit was read again: what was typed over the old one goes. */
  readonly loaded: number;
}) {
  // Kept while the list below starts again with the copy in it, so what it says stays.
  const copies = useCopies(props.work.siteId, "pages", props.work.reload);
  return <Pages key={props.loaded} work={props.work} copies={copies} />;
}

function Pages(props: {
  readonly work: ExhibitWork;
  readonly copies: ReturnType<typeof useCopies>;
}) {
  const { copies } = props;
  const { siteId, exhibitOnly, save, reload } = props.work;
  const [exhibit, setExhibit] = useState(props.work.exhibit);
  /** Made here and not saved yet. */
  const [fresh, setFresh] = useState<readonly SitePage[]>([]);
  /** Taken out here, by ID, and whether each is deleted too. */
  const [out, setOut] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState<FreshPart>();
  /** The names of those put in here, which the lists may not have read yet. */
  const [put, setPut] = useState<ReadonlyMap<string, string>>(new Map());
  /** The one Remove was pressed on, until it is answered (S-3180). */
  const [asking, setAsking] = useState<{ readonly id: string; readonly deleted: boolean }>();
  const [room, setRoom] = useState(SCREENFUL);
  const [saved, setSaved] = useState(false);
  const { coverPageId, pageIds } = exhibit;
  const shown = pageIds.slice(0, room);
  const named = usePartNames(siteId, [coverPageId, ...shown, ...out.keys()]);
  const cover = named.names.get(coverPageId);
  const nameOf = (id: string): string =>
    fresh.find((p) => p.id === id)?.title ??
    named.names.get(id)?.name ??
    put.get(id) ??
    (named.loaded ? t("admin.sitedesign.exhibits_tab.a_page_that_is_gone") : "…");

  const change = (next: Exhibit) => {
    setSaved(false);
    setExhibit(next);
  };
  const sending = useMutation({
    mutationFn: async () => {
      const remove = [...out].flatMap(([id, deleted]) => (deleted ? [id] : []));
      await save(exhibit, {
        ...(fresh.length === 0 ? {} : { pages: fresh }),
        ...(remove.length === 0 ? {} : { remove }),
        versions: Object.fromEntries([
          ...fresh.map((p) => [p.id, 0] as const),
          ...remove.map((id) => [id, named.names.get(id)?.version ?? 0] as const),
        ]),
      });
      return { fresh, out };
    },
    onSuccess: (sent) => {
      // What was added or taken out while it was being saved still waits (S-1456).
      setFresh((old) => old.filter((p) => !sent.fresh.includes(p)));
      setOut((old) => new Map([...old].filter(([id, deleted]) => sent.out.get(id) !== deleted)));
      setSaved(true);
    },
  });
  /** A copy is made of what is saved, and what is typed here would be lost with the reading of it. */
  const placed = (e: Exhibit) => [e.coverPageId, ...e.pageIds].join(" ");
  const unsaved =
    placed(exhibit) !== placed(props.work.exhibit) || fresh.length > 0 || out.size > 0;
  const why = (key: "coverPageId" | "pageIds", ...rest: number[]) =>
    reasonsAt(sending.error, ["pages", "exhibits", 0, key, ...rest]);

  function addNew() {
    const words = title.trim();
    if (words === "") return;
    const id = crypto.randomUUID();
    const taken = new Set([
      ...fresh.map((p) => p.address),
      ...[...named.names.values()].map((p) => p.address),
    ]);
    // Under its main page, where the server would put it: two of one name get a number.
    const base = `${cover?.address ?? "/exhibits"}/${slugOf(words) || "page"}`.slice(0, 95);
    let address = base.replace(/-+$/, "");
    for (let n = 2; taken.has(address); n += 1) address = `${base}-${String(n)}`;
    setFresh([...fresh, { id, title: words, address, blocks: [], blueprint: EMPTY_BUILT }]);
    change(withExhibitPage(exhibit, { id, title: words }));
    setRoom((old) => Math.max(old, pageIds.length + 1));
    setTitle("");
  }

  function takeOut(id: string, deleted: boolean) {
    setAsking(undefined);
    change(withoutExhibitPages(exhibit, new Set([id])));
    // One never saved just goes.
    if (fresh.some((p) => p.id === id)) setFresh(fresh.filter((p) => p.id !== id));
    else setOut(new Map([...out, [id, deleted]]));
  }

  /** "Remove it?", and whether the page is deleted as well. */
  const question = (id: string) => {
    if (asking?.id !== id) return undefined;
    const name = nameOf(id);
    const unsavedPage = fresh.some((p) => p.id === id);
    // Kept, it would be a page of the site's own: a site manager's to add (T-207f).
    const deleted = !unsavedPage && (exhibitOnly || asking.deleted);
    return (
      <ConfirmPanel
        isOpen
        danger
        title={t(deleted ? "page_list.delete_sure" : "exhibit.pages.remove_sure", { name })}
        confirmLabel={t(deleted ? "page_list.delete_yes" : "exhibit.pages.remove_yes")}
        onConfirm={() => {
          takeOut(id, deleted);
        }}
        onCancel={() => {
          setAsking(undefined);
        }}
      >
        <p>
          {t(
            unsavedPage
              ? "exhibit.pages.never_saved"
              : deleted
                ? "exhibit.pages.deleted"
                : "exhibit.pages.comes_out",
            { name },
          )}
        </p>
        {unsavedPage || exhibitOnly ? null : (
          <CheckboxField
            isSelected={asking.deleted}
            onChange={(next) => {
              setAsking({ id, deleted: next });
            }}
          >
            <CheckboxButton className={settings.check}>
              <span className={settings.box} aria-hidden="true" />
              {t("exhibit.pages.delete_too")}
            </CheckboxButton>
          </CheckboxField>
        )}
      </ConfirmPanel>
    );
  };

  const link = (id: string) =>
    fresh.some((p) => p.id === id) ? (
      <span className={records.meta}>{t("exhibit.pages.new")}</span>
    ) : (
      <span className={records.meta}>
        {named.names.get(id)?.address}{" "}
        <TextLink href={`/sites/${siteId}/design/pages/${id}/builder`}>
          {t("exhibit.pages.edit", { name: nameOf(id) })}
        </TextLink>
      </span>
    );
  const pill = (id: string) => {
    const part = named.names.get(id);
    if (part === undefined) return null;
    const state = stateOf(part);
    return (
      <>
        {" "}
        <span className={`${records.pill} ${state === "live" ? records.green : records.amber}`}>
          {t(`page_list.state.${state}`)}
        </span>
      </>
    );
  };

  return (
    <form
      className={records.panel}
      aria-labelledby="exhibit-pages"
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        setSaved(false);
        sending.mutate();
      }}
    >
      <h2 id="exhibit-pages" className={records.sectionTitle}>
        {t("exhibit.tab.pages")}
      </h2>
      <p className={records.meta}>{t("exhibit.pages.help")}</p>
      <h3 className={records.sectionTitle}>{t("exhibit.pages.main")}</h3>
      <p>
        <strong>{nameOf(coverPageId)}</strong> {link(coverPageId)}
        {pill(coverPageId)}
      </p>
      <h3 className={records.sectionTitle}>{t("exhibit.pages.others")}</h3>
      {pageIds.length === 0 ? (
        <p className={records.meta}>{t("admin.sitedesign.exhibits_tab.no_pages_yet")}</p>
      ) : (
        <ArrangeList
          label={t("exhibit.pages.others")}
          items={shown.map((id, n) => ({
            id,
            name: nameOf(id),
            // One not saved yet can't be copied.
            beside: fresh.some((p) => p.id === id)
              ? undefined
              : copies.button({ id, name: nameOf(id) }, unsaved),
            below: question(id),
            more: (
              <>
                {" "}
                {link(id)}
                {pill(id)}
                {why("pageIds", n).map((reason) => (
                  <Note key={reason} tone="amber">
                    {reason}
                  </Note>
                ))}
              </>
            ),
          }))}
          onMove={(from, to) => {
            const next = [...pageIds];
            next.splice(to, 0, ...next.splice(from, 1));
            change({ ...exhibit, pageIds: next });
          }}
          asksFirst
          onRemove={(id) => {
            setAsking({ id, deleted: false });
          }}
        />
      )}
      {pageIds.length === 0
        ? why("pageIds").map((reason) => (
            <Note key={reason} tone="amber">
              {reason}
            </Note>
          ))
        : null}
      <ShowMore
        list={{
          parts: shown,
          total: pageIds.length,
          more: pageIds.length > room,
          loadingMore: false,
          showMore: () => {
            setRoom(room + SCREENFUL);
          },
        }}
      />
      {[...out].map(([id, deleted]) => (
        <div key={id} className={styles.menuRow} role="group" aria-label={nameOf(id)}>
          <p role="status">
            {t(deleted ? "exhibit.pages.deleted" : "exhibit.pages.comes_out", {
              name: nameOf(id),
            })}
          </p>
          {/* Deleting was asked about above; here it can only be taken back. */}
          {exhibitOnly || !deleted ? null : (
            <CheckboxField
              isSelected
              onChange={(next) => {
                setSaved(false);
                setOut(new Map([...out, [id, next]]));
              }}
            >
              <CheckboxButton className={settings.check}>
                <span className={settings.box} aria-hidden="true" />
                {t("exhibit.pages.delete_too")}
              </CheckboxButton>
            </CheckboxField>
          )}
        </div>
      ))}
      {copies.said}
      <div className={settings.row}>
        <TextInput
          label={t("exhibit.pages.new_title")}
          value={title}
          maxLength={MAX_PAGE_TITLE}
          onChange={setTitle}
        />
        <Button variant="secondary" isDisabled={title.trim() === ""} onPress={addNew}>
          {t("exhibit.pages.add_new")}
        </Button>
      </div>
      {exhibitOnly ? null : (
        <div className={settings.row}>
          <PartPicker
            siteId={siteId}
            kind="page"
            label={t("exhibit.pages.existing")}
            value={adding?.id ?? ""}
            without={[coverPageId, ...pageIds]}
            onChange={(_id, part) => {
              setAdding(part);
            }}
          />
          <Button
            variant="secondary"
            isDisabled={adding === undefined}
            onPress={() => {
              if (adding === undefined) return;
              const { id, name } = adding;
              setAdding(undefined);
              if (id === coverPageId || pageIds.includes(id)) return;
              setPut(new Map([...put, [id, name]]));
              change(withExhibitPage(exhibit, { id, title: name }));
              setOut(new Map([...out].filter(([one]) => one !== id)));
              setRoom((old) => Math.max(old, pageIds.length + 1));
            }}
          >
            {t("exhibit.pages.add_existing")}
          </Button>
        </div>
      )}
      {exhibitOnly ? null : (
        <PartPicker
          siteId={siteId}
          kind="page"
          label={t("exhibit.pages.change_main")}
          help={t("exhibit.pages.change_main_help")}
          value={coverPageId}
          gone={t("admin.sitedesign.exhibits_tab.a_page_that_is_gone")}
          errors={why("coverPageId")}
          onChange={(id, part) => {
            if (id === coverPageId) return;
            if (part !== undefined) setPut(new Map([...put, [id, part.name]]));
            // The old one stays in it: in the place of the new one, or first.
            const at = pageIds.indexOf(id);
            const next = at < 0 ? [coverPageId, ...pageIds] : pageIds.with(at, coverPageId);
            change({ ...exhibit, coverPageId: id, pageIds: next });
          }}
        />
      )}
      <Saving
        error={sending.error}
        saved={saved && !unsaved}
        busy={sending.isPending}
        reload={reload}
        words={t("exhibit.pages.save")}
      />
    </form>
  );
}
