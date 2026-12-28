/**
 * "Create exhibit": five steps for the basic setup, then the builder
 * (S-2950; John, 2026-12-27). Name, Opening page, First story page, Header,
 * Dates. The first step makes the exhibit, as a draft; from then on each
 * step saves by itself, and "Save and finish later" is on every one: the
 * exhibit waits in Drafts, and "Keep building" there comes back to the step
 * it was left at (the exhibit's own `setup`).
 *
 * Nothing is chosen for anyone: the header starts as a plain color with no
 * picture. What someone has already written in the builder is never replaced
 * (exhibitSetup.ts). The server checks everything.
 */
import { useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  EXHIBIT_LAYOUTS,
  STARTING_HEADER,
  firstPageTitle,
  slugOf,
  startingFirstPage,
  startingMainPage,
  startingMenu,
  type ExhibitLayout,
} from "@oculus/core/blueprint";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { ChoosePicture, usePictureAddress } from "./ChoosePicture";
import { useExhibit } from "./ExhibitBar";
import { CardExample, HeaderExample, LayoutPicture, PageExample } from "./ExhibitExamples";
import {
  headerChoiceOf,
  introductionOf,
  layoutOf,
  withHeader,
  withIntroduction,
  withLayout,
  withOpeningPicture,
  type HeaderChoice,
} from "./exhibitSetup";
import styles from "./ExhibitWizard.module.css";
import { dayInWords } from "./exhibitDays";
import { MAX_EXHIBIT_SUMMARY, without, type CardPhoto, type Exhibit } from "./exhibits";
import { OnView } from "./OnView";
import { readPart, savePages, sitePagesKey } from "./pageLists";
import { SavedLine } from "./SavedLine";
import { SaveProblems } from "./SaveProblems";
import { freeAddress, startingWords } from "./startingWords";
import { MAX_PAGE_TITLE, type SitePage } from "./types";
import { useSavesItself } from "./useSavesItself";

const STEPS = [1, 2, 3, 4, 5] as const;
type Step = (typeof STEPS)[number];
const STEP_NAMES = {
  1: "wizard.exhibit.step_name",
  2: "wizard.exhibit.step_opening",
  3: "wizard.exhibit.step_first",
  4: "wizard.exhibit.step_header",
  5: "wizard.exhibit.step_dates",
} as const;

/** The exhibit as it is saved, with its opening page and its first story page. */
interface Docs {
  readonly exhibit: Exhibit;
  readonly main: SitePage;
  readonly first: SitePage | undefined;
  readonly versions: Readonly<Record<string, number>>;
}

/** What the steps ask for. */
interface Row {
  readonly title: string;
  readonly summary: string;
  readonly photo: CardPhoto | undefined;
  readonly intro: string;
  readonly layout: ExhibitLayout;
  readonly header: HeaderChoice;
  readonly dated: boolean;
  readonly opensOn: string;
  readonly closesOn: string;
}

const EMPTY: Row = {
  title: "",
  summary: "",
  photo: undefined,
  intro: "",
  layout: "plain",
  header: { color: undefined, photo: undefined },
  dated: false,
  opensOn: "",
  closesOn: "",
};

const at = (siteId: string) => `/sites/${siteId}/design/exhibits`;

async function readDocs(siteId: string, id: string): Promise<Docs> {
  const exhibit = await readPart<Exhibit>(siteId, id);
  const { coverPageId, pageIds } = exhibit.document;
  const [main, first] = await Promise.all([
    readPart<SitePage>(siteId, coverPageId),
    pageIds[0] === undefined ? undefined : readPart<SitePage>(siteId, pageIds[0]),
  ]);
  return {
    exhibit: exhibit.document,
    main: main.document,
    first: first?.document,
    versions: Object.fromEntries(
      [exhibit, main, ...(first === undefined ? [] : [first])].map((p) => [p.id, p.version]),
    ),
  };
}

function rowOf({ exhibit, main, first }: Docs): Row {
  const said = startingWords();
  return {
    title: exhibit.title,
    summary: exhibit.summary ?? "",
    photo: exhibit.card?.photos?.[0],
    intro: introductionOf(main, said) ?? "",
    layout: (first === undefined ? undefined : layoutOf(first, said)) ?? "plain",
    header: headerChoiceOf(exhibit),
    dated: exhibit.opensOn !== undefined || exhibit.closesOn !== undefined,
    opensOn: exhibit.opensOn ?? "",
    closesOn: exhibit.closesOn ?? "",
  };
}

