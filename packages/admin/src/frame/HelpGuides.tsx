/**
 * What the Help button asks (S-3320, John, 2026-12-29): help with this page,
 * named before it is chosen, or the full help; and under those, a ticket
 * (S-3310). Loaded, with the guides, when
 * Help is first pressed.
 */
import { Header, Menu, MenuItem, MenuSection, Separator, Text } from "react-aria-components";
import { useLocation, useNavigate } from "react-router";
import css from "../help/help.module.css";
import { findTopic, shortTitle } from "../help/guides";
import { topicFor } from "../help/places";
import { useGuides } from "../help/useGuides";
import { t } from "../i18n";
import styles from "./Frame.module.css";

export default function HelpGuides(props: {
  readonly systemAdmin: boolean;
  readonly onPage: () => void;
  readonly onFull: (topic: string) => void;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { guides } = useGuides(props.systemAdmin);
  const topic = topicFor(pathname, props.systemAdmin);
  const found = guides === undefined ? undefined : findTopic(guides, topic);
  return (
    <Menu
      className={styles.menu}
      onAction={(key) => {
        if (key === "page") props.onPage();
        if (key === "full") props.onFull(topic);
      }}
    >
      <MenuSection>
        <Header className={css.ask}>{t("help.ask")}</Header>
        {pathname === "/help" ? null : (
          <MenuItem
            id="page"
            className={`${styles.menuItem} ${css.choice}`}
            textValue={t("help.this_page")}
          >
            <Text slot="label">{t("help.this_page")}</Text>
            <Text slot="description" className={css.choiceMore} lang="en">
              {found === undefined
                ? ""
                : found.topic === found.guide.topics[0]
                  ? found.topic.title
                  : `${shortTitle(found.guide)}: ${found.topic.title}`}
            </Text>
          </MenuItem>
        )}
        <MenuItem
          id="full"
          className={`${styles.menuItem} ${css.choice}`}
          textValue={t("help.full")}
        >
          <Text slot="label">{t("help.full")}</Text>
          <Text slot="description" className={css.choiceMore}>
            {t("help.full_more")}
          </Text>
        </MenuItem>
      </MenuSection>
      <Separator className={styles.separator} />
      <MenuItem
        id="report"
        className={styles.menuItem}
        onAction={() => {
          // Where they were, for them to keep or change on the form.
          const place = document.querySelector("main h1")?.textContent.trim().slice(0, 200) ?? "";
          void navigate("/tickets/new", { state: { place } });
        }}
      >
        {t("tickets.report")}
      </MenuItem>
      <MenuItem
        id="tickets"
        className={styles.menuItem}
        onAction={() => {
          void navigate("/tickets");
        }}
      >
        {t("tickets.title")}
      </MenuItem>
    </Menu>
  );
}
