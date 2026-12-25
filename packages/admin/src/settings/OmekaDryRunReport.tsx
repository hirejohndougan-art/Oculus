/**
 * What an Omeka S dry run found, in plain words (T-100): what must be put
 * right first, what didn't map and where it goes, rights, what stays a
 * draft, files, and what else to know, each with examples to look up in
 * Omeka. `dryRunReport` works the words out once, for the screen and for the
 * text file it can be kept as. Private values are counted, never shown (the
 * server sends none).
 */
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import type { LikelyCopy } from "./OmekaCopies";
import styles from "../people/People.module.css";

interface Example {
  readonly omekaId: number;
  readonly text: string;
}

interface Noted {
  readonly reason: string;
  readonly term: string;
  readonly label: string;
  readonly values: number;
  readonly examples: readonly Example[];
}

/** The dry run's answer (`OmekaDryRun` in the API); an older server may leave parts out. */
export interface DryRun {
  readonly templateKey?: string;
  readonly report: {
    readonly counts: Readonly<Record<string, number>>;
    readonly privateInOmeka?: {
      readonly items: number;
      readonly itemSets: number;
      readonly media: number;
    };
    readonly templateLacksKinds?: readonly string[];
    readonly missingRequired?: readonly { readonly label: string; readonly records: number }[];
    readonly unmappedProperties: readonly {
      readonly term: string;
      readonly label?: string;
      readonly values?: number;
    }[];
    readonly notes?: readonly Noted[];
    readonly datesRead?: {
      readonly values: number;
      readonly examples: readonly (Example & { readonly read: string })[];
    };
    readonly cannotPublish?: readonly {
      readonly omekaId: number;
      readonly title?: string;
      readonly reason: string;
    }[];
    readonly cannotPublishCount: number;
    readonly unsupportedRights?: readonly { readonly omekaId: number; readonly uri: string }[];
    readonly rightsNotes: number;
    readonly rightsTexts?: readonly { readonly text: string; readonly values: number }[];
    readonly extraItemSetCount?: number;
    readonly unknownItemSets?: number;
    readonly lostFiles?: readonly {
      readonly mediaId: number;
      readonly itemOmekaId: number;
      readonly name?: string;
      readonly why?: string;
    }[];
    readonly lostFileCount: number;
    readonly tooLargeFiles?: readonly { readonly mediaId: number; readonly bytes: number }[];
    readonly reorderedFiles?: number;
    readonly orphanMedia?: number;
    readonly untitled?: number;
    readonly linksAsText?: number;
    readonly classes?: readonly { readonly label: string; readonly resources: number }[];
    readonly ownThumbnails?: number;
    readonly languages?: readonly { readonly language: string; readonly values: number }[];
    readonly notesCut?: number;
    readonly unreadableValues?: number;
    readonly tooMany?: string;
  };
  readonly unreadable?: Readonly<Record<string, number>>;
  /** Records that may be the same items, copied by hand before (S-1005). */
  readonly copies?: readonly LikelyCopy[];
  readonly snapshotFinished: boolean;
  readonly source?: string;
  readonly readAt?: string | null;
  readonly short?: readonly {
    readonly resource: string;
    readonly read: number;
    readonly total: number;
  }[];
}

export interface ReportLine {
  readonly text: string;
  /** The records or files the line is about. */
  readonly list?: readonly string[];
  /** How many more there are than the list names. */
  readonly more?: number;
}

export interface ReportSection {
  readonly key: "first" | "unmapped" | "rights" | "drafts" | "files" | "also";
  readonly title: string;
  readonly lines: readonly ReportLine[];
}

/** Entries a list shows on the screen; the text file has them all. */
const SHOWN = 10;

const NOTE_WORDS: Readonly<Record<string, string>> = {
  does_not_fit: "omeka_report.note.does_not_fit",
  extra_value: "omeka_report.note.extra_value",
  extra_title: "omeka_report.note.extra_title",
  no_field: "omeka_report.note.no_field",
  unreadable: "omeka_report.note.unreadable",
  annotation: "omeka_report.note.annotation",
  private_value: "omeka_report.note.private_value",
  private_link: "omeka_report.note.private_link",
  unmapped: "omeka_report.note.unmapped",
};

const LOST_WORDS: Readonly<Record<string, string>> = {
  file_missing: "omeka_report.lost.file_missing",
  checksum_mismatch: "omeka_report.lost.checksum_mismatch",
  file_too_large: "omeka_report.lost.file_too_large",
  file_not_public: "omeka_report.lost.file_not_public",
  file_unreachable: "omeka_report.lost.file_unreachable",
};

const KIND_WORDS: Readonly<Record<string, string>> = {
  archival_unit: "omeka_report.kind.archival_unit",
  object: "omeka_report.kind.object",
  digital_asset: "omeka_report.kind.digital_asset",
};

const RESOURCE_WORDS: Readonly<Record<string, string>> = {
  items: "omeka_report.resource.items",
  item_sets: "omeka_report.resource.item_sets",
  media: "omeka_report.resource.media",
};

