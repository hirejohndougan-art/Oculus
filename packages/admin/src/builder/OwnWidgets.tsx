/**
 * The Content tab of the page builder's own widgets (T-131n, D-513):
 * button, spacer, divider, image gallery, video, accordion, tabs, icon list
 * and the banner with a picture. Each edits the widget's settings as core's
 * builder-blocks.ts has them; the server checks them whole when the page is
 * saved and names what is wrong on the widget. Every value is plain text.
 */
import "./words";
import { useState, type ReactNode } from "react";
import type { WidgetNode } from "@oculus/core/builder";
import { Button } from "../components/ui";
import { ArtifactIcon } from "../icons/ArtifactIcon";
import { IconPicker } from "../icons/IconPicker";
import { artifactIcon, isArtifactIconId } from "../icons/artifact-icons";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import type { SitePage } from "../sitedesign/types";
import styles from "./Builder.module.css";
import { tokenLabel, videoOf } from "./model";

type Settings = Readonly<Record<string, unknown>>;
type Link =
  | { readonly type: "home" }
  | { readonly type: "record"; readonly recordId: string }
  | { readonly type: "search"; readonly query: string }
  | { readonly type: "page"; readonly pageId: string }
  | { readonly type: "url"; readonly url: string };

const text = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown): readonly Settings[] =>
  Array.isArray(v) ? (v.filter((x) => typeof x === "object" && x !== null) as Settings[]) : [];

/** Where a link goes: the kind, and its record, page, search or address. */
function LinkTarget(props: {
  readonly label: string;
  readonly link: Link;
  readonly pages: readonly SitePage[];
  readonly onChange: (link: Link) => void;
}) {
  const { link } = props;
  const value =
    link.type === "record"
      ? link.recordId
      : link.type === "page"
        ? link.pageId
        : link.type === "search"
          ? link.query
          : link.type === "url"
            ? link.url
            : "";
  const make = (type: string, v: string): Link =>
    type === "record"
      ? { type, recordId: v.trim() }
      : type === "page"
        ? { type, pageId: v }
        : type === "search"
          ? { type, query: v }
          : type === "url"
            ? { type, url: v.trim() }
            : { type: "home" };
  return (
    <>
      <Choice
        label={props.label}
        value={link.type}
        options={["home", "page", "record", "search", "url"].map((id) => ({
          id,
          label: t(`builder.own.link_${id}`),
        }))}
        onChange={(type) => {
          props.onChange(make(type, ""));
        }}
      />
      {link.type === "home" ? null : link.type === "page" ? (
        <Choice
          label={t("builder.own.link_which_page")}
          value={value}
          options={props.pages.map((p) => ({ id: p.id, label: `${p.title} (${p.address})` }))}
          onChange={(v) => {
            props.onChange(make("page", v));
          }}
        />
      ) : (
        <TextInput
          label={t(`builder.own.link_value_${link.type}`)}
          value={value}
          onChange={(v) => {
            props.onChange(make(link.type, v));
          }}
        />
      )}
    </>
  );
}