/** What was saved with what was typed over it; only the parts that differ are sent. */
function next(docs: Docs, row: Row, setup: Step | undefined, plainHeader: boolean): Docs {
  const said = startingWords();
  const was = rowOf(docs);
  const title = row.title.trim();
  const summary = row.summary.trim();
  let exhibit: Exhibit = {
    ...without(docs.exhibit, "summary", "opensOn", "closesOn", "setup"),
    title,
    ...(summary === "" ? {} : { summary }),
    ...(row.dated && row.opensOn !== "" ? { opensOn: row.opensOn } : {}),
    ...(row.dated && row.closesOn !== "" ? { closesOn: row.closesOn } : {}),
    ...(setup === undefined ? {} : { setup }),
  };
  let main = docs.main;
  // The opening page is called what the exhibit is, until someone calls it something else.
  if (main.title === docs.exhibit.title) main = { ...main, title };
  if (row.intro !== was.intro) main = withIntroduction(main, row.intro.trim(), said);
  if (JSON.stringify(row.photo) !== JSON.stringify(was.photo)) {
    main = withOpeningPicture(main, row.photo);
    const card = {
      ...exhibit.card,
      photos: [
        ...(row.photo === undefined ? [] : [row.photo]),
        ...(exhibit.card?.photos ?? []).slice(1),
      ],
    };
    exhibit = {
      ...without(exhibit, "card"),
      ...(card.photos.length > 0
        ? { card }
        : Object.keys(without(card, "photos")).length > 0
          ? { card: without(card, "photos") }
          : {}),
    };
  }
  let { first } = docs;
  if (first !== undefined && row.layout !== was.layout) {
    const laid = withLayout(exhibit, main, first, row.layout, said);
    if (laid !== undefined) ({ exhibit, first } = laid);
  }
  // Done, a theme whose headers have no ground of their own still shows the color.
  const bare = (exhibit.header?.picture?.kind ?? "none") === "none";
  if (
    JSON.stringify(row.header) !== JSON.stringify(was.header) ||
    (setup === undefined && plainHeader && bare)
  )
    exhibit = withHeader(exhibit, row.header, plainHeader);
  return { ...docs, exhibit, main, first };
}