/** The words for a code, or the code itself when it is a new one. */
const words = (known: Readonly<Record<string, string>>, code: string): string => {
  const key = Object.hasOwn(known, code) ? known[code] : undefined;
  return key === undefined ? code : t(key);
};

const examples = (list: readonly Example[]): Pick<ReportLine, "list"> =>
  list.length === 0
    ? {}
    : { list: list.map((e) => t("omeka_report.example", { text: e.text, id: String(e.omekaId) })) };

/** A line of the report when there is anything to say. */
const when = (count: number | undefined, key: string, more: Partial<ReportLine> = {}) =>
  count === undefined || count === 0 ? [] : [{ text: t(key, { count }), ...more }];

export function dryRunReport(dry: DryRun): readonly ReportSection[] {
  const r = dry.report;
  const notes = r.notes ?? [];

  const first: ReportLine[] = [
    ...(dry.snapshotFinished ? [] : [{ text: t("omeka_import.dry.unfinished") }]),
    ...(r.tooMany === undefined ? [] : [{ text: t("omeka_import.dry.too_many") }]),
    ...((r.templateLacksKinds ?? []).length === 0
      ? []
      : [
          {
            text: t("omeka_report.template_kinds", {
              template: dry.templateKey ?? "",
              kinds: (r.templateLacksKinds ?? []).map((k) => words(KIND_WORDS, k)).join(", "),
            }),
          },
        ]),
    ...(r.missingRequired ?? []).map((m) => ({
      text: t("omeka_report.missing_required", { count: m.records, field: m.label }),
    })),
    ...when(dry.copies?.filter((c) => c.same === null).length, "omeka_copies.in_report"),
    ...(dry.short ?? []).map((s) => ({
      text: t("omeka_report.short", {
        what: words(RESOURCE_WORDS, s.resource),
        read: s.read,
        total: s.total,
      }),
    })),
  ];

  const unmapped: ReportLine[] = [
    // A property with no place at all, then values that couldn't go where theirs do.
    ...r.unmappedProperties.map((u) => ({
      text: t("omeka_report.unmapped", {
        label: u.label ?? u.term,
        term: u.term,
        count: u.values ?? 0,
      }),
      ...examples(notes.find((n) => n.reason === "unmapped" && n.term === u.term)?.examples ?? []),
    })),
    ...notes
      .filter((n) => n.reason !== "unmapped")
      .map((n) => ({
        text: t("omeka_report.noted", {
          label: n.label,
          count: n.values,
          why: words(NOTE_WORDS, n.reason),
        }),
        ...examples(n.examples),
      })),
    ...when(r.unreadableValues, "omeka_report.unreadable_values"),
    ...Object.entries(dry.unreadable ?? {}).map(([resource, count]) => ({
      text: t("omeka_report.unreadable_resources", {
        count,
        what: words(RESOURCE_WORDS, resource),
      }),
    })),
    ...when(r.linksAsText, "omeka_report.links_as_text"),
    ...when(
      r.classes?.reduce((n, c) => n + c.resources, 0),
      "omeka_report.classes",
      {
        list: (r.classes ?? []).map((c) =>
          t("omeka_report.counted", { text: c.label, count: c.resources }),
        ),
      },
    ),
    ...when(r.ownThumbnails, "omeka_report.own_thumbnails"),
    ...when(
      r.languages?.reduce((n, l) => n + l.values, 0),
      "omeka_report.languages",
      {
        list: (r.languages ?? []).map((l) =>
          t("omeka_report.counted", { text: l.language, count: l.values }),
        ),
      },
    ),
    ...when(r.notesCut, "omeka_report.notes_cut"),
  ];

  const odd = new Map<string, number>();
  for (const u of r.unsupportedRights ?? []) odd.set(u.uri, (odd.get(u.uri) ?? 0) + 1);
  const rights: ReportLine[] = [
    ...when(r.rightsNotes, "omeka_import.dry.rights_notes", {
      list: (r.rightsTexts ?? []).map((x) =>
        t("omeka_report.counted", { text: x.text, count: x.values }),
      ),
    }),
    ...when(odd.size, "omeka_report.unsupported_rights", {
      list: [...odd].map(([text, count]) => t("omeka_report.counted", { text, count })),
    }),
  ];

  const stopped = (reason: string) => {
    const all = (r.cannotPublish ?? []).filter((c) => c.reason === reason);
    return all.map((c) => {
      const id = String(c.omekaId);
      const title = c.title ?? "";
      // "Untitled (Omeka item 203)" names its number already.
      return title.endsWith(` ${id})`) ? title : t("omeka_report.example", { text: title, id });
    });
  };
  const secret = stopped("private_title");
  const noRights = stopped("no_rights");
  const hidden = r.privateInOmeka;
  const drafts: ReportLine[] = [
    ...when(r.cannotPublishCount - secret.length, "omeka_import.dry.cannot_publish", {
      list: noRights,
      more: r.cannotPublishCount - secret.length - noRights.length,
    }),
    ...when(secret.length, "omeka_report.private_title", { list: secret }),
    ...(hidden === undefined
      ? []
      : hidden.items + hidden.itemSets + hidden.media === 0
        ? [{ text: t("omeka_report.none_private") }]
        : [
            {
              text: t("omeka_report.private", {
                items: hidden.items,
                sets: hidden.itemSets,
                media: hidden.media,
              }),
            },
          ]),
  ];

  const files: ReportLine[] = [
    ...when(r.lostFileCount, "omeka_import.dry.lost_files", {
      list: (r.lostFiles ?? []).map((f) =>
        t("omeka_report.lost_file", {
          name: f.name ?? t("omeka_report.media", { id: String(f.mediaId) }),
          item: String(f.itemOmekaId),
          why: f.why === undefined ? t("omeka_report.lost.unknown") : words(LOST_WORDS, f.why),
        }),
      ),
      more: r.lostFileCount - (r.lostFiles ?? []).length,
    }),
    ...when(r.tooLargeFiles?.length, "omeka_report.too_large_files", {
      list: (r.tooLargeFiles ?? []).map((f) => t("omeka_report.media", { id: String(f.mediaId) })),
    }),
    ...when(r.reorderedFiles, "omeka_report.reordered_files"),
    ...when(r.orphanMedia, "omeka_report.orphan_media"),
  ];

  const also: ReportLine[] = [
    ...when(r.datesRead?.values, "omeka_report.dates_read", {
      list: (r.datesRead?.examples ?? []).map((d) =>
        t("omeka_report.date_read", { text: d.text, read: d.read, id: String(d.omekaId) }),
      ),
    }),
    ...when(r.extraItemSetCount, "omeka_report.extra_item_sets"),
    ...when(r.unknownItemSets, "omeka_report.unknown_item_sets"),
    ...when(r.untitled, "omeka_report.untitled"),
  ];

  return (
    [
      ["first", "omeka_report.section.first", first],
      ["unmapped", "omeka_report.section.unmapped", unmapped],
      ["rights", "omeka_report.section.rights", rights],
      ["drafts", "omeka_report.section.drafts", drafts],
      ["files", "omeka_report.section.files", files],
      ["also", "omeka_report.section.also", also],
    ] as const
  ).flatMap(([key, title, lines]) => {
    if (lines.length > 0) return [{ key, title: t(title), lines }];
    // Said, so nobody wonders whether it was looked at.
    return key === "unmapped"
      ? [{ key, title: t(title), lines: [{ text: t("omeka_report.all_mapped") }] }]
      : [];
  });
}

