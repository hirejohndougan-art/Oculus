/**
 * What the Help button asks (S-3320, John, 2026-12-29): help with this page,
 * named before it is chosen, or the full help. Loaded, with the guides, when
 * Help is first pressed.
 */
import { Header, Menu, MenuItem, MenuSection, Text } from "react-aria-components";
import { useLocation } from "react-router";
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
  const { pathname } = useLocation();
  const { guides } = useGuides(props.systemAdmin);
  const topic = topicFor(pathname, props.systemAdmin);
  const found = guides === undefined ? undefined : findTopic(guides, topic);
  return (
    <Menu
      className={styles.menu}
      aria-label={t("help.ask")}
      onAction={(key) => {
        if (key === "page") props.onPage();
        if (key === "full") props.onFull(topic);
      }}
    >
      <MenuSection>
        <Header className={styles.helpAsk}>{t("help.ask")}</Header>
        {pathname === "/help" ? null : (
          <MenuItem
            id="page"
            className={`${styles.menuItem} ${styles.helpChoice}`}
            textValue={t("help.this_page")}
          >
            <Text slot="label">{t("help.this_page")}</Text>
            <Text slot="description" className={styles.helpMore} lang="en">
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
          className={`${styles.menuItem} ${styles.helpChoice}`}
          textValue={t("help.full")}
        >
          <Text slot="label">{t("help.full")}</Text>
          <Text slot="description" className={styles.helpMore}>
            {t("help.full_more")}
          </Text>
        </MenuItem>
      </MenuSection>
    </Menu>
  );
}