export function ExhibitWizard() {
  const { siteId = "", exhibitId, step } = useParams();
  const asked = STEPS.find((n) => String(n) === step) ?? 1;
  const opened = useQuery({
    queryKey: ["site", siteId, "exhibit-setup", exhibitId],
    queryFn: () => readDocs(siteId, exhibitId ?? ""),
    enabled: exhibitId !== undefined,
    // Read afresh each time, and never in place of what is being filled in.
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (exhibitId === undefined) return <Start siteId={siteId} />;
  if (opened.data === undefined) {
    if (opened.error === null) return <p role="status">{t("common.loading")}</p>;
    const gone = opened.error instanceof ApiError && opened.error.status === 404;
    return (
      <>
        <h1 className={records.pageTitle}>{t("wizard.exhibit.title")}</h1>
        <Note tone="amber" alert>
          {gone ? t("exhibit.editor.gone") : problemText(opened.error)}
        </Note>
        <p>
          <TextLink href={at(siteId)}>{t("exhibit.editor.all")}</TextLink>
        </p>
      </>
    );
  }
  return <Steps key={exhibitId} siteId={siteId} docs={opened.data} step={asked} />;
}

/** The first step of one that isn't there yet: it is made once it has a name. */
function Start(props: { readonly siteId: string }) {
  const { siteId } = props;
  const [row, setRow] = useState(EMPTY);
  const go = useNavigate();
  const queries = useQueryClient();
  const make = useMutation({
    mutationFn: async (later: boolean) => {
      const said = startingWords();
      const title = row.title.trim();
      const id = crypto.randomUUID();
      const address = await freeAddress(siteId, `/exhibits/${slugOf(title) || "exhibit"}`);
      const main = startingMainPage({ id: crypto.randomUUID(), title, address }, said) as SitePage;
      const first = startingFirstPage(
        { id: crypto.randomUUID(), address: `${address}/${slugOf(firstPageTitle(said))}` },
        said,
      ) as SitePage;
      const docs: Docs = {
        exhibit: {
          id,
          title,
          coverPageId: main.id,
          pageIds: [first.id],
          menu: startingMenu(main.id, first.id, said),
          header: STARTING_HEADER,
        },
        main,
        first,
        versions: {},
      };
      const made = next(docs, row, later ? 1 : 2, false);
      await savePages(siteId, {
        pages: [made.main, made.first ?? first],
        exhibits: [made.exhibit],
        versions: Object.fromEntries([id, main.id, first.id].map((one) => [one, 0])),
      });
      await queries.invalidateQueries({ queryKey: sitePagesKey(siteId) });
      await go(later ? `${at(siteId)}?show=drafts` : `${at(siteId)}/${id}/setup/2`);
    },
  });
  const named = row.title.trim() !== "";
  return (
    <Shell
      siteId={siteId}
      step={1}
      back={at(siteId)}
      busy={make.isPending}
      onNext={() => {
        make.mutate(false);
      }}
      onLater={() => {
        make.mutate(true);
      }}
      ready={named}
      status={<p className={records.meta}>{t("wizard.exhibit.first_save")}</p>}
      problem={<SaveProblems error={make.error} onReload={() => Promise.resolve()} />}
      example={<CardExample siteId={siteId} row={row} />}
    >
      <NameStep
        siteId={siteId}
        row={row}
        change={(part) => {
          setRow((old) => ({ ...old, ...part }));
        }}
      />
    </Shell>
  );
}

function Steps(props: { readonly siteId: string; readonly docs: Docs; readonly step: Step }) {
  const { siteId, step } = props;
  const [docs, setDocs] = useState(props.docs);
  // As it is now even before the screen is drawn again: a save starts from what the last one left.
  const held = useRef(props.docs);
  const keep = (now: Docs) => {
    held.current = now;
    setDocs(now);
  };
  const [row, setRow] = useState(() => rowOf(props.docs));
  const go = useNavigate();
  const queries = useQueryClient();
  const { id } = docs.exhibit;
  const look = useExhibit(siteId, id).data?.siteLook;
  const plain = look?.headerStyle === "plain";

  const send = async (what: { readonly row: Row; readonly setup: Step | undefined }) => {
    const before = held.current;
    const made = next(before, what.row, what.setup, plain);
    const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
    const pages = [
      ...(differs(made.main, before.main) ? [made.main] : []),
      ...(made.first !== undefined && differs(made.first, before.first) ? [made.first] : []),
    ];
    const exhibits = differs(made.exhibit, before.exhibit) ? [made.exhibit] : [];
    if (pages.length + exhibits.length === 0) return;
    const { versions } = await savePages(siteId, {
      pages,
      exhibits,
      versions: Object.fromEntries(
        [...pages, ...exhibits].map((p) => [p.id, before.versions[p.id] ?? 0]),
      ),
    });
    keep({ ...made, versions: { ...before.versions, ...versions } });
    await queries.invalidateQueries({ queryKey: sitePagesKey(siteId) });
  };
  const named = row.title.trim() !== "";
  // The furthest step reached is where "Keep building" comes back to.
  const setup = STEPS.find((n) => n === Math.max(step, docs.exhibit.setup ?? 1)) ?? step;
  const saves = useSavesItself({ row, setup: setup as Step | undefined }, send, named);
  const [leaving, setLeaving] = useState(false);

  /** Goes on once everything here is saved. */
  const on = async (to: string) => {
    setLeaving(true);
    if (await saves.now()) await go(to);
    setLeaving(false);
  };
  const finish = useMutation({
    mutationFn: async () => {
      if (!(await saves.now())) return;
      await send({ row, setup: undefined });
      await go(`/sites/${siteId}/design/pages/${docs.exhibit.coverPageId}/builder`);
    },
  });
  const reload = async () => {
    const now = await readDocs(siteId, id);
    keep(now);
    setRow(rowOf(now));
    finish.reset();
  };
  const change = (part: Partial<Row>) => {
    setRow((old) => ({ ...old, ...part }));
  };
  const place = (n: number) => `${at(siteId)}/${id}/setup/${String(n)}`;
  const said = startingWords();
  // Written in the builder already: the wizard leaves it as it is.
  const written = {
    intro: introductionOf(docs.main, said) === undefined,
    first: docs.first === undefined || layoutOf(docs.first, said) === undefined,
  };
  const parts: Readonly<Record<Step, readonly [ReactNode, ReactNode]>> = {
    1: [
      <NameStep key="1" siteId={siteId} row={row} change={change} />,
      <CardExample key="e1" siteId={siteId} row={row} colors={look?.colors} />,
    ],
    2: [
      <OpeningStep key="2" row={row} change={change} written={written.intro} />,
      <PageExample key="e2" siteId={siteId} row={row} colors={look?.colors} page="opening" />,
    ],
    3: [
      <FirstStep key="3" row={row} change={change} written={written.first} />,
      <PageExample key="e3" siteId={siteId} row={row} colors={look?.colors} page={row.layout} />,
    ],
    4: [
      <HeaderStep key="4" siteId={siteId} row={row} change={change} />,
      <HeaderExample key="e4" siteId={siteId} row={row} colors={look?.colors} />,
    ],
    5: [
      <DatesStep key="5" row={row} change={change} />,
      <Ready key="e5" row={row} written={written.first} />,
    ],
  };
  const [asks, example] = parts[step];
  return (
    <Shell
      siteId={siteId}
      step={step}
      reached={Math.max(step, docs.exhibit.setup ?? 1)}
      stepAt={place}
      back={step === 1 ? at(siteId) : place(step - 1)}
      busy={leaving || finish.isPending}
      ready={named}
      onNext={() => {
        if (step === 5) finish.mutate();
        else void on(place(step + 1));
      }}
      onLater={() => void on(`${at(siteId)}?show=drafts`)}
      status={<SavedLine saves={saves} />}
      problem={<SaveProblems error={finish.error ?? saves.error} onReload={reload} />}
      example={example}
    >
      {asks}
    </Shell>
  );
}

/** The steps across the top, the question beside its example, and the buttons under them. */
function Shell(props: {
  readonly siteId: string;
  readonly step: Step;
  /** The steps that can be gone back to, once it is made. */
  readonly reached?: number;
  readonly stepAt?: (step: number) => string;
  readonly back: string;
  readonly busy: boolean;
  readonly ready: boolean;
  readonly onNext: () => void;
  readonly onLater: () => void;
  readonly status: ReactNode;
  readonly problem: ReactNode;
  readonly example: ReactNode;
  readonly children: ReactNode;
}) {
  const { step, reached = step, stepAt } = props;
  return (
    <form
      className={styles.wizard}
      onSubmit={(event) => {
        event.preventDefault();
        if (props.ready && !props.busy) props.onNext();
      }}
    >
      <nav aria-label={t("wizard.exhibit.title")} className={styles.steps}>
        <strong>{t("wizard.exhibit.title")}</strong>
        <ol>
          {STEPS.map((n) => {
            const words = (
              <>
                <span aria-hidden="true">{n < step ? "✓" : n}</span>
                {t(STEP_NAMES[n])}
              </>
            );
            return (
              <li key={n} data-done={n < step} aria-current={n === step ? "step" : undefined}>
                {stepAt !== undefined && n !== step && n <= reached ? (
                  <Link to={stepAt(n)}>{words}</Link>
                ) : (
                  words
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <div className={styles.both}>
        <div className={records.panel}>{props.children}</div>
        <aside className={styles.example}>{props.example}</aside>
      </div>
      {props.problem}
      <div className={styles.foot}>
        <Link to={props.back}>{t("wizard.exhibit.back")}</Link>
        {props.status}
        <div className={settings.row}>
          <Button
            variant="secondary"
            isDisabled={!props.ready || props.busy}
            onPress={props.onLater}
          >
            {t("wizard.exhibit.later")}
          </Button>
          <Button type="submit" variant="primary" isDisabled={!props.ready || props.busy}>
            {t(step === 5 ? "wizard.exhibit.finish" : "wizard.exhibit.next")}
          </Button>
        </div>
      </div>
    </form>
  );
}

interface StepProps {
  readonly row: Row;
  readonly change: (part: Partial<Row>) => void;
}

function NameStep(props: StepProps & { readonly siteId: string }) {
  const { siteId, row, change } = props;
  return (
    <>
      <h1 className={records.pageTitle}>{t("wizard.exhibit.name_ask")}</h1>
      <TextInput
        label={t("exhibits.new_title")}
        value={row.title}
        maxLength={MAX_PAGE_TITLE}
        isRequired
        onChange={(title) => {
          change({ title });
        }}
      />
      <TextInput
        label={t("wizard.exhibit.about")}
        help={t("wizard.exhibit.about_help")}
        multiline
        value={row.summary}
        maxLength={MAX_EXHIBIT_SUMMARY}
        onChange={(summary) => {
          change({ summary });
        }}
      />
      <ChoosePicture
        siteId={siteId}
        label={t("wizard.exhibit.picture")}
        help={t("wizard.exhibit.picture_help")}
        photo={row.photo}
        onChange={(photo) => {
          change({ photo });
        }}
      />
    </>
  );
}

function OpeningStep(props: StepProps & { readonly written: boolean }) {
  const { row, change, written } = props;
  return (
    <>
      <h1 className={records.pageTitle}>{t("wizard.exhibit.opening_ask")}</h1>
      <p>{t("wizard.exhibit.opening_what")}</p>
      <ol className={styles.path} aria-label={t("wizard.exhibit.path")}>
        <li>{t("wizard.exhibit.step_opening")}</li>
        <li>{t("wizard.exhibit.story_page", { n: 1 })}</li>
        <li>{t("wizard.exhibit.story_page", { n: 2 })}</li>
        <li>{t("wizard.exhibit.as_many")}</li>
      </ol>
      <p>
        <strong>{t("wizard.exhibit.opening_has")}</strong>
      </p>
      <ul>
        <li>
          {t(
            row.photo === undefined
              ? "wizard.exhibit.opening_picture_none"
              : "wizard.exhibit.opening_picture",
          )}
        </li>
        <li>{t("wizard.exhibit.opening_intro")}</li>
        <li>{t("wizard.exhibit.opening_list")}</li>
      </ul>
      {written ? (
        <Note tone="blue">{t("wizard.exhibit.written")}</Note>
      ) : (
        <TextInput
          label={t("exhibits.start.introduction_name")}
          help={t("wizard.exhibit.intro_help")}
          multiline
          value={row.intro}
          maxLength={2000}
          onChange={(intro) => {
            change({ intro });
          }}
        />
      )}
    </>
  );
}

const LAYOUT_WORDS = {
  plain: ["wizard.kind.plain", "wizard.kind.plain_what", "wizard.kind.plain_for"],
  photo_essay: ["wizard.kind.photo", "wizard.kind.photo_what", "wizard.kind.photo_for"],
  timeline: ["wizard.kind.timeline", "wizard.kind.timeline_what", "wizard.kind.timeline_for"],
  map_tour: ["wizard.kind.map", "wizard.kind.map_what", "wizard.kind.map_for"],
  one_object: ["wizard.kind.object", "wizard.kind.object_what", "wizard.kind.object_for"],
} as const;

function FirstStep(props: StepProps & { readonly written: boolean }) {
  const { row, change, written } = props;
  return (
    <>
      <h1 className={records.pageTitle}>{t("wizard.exhibit.first_ask")}</h1>
      {written ? (
        <Note tone="blue">{t("wizard.exhibit.written")}</Note>
      ) : (
        <>
          <p>{t("wizard.exhibit.first_what")}</p>
          <fieldset className={styles.kinds}>
            <legend>{t("wizard.exhibit.step_first")}</legend>
            {EXHIBIT_LAYOUTS.map((layout) => {
              const [name, what, good] = LAYOUT_WORDS[layout];
              return (
                <label key={layout} className={styles.kind}>
                  <input
                    type="radio"
                    name="layout"
                    checked={row.layout === layout}
                    onChange={() => {
                      change({ layout });
                    }}
                  />
                  <LayoutPicture layout={layout} />
                  <strong>{t(name)}</strong>
                  <span>{t(what)}</span>
                  <span className={records.meta}>
                    {t("wizard.kind.good_for", { what: t(good) })}
                  </span>
                </label>
              );
            })}
          </fieldset>
        </>
      )}
    </>
  );
}

/** Plain colors to begin with, dark and light (the mockup's), each readable with its words. */
export const HEADER_COLORS = [
  ["#042c53", "wizard.color.navy"],
  ["#1f4a3c", "wizard.color.green"],
  ["#7a2e22", "wizard.color.red"],
  ["#3c3c3c", "wizard.color.charcoal"],
  ["#f3ead2", "wizard.color.cream"],
  ["#ffffff", "wizard.color.white"],
] as const;

/** The color a header has, in words. */
function colorName(color: string | undefined): string {
  if (color === undefined) return t("wizard.color.site");
  const known = HEADER_COLORS.find(([hex]) => hex === color);
  return known === undefined ? color : t(known[1]);
}

function HeaderStep(props: StepProps & { readonly siteId: string }) {
  const { siteId, row, change } = props;
  const { header } = row;
  const { address } = usePictureAddress(siteId, header.photo);
  const pick = (color: string | undefined) => {
    change({ header: { ...header, color } });
  };
  return (
    <>
      <h1 className={records.pageTitle}>{t("wizard.exhibit.header_ask")}</h1>
      <p>{t("wizard.exhibit.header_what")}</p>
      <fieldset className={styles.colors}>
        <legend>{t("wizard.exhibit.color")}</legend>
        <label className={styles.siteColor}>
          <input
            type="radio"
            name="header-color"
            checked={header.color === undefined}
            onChange={() => {
              pick(undefined);
            }}
          />
          {t("wizard.color.site")}
        </label>
        {HEADER_COLORS.map(([hex, name]) => (
          <label key={hex} className={styles.color}>
            <input
              type="radio"
              name="header-color"
              aria-label={t(name)}
              checked={header.color === hex}
              onChange={() => {
                pick(hex);
              }}
            />
            <svg aria-hidden="true" viewBox="0 0 10 10">
              <rect width="10" height="10" fill={hex} />
            </svg>
          </label>
        ))}
      </fieldset>
      <label className={styles.any}>
        {t("wizard.exhibit.any_color")}
        <input
          type="color"
          value={header.color ?? "#042c53"}
          onChange={(event) => {
            pick(event.target.value.toLowerCase());
          }}
        />
      </label>
      <ChoosePicture
        siteId={siteId}
        label={t("wizard.exhibit.header_picture")}
        help={t("wizard.exhibit.header_picture_help")}
        photo={header.photo}
        onChange={(photo) => {
          change({ header: { ...header, photo } });
        }}
      />
      {header.photo !== undefined && address === "" ? (
        <p role="status">{t("common.loading")}</p>
      ) : null}
    </>
  );
}

function DatesStep(props: StepProps) {
  const { row, change } = props;
  const choices = [
    [false, "wizard.exhibit.always", "wizard.exhibit.always_what"],
    [true, "wizard.exhibit.between", "wizard.exhibit.between_what"],
  ] as const;
  return (
    <>
      <h1 className={records.pageTitle}>{t("wizard.exhibit.dates_ask")}</h1>
      <fieldset className={styles.whens}>
        <legend>{t("exhibit.days.title")}</legend>
        {choices.map(([dated, name, what]) => (
          <label key={name} className={styles.kind}>
            <input
              type="radio"
              name="dated"
              checked={row.dated === dated}
              onChange={() => {
                change({ dated });
              }}
            />
            <strong>{t(name)}</strong>
            <span>{t(what)}</span>
          </label>
        ))}
      </fieldset>
      {row.dated ? (
        <OnView days={{ opensOn: row.opensOn, closesOn: row.closesOn }} onChange={change} />
      ) : null}
    </>
  );
}

/** What was chosen, before the builder opens. */
function Ready(props: { readonly row: Row; readonly written: boolean }) {
  const { row, written } = props;
  const { header, opensOn, closesOn } = row;
  const when =
    !row.dated || (opensOn === "" && closesOn === "")
      ? t("wizard.exhibit.when_always")
      : opensOn !== "" && closesOn !== ""
        ? t("wizard.exhibit.when_both", {
            from: dayInWords(opensOn),
            until: dayInWords(closesOn),
          })
        : opensOn !== ""
          ? t("wizard.exhibit.when_from", { from: dayInWords(opensOn) })
          : t("wizard.exhibit.when_until", { until: dayInWords(closesOn) });
  const lines = [
    [t("exhibit.overview.name"), row.title.trim()],
    [
      t("wizard.exhibit.step_first"),
      written ? t("wizard.exhibit.yours") : t(LAYOUT_WORDS[row.layout][0]),
    ],
    [
      t("wizard.exhibit.step_header"),
      header.photo === undefined
        ? t("wizard.exhibit.plain_color", { color: colorName(header.color) })
        : t("wizard.exhibit.a_picture"),
    ],
    [t("exhibit.days.title"), when],
  ];
  return (
    <section aria-labelledby="wizard-ready">
      <h2 id="wizard-ready" className={records.sectionTitle}>
        {t("wizard.exhibit.ready")}
      </h2>
      <dl className={styles.ready}>
        {lines.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p>{t("wizard.exhibit.then")}</p>
    </section>
  );
}
