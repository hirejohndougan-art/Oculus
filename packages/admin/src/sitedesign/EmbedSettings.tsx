/**
 * Design › Search and sharing › Show on other websites (T-167, D-493): the
 * websites allowed to show this site's embed pages in a frame (one address
 * a line, saved with the rest of the tab as `embedOrigins`), and the embed
 * code to paste into one of them: a plain `<iframe>` of the site's search,
 * its newest records, a set (a collection, by its name) or one item.
 *
 * The server checks every address again (core's `validateSiteSearchSettings`)
 * and the public host names only those in the frame rule; this screen only
 * helps type them. Nothing here is run or fetched: the code is text to copy.
 */
import { useState } from "react";
import { Note } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { publicHomeAddress } from "../frame/ViewPublicSite";
import { t } from "../i18n";

/** The most websites a site may list (core's `MAX_EMBED_ORIGINS`). */
export const MAX_EMBED_ORIGINS = 20;

/** The websites typed, one a line: blank lines dropped, each trimmed. */
export function embedLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

export type EmbedKind = "search" | "browse" | "set" | "item";

/**
 * The embed code for a site's public home address (`https://host/` or
 * `https://host/name/`): an `<iframe>` with a title, lazy loading and no
 * border, or undefined while what it needs (a set's name, an item's ID)
 * is missing. Every value is put in an attribute escaped.
 */
export function embedCode(
  home: string,
  kind: EmbedKind,
  options: { readonly set?: string; readonly item?: string; readonly title: string },
): string | undefined {
  let path: string;
  if (kind === "search") path = "embed/search";
  else if (kind === "browse") path = "embed/browse";
  else if (kind === "set") {
    const name = options.set?.trim() ?? "";
    if (name === "") return undefined;
    path = `embed/search?${new URLSearchParams({ collection: name }).toString()}`;
  } else {
    const id = options.item?.trim() ?? "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return undefined;
    }
    path = `embed/records/${id.toLowerCase()}`;
  }
  const attr = (value: string) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  const height = kind === "item" ? 420 : 640;
  return `<iframe src="${attr(home + path)}" title="${attr(options.title)}" width="100%" height="${String(height)}" loading="lazy" style="border:0"></iframe>`;
}

export function EmbedSettings(props: {
  readonly siteName: string;
  readonly publicOrigin: string | null | undefined;
  readonly value: string;
  readonly errors: readonly string[];
  readonly onChange: (text: string) => void;
}) {
  const [kind, setKind] = useState<EmbedKind>("search");
  const [set, setSet] = useState("");
  const [item, setItem] = useState("");
  const home = publicHomeAddress(props.publicOrigin);
  const listed = embedLines(props.value);
  const code =
    home === undefined
      ? undefined
      : embedCode(home, kind, {
          set,
          item,
          title: t("embed.frame_title", { site: props.siteName }),
        });
  return (
    <section aria-labelledby="embed-title">
      <h3 id="embed-title" className={records.sectionTitle}>
        {t("embed.title")}
      </h3>
      <p className={records.meta}>{t("embed.lead")}</p>
      <TextInput
        label={t("embed.origins")}
        help={t("embed.origins_help", { max: MAX_EMBED_ORIGINS })}
        value={props.value}
        multiline
        errors={props.errors}
        onChange={props.onChange}
      />
      {listed.length === 0 ? <Note tone="blue">{t("embed.off")}</Note> : null}
      <Choice
        label={t("embed.kind")}
        value={kind}
        options={[
          { id: "search", label: t("embed.kind.search") },
          { id: "browse", label: t("embed.kind.browse") },
          { id: "set", label: t("embed.kind.set") },
          { id: "item", label: t("embed.kind.item") },
        ]}
        onChange={(value) => {
          setKind(value === "browse" || value === "set" || value === "item" ? value : "search");
        }}
      />
      {kind === "set" ? (
        <TextInput
          label={t("embed.set")}
          help={t("embed.set_help")}
          value={set}
          maxLength={200}
          onChange={setSet}
        />
      ) : null}
      {kind === "item" ? (
        <TextInput
          label={t("embed.item")}
          help={t("embed.item_help")}
          value={item}
          maxLength={36}
          onChange={setItem}
        />
      ) : null}
      {home === undefined ? (
        <Note tone="amber">{t("embed.no_address")}</Note>
      ) : code === undefined ? (
        <p className={records.meta}>{t("embed.code_waiting")}</p>
      ) : (
        <TextInput
          label={t("embed.code")}
          help={t("embed.code_help")}
          value={code}
          multiline
          isReadOnly
          onChange={() => undefined}
        />
      )}
    </section>
  );
}
