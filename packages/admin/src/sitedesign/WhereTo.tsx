/**
 * Where a link is to go (S-2860): typed as an address, or as part of a
 * page's name, with the pages that match offered under it. Broken links and
 * Old links share it.
 */
import { useState } from "react";
import { STANDARD_PAGES } from "@oculus/core/standard-page-list";
import { Button } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import { standardName } from "./links";
import styles from "./Links.module.css";
import { usePagesSummary, usePartList, useSettled } from "./pageLists";

/** How many pages are offered at once. */
const OFFERED = 5;

export interface PageGoal {
  readonly name: string;
  readonly address: string;
  /** One of the site's own; left out for one Oculus draws. */
  readonly id?: string;
}

/** Without accents or capitals, as names are looked through. */
const plain = (words: string) => words.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
/** An address rather than a page's name. */
const isAddress = (text: string) => /^\s*(\/|https?:)/i.test(text);

/** What is typed, the pages that match, and the one it names. */
export function useWhereTo(
  siteId: string,
  options: { readonly builtIn?: boolean; readonly start?: string } = {},
) {
  const [text, setText] = useState(options.start ?? "");
  const [picked, setPicked] = useState<PageGoal>();
  const wanted = useSettled(text);
  const looking = picked === undefined && wanted.trim().length > 1 && !isAddress(wanted);
  const list = usePartList(
    siteId,
    { kind: "page", words: wanted, state: "live" },
    { enabled: looking, limit: OFFERED },
  );
  const builtIn = options.builtIn === true;
  const summary = usePagesSummary(siteId, { enabled: builtIn && looking });
  const drawn: PageGoal[] =
    builtIn && looking && summary.data !== undefined
      ? STANDARD_PAGES.filter(
          (p) => p.kind === "built_in" && !summary.data.hidden.some((key) => key === p.key),
        ).map((p) => ({ name: standardName(p.key), address: p.address }))
      : [];
  const pages: PageGoal[] = looking
    ? [
        ...drawn.filter((p) => plain(p.name).includes(plain(wanted))),
        ...list.parts.flatMap((p) =>
          p.address === undefined || p.removed
            ? []
            : [{ name: p.name, address: p.address, id: p.id }],
        ),
      ].slice(0, OFFERED)
    : [];
  return {
    text,
    pages,
    none: looking && wanted === text && list.loaded && pages.length === 0,
    /** The page it names, chosen or typed whole; undefined when it is an address, or no one page. */
    page: picked ?? only(pages.filter((p) => plain(p.name) === plain(text))),
    type: (next: string) => {
      setText(next);
      setPicked(undefined);
    },
    pick: (page: PageGoal) => {
      setText(page.name);
      setPicked(page);
    },
  };
}
const only = <T,>(some: readonly T[]) => (some.length === 1 ? some[0] : undefined);

export function WhereTo(props: {
  readonly label: string;
  readonly help: string;
  readonly to: ReturnType<typeof useWhereTo>;
  readonly errors: readonly string[];
  readonly autoFocus?: boolean;
}) {
  const { to } = props;
  return (
    <div>
      <TextInput
        label={props.label}
        help={props.help}
        value={to.text}
        errors={props.errors}
        onChange={to.type}
        autoFocus={props.autoFocus ?? false}
      />
      {to.pages.length === 0 ? null : (
        <ul className={styles.found} aria-label={t("where_to.pages")}>
          {to.pages.map((p) => (
            <li key={p.address}>
              <Button
                variant="secondary"
                onPress={() => {
                  to.pick(p);
                }}
              >
                {p.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div role="status">{to.none ? t("where_to.none") : ""}</div>
    </div>
  );
}
