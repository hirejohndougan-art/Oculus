/**
 * What a change Claude proposes is about (S-1501), under its words in the
 * Confirm card: how many records, the first of them by title, the collection
 * or box they go in, and the site. Titles are read as the person themselves,
 * so one they may not see says only its number.
 */
import { useQueries } from "@tanstack/react-query";
import { api } from "../api";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";

type Input = Readonly<Record<string, unknown>>;

/** How many records are named; the rest are counted. */
const NAMED = 3;
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isId = (value: unknown): value is string => typeof value === "string" && ID.test(value);

/** The records a call changes, each once. */
export function recordsOf(input: Input): readonly string[] {
  const many = Array.isArray(input.recordIds) ? (input.recordIds as unknown[]) : [];
  return [...new Set([input.recordId, ...many].filter(isId))];
}

/** Titles by ID, as far as the person may read them. */
function useTitles(ids: readonly string[]): ReadonlyMap<string, string> {
  const read = useQueries({
    queries: ids.map((id) => ({
      queryKey: ["claude-proposal-title", id],
      queryFn: () =>
        api<{ record: { title: string } }>(`/api/records/${encodeURIComponent(id)}`, {
          background: true,
        }).then((reply) => reply.record.title),
      retry: false,
    })),
  });
  return new Map(
    ids.flatMap((id, i) => {
      const title = read[i]?.data;
      return title === undefined ? [] : [[id, title] as const];
    }),
  );
}

export function ProposedAbout(props: { readonly input: Input }) {
  const { input } = props;
  const me = useMe();
  const records = recordsOf(input);
  const first = records.slice(0, NAMED);
  const into = [input.collectionId, input.containerId].find(isId);
  const titles = useTitles([...first, ...(into === undefined ? [] : [into])]);
  const named = (id: string) => {
    const title = titles.get(id);
    return title === undefined
      ? t("admin.assistant.claude_panel.record_record_id", { recordId: id.slice(0, 8) })
      : `“${title}”`;
  };
  const site = me.data?.sites.find((s) => s.siteId === input.siteId)?.siteName;
  const more = records.length - first.length;
  const lines = [
    ...(records.length === 0
      ? []
      : [
          t("claude_card.records", { count: records.length, names: first.map(named).join(", ") }) +
            (more === 0 ? "" : ` ${t("claude_card.more", { count: more })}`),
        ]),
    ...(into === undefined ? [] : [t("claude_card.into", { name: named(into) })]),
    ...(site === undefined ? [] : [t("claude_card.site", { site })]),
  ];
  return lines.length === 0 ? null : (
    <ul>
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
