/**
 * A server's pages, global blocks and exhibits for tests (T-208c): it keeps
 * the live ones and the draft's as Oculus does, each with its own version,
 * and answers the lists, one read whole, the summary and a save of changes.
 */
import { KEPT_PAGE_ADDRESSES } from "@oculus/core";
import type { Reply, Sent } from "../testing.fixtures";

interface Part {
  readonly id: string;
  readonly [key: string]: unknown;
}

export interface WholePages {
  readonly pages?: readonly object[];
  readonly globals?: readonly object[];
  readonly exhibits?: readonly object[];
  readonly hidden?: readonly string[];
}

const LISTS = [
  ["page", "pages"],
  ["global", "globals"],
  ["exhibit", "exhibits"],
] as const;
type Kind = (typeof LISTS)[number][0];
const CHANGED_AT = "2026-12-25T10:00:00.000Z";
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function pagesStore(site: string, live: WholePages, draft?: WholePages) {
  const kinds = new Map<string, Kind>();
  const versions = new Map<string, number>();
  const read = (whole: WholePages): Map<string, Part> => {
    const out = new Map<string, Part>();
    for (const [kind, list] of LISTS) {
      for (const one of (whole[list] ?? []) as readonly Part[]) {
        out.set(one.id, one);
        kinds.set(one.id, kind);
        versions.set(one.id, versions.get(one.id) ?? 1);
      }
    }
    return out;
  };
  let shown = read(live);
  let next = read(draft ?? live);
  let shownHidden = live.hidden ?? [];
  let hidden = draft?.hidden ?? shownHidden;
  let version = draft === undefined ? 0 : 1;
  /** Refusals for the next saves, in turn. */
  const refusals: Reply[] = [];

  const ofKind = (list: ReadonlyMap<string, Part>, kind: Kind) =>
    [...list.values()].filter((p) => kinds.get(p.id) === kind);
  const drafted = (id: string) => !same(shown.get(id), next.get(id));
  const membersOf = (e: Part): readonly string[] =>
    [text(e.coverPageId), ...((e.pageIds as readonly string[] | undefined) ?? [])].filter(
      (id) => id !== "",
    );

  /** Exhibits off the site and kept (S-2940). */
  const away = new Map<string, "past" | "trash">();
  /** Exhibits something outside the Trash still leads to. */
  const linked = new Set<string>();
  /** Why an exhibit can't be published yet, as the server says it. */
  const waits = new Map<string, string>();
  const placeOf = (id: string) => away.get(id) ?? (shown.has(id) ? "site" : "drafts");

  function listed(id: string) {
    const kind = kinds.get(id) ?? "page";
    const one = next.get(id) ?? shown.get(id);
    if (one === undefined) return undefined;
    const exhibit = ofKind(next, "exhibit").find((e) => membersOf(e).includes(id));
    const placed = ofKind(next, "page").filter((p) => JSON.stringify(p).includes(id));
    return {
      id,
      kind,
      name: text(one.title) || text(one.name),
      ...(kind === "page" ? { address: text(one.address) } : {}),
      live: shown.has(id),
      drafted: drafted(id),
      removed: !next.has(id),
      waiting: one.draft === true,
      version: versions.get(id) ?? 1,
      changedAt: CHANGED_AT,
      ...(exhibit === undefined
        ? {}
        : {
            exhibit: {
              id: exhibit.id,
              name: text(exhibit.title),
              at: membersOf(exhibit).indexOf(id),
            },
          }),
      ...(kind === "exhibit"
        ? {
            pages: membersOf(one).length,
            unpublished: [id, ...membersOf(one)].some(drafted),
            ...(away.has(id)
              ? {
                  away: {
                    place: away.get(id),
                    at: CHANGED_AT,
                    ...(away.get(id) === "trash" ? { eraseAt: "2199-01-19T00:00:00.000Z" } : {}),
                  },
                }
              : {}),
            ...(one.opensOn === undefined ? {} : { opensOn: one.opensOn }),
            ...(one.closesOn === undefined ? {} : { closesOn: one.closesOn }),
            ...(one.setup === undefined ? {} : { setup: one.setup }),
          }
        : {}),
      ...(kind === "global"
        ? {
            placedOn: { count: placed.length, names: placed.slice(0, 5).map((p) => text(p.title)) },
          }
        : {}),
    };
  }

  function list(asked: URLSearchParams): Reply {
    const find = (asked.get("find") ?? "").toLowerCase();
    const exhibit = asked.get("exhibit");
    const ids = asked.get("ids")?.split(",");
    const addresses = asked.get("addresses")?.split(",");
    const state = asked.get("state") ?? "all";
    const place = asked.get("place");
    const all = [...new Set([...next.keys(), ...shown.keys()])]
      .flatMap((id) => listed(id) ?? [])
      .filter(
        (p) =>
          (asked.get("kind") ?? p.kind) === p.kind &&
          (ids === undefined || ids.includes(p.id)) &&
          (addresses === undefined || addresses.includes(p.address ?? "")) &&
          `${p.name} ${p.address ?? ""}`.toLowerCase().includes(find) &&
          (asked.get("added") !== "1" ||
            !["/", ...KEPT_PAGE_ADDRESSES].includes(p.address ?? "")) &&
          (place === null
            ? away.get(p.exhibit?.id ?? p.id) !== "trash"
            : p.kind === "exhibit" && placeOf(p.id) === place) &&
          (exhibit === null || (p.exhibit?.id ?? "none") === exhibit) &&
          (state === "changed" ? p.drafted : !p.removed) &&
          (state !== "draft" || p.waiting) &&
          (state !== "live" || (p.live && !p.waiting)),
      );
    const sort = asked.get("sort");
    if (sort === "name") all.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "address") all.sort((a, b) => (a.address ?? "").localeCompare(b.address ?? ""));
    const offset = Number(asked.get("offset") ?? 0);
    const limit = Number(asked.get("limit") ?? 50);
    return [200, { parts: all.slice(offset, offset + limit), total: all.length, offset }];
  }

  function summary(features: boolean): Reply {
    const words = JSON.stringify([...ofKind(next, "page"), ...ofKind(next, "global")]);
    const pages = ofKind(next, "page");
    return [
      200,
      {
        summary: {
          version: 1,
          pages: pages.length,
          older: pages.filter((p) => p.blueprint === undefined).length,
          globals: ofKind(next, "global").length,
          exhibits: ofKind(next, "exhibit").length,
          places: Object.fromEntries(
            ["site", "drafts", "past", "trash"].map((place) => [
              place,
              ofKind(next, "exhibit").filter((e) => placeOf(e.id) === place).length,
            ]),
          ),
          hidden,
          standard: pages
            .filter((p) => ["/", ...KEPT_PAGE_ADDRESSES].includes(text(p.address)))
            .map((p) => ({
              id: p.id,
              name: text(p.title),
              address: text(p.address),
              live: shown.has(p.id),
              waiting: p.draft === true,
            })),
          ...(features
            ? {
                features: {
                  popups: words.includes('"popup":'),
                  maps: /"type":"(map|recordmap)"/.test(words),
                  forms: words.includes('"type":"form"'),
                },
              }
            : {}),
        },
      },
    ];
  }

  function save(sent: Sent): Reply {
    const refusal = refusals.shift();
    if (refusal !== undefined) return refusal;
    const changes = sent.body as WholePages & {
      readonly remove?: readonly string[];
      readonly hide?: readonly string[];
      readonly show?: readonly string[];
      readonly versions: Readonly<Record<string, number>>;
    };
    const now = Object.entries(changes.versions);
    if (now.some(([id, at]) => (next.has(id) ? (versions.get(id) ?? 1) : 0) !== at)) {
      return [412, { error: "version_conflict" }];
    }
    for (const [kind, name] of LISTS) {
      for (const one of (changes[name] ?? []) as readonly Part[]) {
        // A header asked for as "site" is one of its own, made from the site's (T-207c).
        next.set(one.id, one.header === "site" ? { ...one, header: { blocks: [] } } : one);
        kinds.set(one.id, kind);
      }
    }
    for (const id of changes.remove ?? []) next.delete(id);
    hidden = [...hidden.filter((k) => !(changes.show ?? []).includes(k)), ...(changes.hide ?? [])];
    version += 1;
    for (const [id, at] of now) versions.set(id, at + 1);
    return [
      200,
      {
        saved: {
          versions: Object.fromEntries(now.map(([id, at]) => [id, at + 1])),
          draft: { version, basedOn: 1, changedAt: CHANGED_AT },
        },
      },
    ];
  }

  /** The pages' draft in numbers, as `GET …/design` has it; null without one. */
  function draftView() {
    if (version === 0) return null;
    const changed = [...new Set([...next.keys(), ...shown.keys()])].filter(drafted);
    const waiting = changed.filter((id) => next.get(id)?.draft === true).length;
    return {
      version,
      basedOn: 1,
      changedAt: CHANGED_AT,
      waiting,
      changed: changed.length - waiting,
      nothing: changed.length === waiting && same(hidden, shownHidden),
    };
  }

  /** An exhibit with how its own draft stands, as `GET …/exhibits/:id` has it (T-207b). */
  function oneExhibit(id: string): Reply {
    const exhibit = next.get(id) ?? shown.get(id);
    if (exhibit === undefined || kinds.get(id) !== "exhibit") return [404, { error: "not_found" }];
    const own = [id, ...membersOf(exhibit)];
    const changed = own.filter(drafted);
    const waiting = own.filter((one) => next.get(one)?.draft === true).length;
    return [
      200,
      {
        exhibit: {
          id,
          exhibit,
          version: versions.get(id) ?? 1,
          address: text(next.get(membersOf(exhibit)[0] ?? "")?.address),
          live: shown.has(id),
          removed: !next.has(id),
          waiting,
          changed: changed.length - waiting,
          nothing: changed.length === waiting,
          ...(waits.has(id) ? { waits: waits.get(id) } : {}),
          tag: `d-exhibit.${String(changed.length)}`,
        },
      },
    ];
  }

  const base = `/api/sites/${site}`;
  return {
    refusals,
    away,
    linked,
    waits,
    draftView,
    /** As it would be with everything published. */
    whole: () => ({
      pages: ofKind(next, "page"),
      globals: ofKind(next, "global"),
      exhibits: ofKind(next, "exhibit"),
      hidden,
    }),
    live: () => [...shown.values()],
    /** Publishes what isn't marked as a draft. */
    publish: () => {
      shown = new Map([...next].filter(([, p]) => p.draft !== true));
      shownHidden = hidden;
      version = [...next.values()].some((p) => p.draft === true) ? version + 1 : 0;
      if (version === 0) next = new Map(shown);
    },
    routes: {
      [`GET ${base}/pages?*`]: (sent: Sent) =>
        list(new URL(sent.path, "https://oculus.invalid").searchParams),
      [`GET ${base}/pages/*`]: (sent: Sent): Reply => {
        const id = decodeURIComponent(sent.path.split("/").at(-1) ?? "");
        const one = listed(id);
        const document = next.get(id);
        if (one === undefined || document === undefined) return [404, { error: "not_found" }];
        return [
          200,
          {
            page: {
              ...one,
              document,
              ...(one.drafted ? { liveDocument: shown.get(id) ?? null } : {}),
            },
          },
        ];
      },
      // A copy (T-207n), as plainly as a list needs it: the server's own tests say what is in one.
      [`POST ${base}/pages/*`]: (sent: Sent): Reply => {
        const id = sent.path.split("/").at(-2) ?? "";
        const was = next.get(id);
        const refusal = refusals.shift();
        if (refusal !== undefined) return refusal;
        if (was === undefined) return [404, { error: "not_found" }];
        const { title } = sent.body as { readonly title: string };
        const copy = { ...was, id: `${id}-copy`, title, address: `${text(was.address)}-copy` };
        next.set(copy.id, { ...copy, draft: true });
        kinds.set(copy.id, "page");
        versions.set(copy.id, 1);
        for (const [one, part] of next) {
          const pageIds = part.pageIds as readonly string[] | undefined;
          if (membersOf(part).includes(id) && pageIds !== undefined)
            next.set(one, { ...part, pageIds: [...pageIds, copy.id] });
        }
        return [201, { copy: { id: copy.id, title, address: copy.address, pages: 1 } }];
      },
      [`GET ${base}/exhibits/*`]: (sent: Sent): Reply =>
        oneExhibit(decodeURIComponent(sent.path.split("/").at(-1) ?? "")),
      [`POST ${base}/exhibits/*`]: (sent: Sent): Reply => {
        const [id = "", what] = sent.path.split("/").slice(-2);
        const refusal = refusals.shift();
        if (refusal !== undefined) return refusal;
        if (what === "copy") {
          const { title } = sent.body as { readonly title: string };
          const copy = { ...next.get(id), id: id.replace(/.$/, "f"), title };
          next.set(copy.id, copy);
          kinds.set(copy.id, "exhibit");
          versions.set(copy.id, 1);
          return [201, { copy: { id: copy.id, title, address: "/copied", pages: 1 } }];
        }
        // Moved off the site and kept, or put back (S-2940).
        if (what === "past" || what === "trash" || what === "put-back") {
          const was = away.get(id);
          if (what !== "put-back") away.set(id, what);
          else away.delete(id);
          for (const one of [id, ...membersOf(next.get(id) ?? { id })]) {
            const now = next.get(one);
            if (what === "put-back" && was === "past" && now !== undefined) shown.set(one, now);
            else if (what !== "put-back") shown.delete(one);
          }
          return oneExhibit(id);
        }
        const gone = !next.has(id);
        for (const one of [id, ...membersOf(next.get(id) ?? shown.get(id) ?? { id })]) {
          const now = next.get(one);
          if (what === "publish" && now !== undefined && now.draft !== true) shown.set(one, now);
          else shown.delete(one);
        }
        return gone ? [200, { exhibit: null }] : oneExhibit(id);
      },
      // Several erased at once (S-3230); one something still leads to is kept, with why.
      [`POST ${base}/exhibit-trash/erase`]: (sent: Sent): Reply => {
        const { exhibitIds } = sent.body as { readonly exhibitIds: readonly string[] };
        const stay = exhibitIds.filter((one) => away.get(one) !== "trash" || linked.has(one));
        const erased = exhibitIds.filter((one) => !stay.includes(one));
        for (const one of erased) {
          for (const part of [one, ...membersOf(next.get(one) ?? { id: one })]) next.delete(part);
          away.delete(one);
        }
        const kept = stay.map((one) => ({
          id: one,
          issues: [
            { path: ["exhibitId"], code: "still_used", message: "A page still links to it." },
          ],
        }));
        return [200, { erased, kept }];
      },
      [`DELETE ${base}/exhibits/*`]: (sent: Sent): Reply => {
        const [before = "", last = ""] = sent.path.split("/").slice(-2);
        if (last !== "draft") {
          for (const one of [last, ...membersOf(next.get(last) ?? { id: last })]) next.delete(one);
          away.delete(last);
          return [200, { exhibit: null }];
        }
        const id = before;
        for (const one of [id, ...membersOf(next.get(id) ?? { id })]) {
          const was = shown.get(one);
          if (was === undefined) next.delete(one);
          else next.set(one, was);
        }
        return next.has(id) ? oneExhibit(id) : [200, { exhibit: null }];
      },
      [`GET ${base}/page-summary`]: () => summary(false),
      [`GET ${base}/page-summary?features=1`]: () => summary(true),
      [`GET ${base}/design`]: (): Reply => [200, { draft: { theme: null, pages: draftView() } }],
      [`PUT ${base}/design/pages`]: save,
    } satisfies Record<string, (sent: Sent) => Reply>,
  };
}