/** A list of items, each with its fields, added, removed and moved. */
function Items(props: {
  readonly label: string;
  readonly items: readonly Settings[];
  readonly min: number;
  readonly max: number;
  readonly fresh: () => Settings;
  readonly itemName: (i: number) => string;
  readonly onChange: (items: readonly Settings[]) => void;
  readonly fields: (item: Settings, change: (next: Settings) => void) => ReactNode;
}) {
  const { items } = props;
  const set = (i: number, next: Settings) => {
    props.onChange(items.map((x, j) => (j === i ? next : x)));
  };
  const move = (i: number, by: -1 | 1) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    if (x !== undefined) next.splice(i + by, 0, x);
    props.onChange(next);
  };
  return (
    <fieldset className={styles.styleGroup}>
      <legend>{props.label}</legend>
      {items.map((item, i) => (
        <div key={i} className={styles.fields} role="group" aria-label={props.itemName(i)}>
          <strong>{props.itemName(i)}</strong>
          {props.fields(item, (next) => {
            set(i, next);
          })}
          <div className={styles.elementActions}>
            <Button
              variant="secondary"
              isDisabled={i === 0}
              onPress={() => {
                move(i, -1);
              }}
            >
              {t("builder.element.move_up")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={i === items.length - 1}
              onPress={() => {
                move(i, 1);
              }}
            >
              {t("builder.element.move_down")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={items.length <= props.min}
              onPress={() => {
                props.onChange(items.filter((_, j) => j !== i));
              }}
            >
              {t("builder.element.remove")}
            </Button>
          </div>
        </div>
      ))}
      <Button
        variant="secondary"
        isDisabled={items.length >= props.max}
        onPress={() => {
          props.onChange([...items, props.fresh()]);
        }}
      >
        {t("builder.own.add_item")}
      </Button>
    </fieldset>
  );
}

/** A record's image or one of the site's, by its ID, with its description and caption. */
function PictureFields(props: {
  readonly picture: Settings;
  readonly caption: boolean;
  readonly onChange: (next: Settings) => void;
}) {
  const p = props.picture;
  const source = p.mediaId === undefined ? "record" : "media";
  const id = text(source === "record" ? p.recordId : p.mediaId);
  const optional = (key: string, v: string) => (v.trim() === "" ? {} : { [key]: v });
  const rest = (description: string, caption: string) => ({
    description,
    ...(props.caption ? optional("caption", caption) : {}),
  });
  return (
    <>
      <Choice
        label={t("builder.own.picture_source")}
        value={source}
        options={[
          { id: "record", label: t("builder.own.picture_record") },
          { id: "media", label: t("builder.own.picture_media") },
        ]}
        onChange={(v) => {
          props.onChange({
            [v === "media" ? "mediaId" : "recordId"]: id,
            ...rest(text(p.description), text(p.caption)),
          });
        }}
      />
      <TextInput
        label={t(
          source === "record" ? "builder.own.picture_record_id" : "builder.own.picture_media_id",
        )}
        value={id}
        onChange={(v) => {
          props.onChange({
            [source === "media" ? "mediaId" : "recordId"]: v.trim(),
            ...rest(text(p.description), text(p.caption)),
          });
        }}
      />
      <TextInput
        label={t("builder.own.picture_description")}
        help={t("builder.own.picture_description_help")}
        value={text(p.description)}
        maxLength={250}
        onChange={(v) => {
          props.onChange({ ...p, description: v });
        }}
      />
      {props.caption ? (
        <TextInput
          label={t("builder.own.picture_caption")}
          value={text(p.caption)}
          maxLength={500}
          onChange={(v) => {
            const others = Object.fromEntries(Object.entries(p).filter(([k]) => k !== "caption"));
            props.onChange(v.trim() === "" ? others : { ...others, caption: v });
          }}
        />
      ) : null}
    </>
  );
}

/** A panel's title and paragraphs (an accordion's or a tab's). */
function PanelFields(props: {
  readonly panel: Settings;
  readonly onChange: (next: Settings) => void;
}) {
  const paragraphs = Array.isArray(props.panel.paragraphs)
    ? (props.panel.paragraphs as unknown[]).map(text)
    : [];
  const [words, setWords] = useState(paragraphs.join("\n\n"));
  return (
    <>
      <TextInput
        label={t("builder.own.panel_title")}
        value={text(props.panel.title)}
        maxLength={120}
        onChange={(v) => {
          props.onChange({ ...props.panel, title: v });
        }}
      />
      <TextInput
        label={t("builder.own.panel_words")}
        help={t("builder.own.panel_words_help")}
        multiline
        value={words}
        onChange={(v) => {
          setWords(v);
          const parts = v
            .split(/\n\s*\n/)
            .map((p) => p.trim())
            .filter((p) => p !== "");
          props.onChange({ ...props.panel, paragraphs: parts.length === 0 ? [""] : parts });
        }}
      />
    </>
  );
}

/** The Content tab of one of the builder's own widgets. */
export function OwnWidgetFields(props: {
  readonly widget: WidgetNode;
  readonly pages: readonly SitePage[];
  readonly onChange: (settings: Settings) => void;
}) {
  const s = props.widget.settings;
  const set = (patch: Settings) => {
    props.onChange({ ...s, ...patch });
  };
  const without = (key: string): Settings =>
    Object.fromEntries(Object.entries(s).filter(([k]) => k !== key));
  switch (props.widget.widget) {
    case "button":
      return (
        <div className={styles.fields}>
          <TextInput
            label={t("builder.own.button_label")}
            value={text(s.label)}
            maxLength={60}
            onChange={(v) => {
              set({ label: v });
            }}
          />
          <LinkTarget
            label={t("builder.own.goes_to")}
            link={s.link as Link}
            pages={props.pages}
            onChange={(link) => {
              set({ link });
            }}
          />
          <Choice
            label={t("builder.own.button_look")}
            value={text(s.look) || "primary"}
            options={[
              { id: "primary", label: t("builder.own.look_primary") },
              { id: "secondary", label: t("builder.own.look_secondary") },
            ]}
            onChange={(v) => {
              props.onChange(v === "secondary" ? { ...s, look: v } : without("look"));
            }}
          />
        </div>
      );
    case "spacer":
      return (
        <Choice
          label={t("builder.own.spacer_size")}
          value={text(s.size) || "4"}
          options={["1", "2", "3", "4", "5", "6", "7", "8"].map((v) => ({
            id: v,
            label: tokenLabel("paddingTop", v),
          }))}
          onChange={(v) => {
            set({ size: v });
          }}
        />
      );
    case "divider":
      return <p className={records.meta}>{t("builder.own.divider_help")}</p>;
    case "gallery":
      return (
        <div className={styles.fields}>
          <TextInput
            label={t("builder.own.heading_optional")}
            value={text(s.heading)}
            maxLength={200}
            onChange={(v) => {
              props.onChange(v.trim() === "" ? without("heading") : { ...s, heading: v });
            }}
          />
          <Items
            label={t("builder.own.pictures")}
            items={list(s.items)}
            min={1}
            max={24}
            fresh={() => ({ recordId: "", description: "" })}
            itemName={(i) => t("builder.own.picture_n", { n: i + 1 })}
            onChange={(items) => {
              set({ items });
            }}
            fields={(item, change) => <PictureFields picture={item} caption onChange={change} />}
          />
        </div>
      );
    case "video": {
      const provider = s.provider === "vimeo" ? "vimeo" : "youtube";
      const transcript = s.transcript as Link | undefined;
      return (
        <div className={styles.fields}>
          <Choice
            label={t("builder.own.video_provider")}
            value={provider}
            options={[
              { id: "youtube", label: t("builder.own.youtube") },
              { id: "vimeo", label: t("builder.own.vimeo") },
            ]}
            onChange={(v) => {
              set({ provider: v === "vimeo" ? "vimeo" : "youtube" });
            }}
          />
          <TextInput
            label={t("builder.own.video_address")}
            help={t("builder.own.video_address_help")}
            value={text(s.videoId)}
            onChange={(v) => {
              set(videoOf(v, provider));
            }}
          />
          <TextInput
            label={t("builder.own.video_title")}
            help={t("builder.own.video_title_help")}
            value={text(s.title)}
            maxLength={200}
            onChange={(v) => {
              set({ title: v });
            }}
          />
          <Choice
            label={t("builder.own.video_transcript")}
            value={transcript === undefined ? "none" : "link"}
            options={[
              { id: "none", label: t("builder.own.video_transcript_none") },
              { id: "link", label: t("builder.own.video_transcript_link") },
            ]}
            onChange={(v) => {
              props.onChange(
                v === "link" ? { ...s, transcript: { type: "home" } } : without("transcript"),
              );
            }}
          />
          {transcript === undefined ? (
            <p className={records.meta}>{t("builder.own.video_transcript_help")}</p>
          ) : (
            <LinkTarget
              label={t("builder.own.transcript_goes_to")}
              link={transcript}
              pages={props.pages}
              onChange={(link) => {
                set({ transcript: link });
              }}
            />
          )}
        </div>
      );
    }
    case "accordion":
    case "tabs": {
      const tabs = props.widget.widget === "tabs";
      return (
        <Items
          label={t(tabs ? "builder.own.tabs" : "builder.own.panels")}
          items={list(s.items)}
          min={tabs ? 2 : 1}
          max={tabs ? 8 : 20}
          fresh={() => ({ title: "", paragraphs: [""] })}
          itemName={(i) => t(tabs ? "builder.own.tab_n" : "builder.own.panel_n", { n: i + 1 })}
          onChange={(items) => {
            set({ items });
          }}
          fields={(item, change) => <PanelFields panel={item} onChange={change} />}
        />
      );
    }
    case "icons":
      return (
        <Items
          label={t("builder.own.icon_lines")}
          items={list(s.items)}
          min={1}
          max={20}
          fresh={() => ({ icon: "catalog-card", text: "" })}
          itemName={(i) => t("builder.own.icon_n", { n: i + 1 })}
          onChange={(items) => {
            set({ items });
          }}
          fields={(item, change) => <IconLine item={item} onChange={change} />}
        />
      );
    case "hero": {
      const button = s.button as { label?: unknown; link?: Link } | undefined;
      return (
        <div className={styles.fields}>
          <TextInput
            label={t("builder.own.hero_heading")}
            value={text(s.heading)}
            maxLength={200}
            onChange={(v) => {
              set({ heading: v });
            }}
          />
          <TextInput
            label={t("builder.own.hero_text")}
            multiline
            value={text(s.text)}
            maxLength={500}
            onChange={(v) => {
              props.onChange(v.trim() === "" ? without("text") : { ...s, text: v });
            }}
          />
          <PictureFields
            picture={(s.picture as Settings | undefined) ?? {}}
            caption={false}
            onChange={(picture) => {
              set({ picture });
            }}
          />
          <p className={records.meta}>{t("builder.own.hero_help")}</p>
          <Choice
            label={t("builder.own.hero_button")}
            value={button === undefined ? "none" : "button"}
            options={[
              { id: "none", label: t("builder.own.hero_button_none") },
              { id: "button", label: t("builder.own.hero_button_one") },
            ]}
            onChange={(v) => {
              props.onChange(
                v === "button"
                  ? {
                      ...s,
                      button: { label: t("builder.own.button_default"), link: { type: "home" } },
                    }
                  : without("button"),
              );
            }}
          />
          {button === undefined ? null : (
            <>
              <TextInput
                label={t("builder.own.button_label")}
                value={text(button.label)}
                maxLength={60}
                onChange={(v) => {
                  set({ button: { ...button, label: v } });
                }}
              />
              <LinkTarget
                label={t("builder.own.goes_to")}
                link={button.link ?? { type: "home" }}
                pages={props.pages}
                onChange={(link) => {
                  set({ button: { ...button, link } });
                }}
              />
            </>
          )}
        </div>
      );
    }
    default:
      return null;
  }
}

/** One line of an icon list: its icon (chosen from the artifact icons) and its words. */
function IconLine(props: { readonly item: Settings; readonly onChange: (next: Settings) => void }) {
  const [open, setOpen] = useState(false);
  const icon = text(props.item.icon);
  const has = isArtifactIconId(icon);
  return (
    <>
      <div className={styles.elementActions}>
        {has ? <ArtifactIcon id={icon} size={32} /> : null}
        <span>{has ? artifactIcon(icon).name : t("builder.own.icon_none")}</span>
        <Button
          variant="secondary"
          expanded={open}
          onPress={() => {
            setOpen((old) => !old);
          }}
        >
          {open ? t("builder.library.close") : t("builder.own.icon_change")}
        </Button>
      </div>
      {open ? (
        <IconPicker
          label={t("builder.own.icon_picker")}
          value={has ? icon : ""}
          onChange={(id) => {
            if (id !== "") props.onChange({ ...props.item, icon: id });
            setOpen(false);
          }}
        />
      ) : null}
      <TextInput
        label={t("builder.own.icon_text")}
        value={text(props.item.text)}
        maxLength={200}
        onChange={(v) => {
          props.onChange({ ...props.item, text: v });
        }}
      />
    </>
  );
}