const counts = (dry: DryRun): string => {
  const n = (key: string): number => dry.report.counts[key] ?? 0;
  return t("omeka_import.dry.counts", {
    items: n("items"),
    sets: n("itemSets"),
    assets: n("assets"),
    published: n("published"),
    drafts: n("drafts"),
  });
};

/** The report as a text file, to keep or send. */
export function dryRunText(dry: DryRun, made: Date): string {
  const lines = [
    t("omeka_report.file_title"),
    ...(dry.source === undefined ? [] : [t("omeka_import.snapshot.from", { source: dry.source })]),
    t("omeka_report.made", { when: made.toLocaleString() }),
    "",
    counts(dry),
  ];
  for (const section of dryRunReport(dry)) {
    lines.push("", section.title.toUpperCase());
    for (const line of section.lines) {
      lines.push(`- ${line.text}`);
      for (const entry of line.list ?? []) lines.push(`    ${entry}`);
      if ((line.more ?? 0) > 0) lines.push(`    ${t("omeka_report.more", { count: line.more })}`);
    }
  }
  lines.push("", t("omeka_report.private_note"));
  return `${lines.join("\r\n")}\r\n`;
}

function Line(props: { readonly line: ReportLine }) {
  const all = props.line.list ?? [];
  const more = all.length - SHOWN + (props.line.more ?? 0);
  return (
    <li>
      {props.line.text}
      {all.length === 0 ? null : (
        <ul>
          {all.slice(0, SHOWN).map((entry, i) => (
            <li key={i}>{entry}</li>
          ))}
          {more > 0 ? <li>{t("omeka_report.more_in_file", { count: more })}</li> : null}
        </ul>
      )}
    </li>
  );
}

export function OmekaDryRunReport(props: { readonly dry: DryRun }) {
  const { dry } = props;
  const save = (): void => {
    const url = URL.createObjectURL(
      new Blob([dryRunText(dry, new Date())], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "omeka-dry-run.txt";
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div role="status">
      <p>{counts(dry)}</p>
      {dryRunReport(dry).map((section) => {
        return (
          <div key={section.key}>
            <h4>{section.title}</h4>
            {section.key === "first" ? (
              section.lines.map((line) => (
                <Note key={line.text} tone="amber">
                  {line.text}
                </Note>
              ))
            ) : (
              <ul>
                {section.lines.map((line) => (
                  <Line key={line.text} line={line} />
                ))}
              </ul>
            )}
          </div>
        );
      })}
      <p className={styles.muted}>{t("omeka_report.private_note")}</p>
      <div className={styles.actions}>
        <Button variant="secondary" onPress={save}>
          {t("omeka_report.download")}
        </Button>
      </div>
    </div>
  );
}
