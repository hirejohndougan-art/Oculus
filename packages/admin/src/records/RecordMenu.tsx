/**
 * More, at the top of a record (T-204e): what is done with the whole record
 * and not every day, in one menu. Printing, moving, lending and deaccessioning
 * it (the wizards open with it filled in, S-931c), a copy, and deleting it.
 * Each is there only for someone who may do it.
 */
import { useNavigate } from "react-router";
import { Button as AriaButton, Menu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
import ui from "../components/ui.module.css";
import frame from "../frame/Frame.module.css";
import { t } from "../i18n";
import { mayStart } from "../wizard/AreaWizards";
import { wizardsAt } from "../wizard/registry";
import { useSiteAbilities } from "./queries";
import styles from "./Records.module.css";

/** In the order a person looks for them. */
const ORDER = ["move-objects", "add-loan", "deaccession"];
const WORDS: Readonly<Record<string, string>> = {
  get "move-objects"() {
    return t("wizard.here.move");
  },
  get "add-loan"() {
    return t("wizard.here.lend");
  },
  get deaccession() {
    return t("wizard.here.deaccession");
  },
};

export default function RecordMenu(props: {
  readonly siteId: string;
  readonly recordId: string;
  /** The wizards about an item: only for an object the person may change. */
  readonly wizards: boolean;
  readonly isDisabled: boolean;
  readonly onPrint: () => void;
  readonly onDuplicate?: (() => void) | undefined;
  readonly onDelete?: (() => void) | undefined;
}) {
  const navigate = useNavigate();
  const abilities = useSiteAbilities(props.siteId).data;
  const starts =
    !props.wizards || abilities === undefined
      ? []
      : wizardsAt("item")
          .filter((w) => mayStart(w.key, abilities))
          .sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  const items: { id: string; label: string; act: () => void }[] = [
    { id: "print", label: t("printing.open"), act: props.onPrint },
    ...starts.map((w) => ({
      id: w.key,
      label: WORDS[w.key] ?? w.label,
      act: () =>
        void navigate(`${w.path(props.siteId)}?item=${encodeURIComponent(props.recordId)}`),
    })),
    ...(props.onDuplicate === undefined
      ? []
      : [
          {
            id: "duplicate",
            label: t("admin.records.record_editor.duplicate_this_record"),
            act: props.onDuplicate,
          },
        ]),
    ...(props.onDelete === undefined
      ? []
      : [
          {
            id: "delete",
            label: t("admin.records.record_editor.delete_this_record"),
            act: props.onDelete,
          },
        ]),
  ];
  return (
    <MenuTrigger>
      <AriaButton
        className={`${ui.button} ${ui.secondary} ${styles.moreButton}`}
        isDisabled={props.isDisabled}
      >
        {t("records.more")}
      </AriaButton>
      <Popover className={frame.popover} placement="bottom end">
        <Menu
          className={frame.menu}
          onAction={(key) => {
            items.find((item) => item.id === key)?.act();
          }}
        >
          {items.map((item) => (
            <MenuItem key={item.id} id={item.id} className={frame.menuItem}>
              {item.label}
            </MenuItem>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
