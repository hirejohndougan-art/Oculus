/**
 * What is in a header (T-206a), as Design › Headers and Footers shows it:
 * the elements in order, moved, reworded, taken out and added. The main
 * menu is locked. The page builder edits the same header, for everything
 * else about it (its rows, spacing and colors).
 */
import { useState } from "react";
import type { BlueprintPage } from "@oculus/core/blueprint";
import { Button } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { asBuilt } from "../builder/pages";
import { ArrangeList } from "./ArrangeList";
import {
  addWidget,
  additionOf,
  headerWidgets,
  isLockedWidget,
  moveWidget,
  nameOfWidget,
  removeWidget,
  withWords,
  wordsOf,
  type HeaderAddition,
} from "./headerElements";
import { useSecondaryMenus } from "./secondaryMenus";
import type { BuiltPart } from "./types";

const ADDITIONS: readonly (readonly [HeaderAddition, string | undefined, string])[] = [
  ["logo", "site-logo", "admin.sitedesign.header.logo_and_name"],
  ["name", "site-title", "admin.sitedesign.header.site_name"],
  ["search", "search-form", "admin.sitedesign.header.search_box"],
  ["text", undefined, "admin.sitedesign.header.text"],
  ["button", undefined, "admin.sitedesign.header.button"],
];

export default function HeaderElements(props: {
  readonly siteId: string;
  /** The header it starts from: made in the page builder's shape when it isn't, looking the same. */
  readonly start: BuiltPart;
  readonly onChange: (page: BlueprintPage) => void;
}) {
  const [page, setPage] = useState(() =>
    asBuilt(props.start as Parameters<typeof asBuilt>[0], "header"),
  );
  const onChange = (next: BlueprintPage) => {
    setPage(next);
    props.onChange(next);
  };
  const menus = useSecondaryMenus(props.siteId);
  const widgets = headerWidgets(page);
  const has = (type: string) => widgets.some((w) => w.widgetType === type);
  return (
    <>
      <p className={records.meta}>{t("admin.sitedesign.header.elements_help")}</p>
      <ArrangeList
        label={t("admin.sitedesign.header.elements")}
        items={widgets.map((widget) => {
          const words = wordsOf(widget);
          const name = nameOfWidget(widget, menus);
          return {
            id: widget.id,
            name,
            ...(isLockedWidget(page, widget.id)
              ? { locked: t("admin.sitedesign.header.menu_locked") }
              : {}),
            ...(words === undefined
              ? {}
              : {
                  more: (
                    <TextInput
                      label={t("admin.sitedesign.header.words", { name })}
                      value={words}
                      maxLength={200}
                      onChange={(next) => {
                        onChange(withWords(page, widget.id, next));
                      }}
                    />
                  ),
                }),
          };
        })}
        onMove={(from, to) => {
          onChange(moveWidget(page, from, to));
        }}
        onRemove={(id) => {
          onChange(removeWidget(page, id));
        }}
      />
      <p className={records.meta} id="header-add">
        {t("admin.sitedesign.header.add_to")}
      </p>
      <div className={settings.row} role="group" aria-labelledby="header-add">
        {ADDITIONS.filter(([, type]) => type === undefined || !has(type)).map(([kind, , label]) => (
          <Button
            key={kind}
            variant="secondary"
            onPress={() => {
              onChange(addWidget(page, additionOf(kind), kind === "logo"));
            }}
          >
            {t(label)}
          </Button>
        ))}
        {menus
          .filter(({ id }) => !widgets.some((w) => w.settings.menu === id))
          .map(({ id, name }) => (
            <Button
              key={id}
              variant="secondary"
              onPress={() => {
                onChange(addWidget(page, { widgetType: "nav-menu", settings: { menu: id } }));
              }}
            >
              {t("admin.sitedesign.header.menu_named", { name })}
            </Button>
          ))}
      </div>
    </>
  );
}
