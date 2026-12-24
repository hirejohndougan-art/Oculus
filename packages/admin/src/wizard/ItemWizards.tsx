/**
 * Move, Lend and Deaccession on an item's own page (S-931c), each opening
 * its wizard with this item already filled in, and the person's unfinished
 * ones that name it. For people who may change the record.
 */
import { Link as AriaLink } from "react-aria-components";
import ui from "../components/ui.module.css";
import { useSiteAbilities } from "../records/queries";
import styles from "../records/Records.module.css";
import { mayStart } from "./AreaWizards";
import { UnfinishedHere } from "./DraftList";
import { wizardsAt } from "./registry";
import { t } from "../i18n";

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

export default function ItemWizards(props: { readonly siteId: string; readonly recordId: string }) {
  const { siteId, recordId } = props;
  const abilities = useSiteAbilities(siteId).data;
  if (abilities === undefined) return null;
  const starts = wizardsAt("item")
    .filter((w) => mayStart(w.key, abilities))
    .sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  return (
    <>
      {starts.length === 0 ? null : (
        <div className={styles.actions} role="group" aria-label={t("wizard.here.with_this_item")}>
          {starts.map((w) => (
            <AriaLink
              key={w.key}
              className={`${ui.button} ${ui.secondary}`}
              href={`${w.path(siteId)}?item=${encodeURIComponent(recordId)}`}
            >
              {WORDS[w.key] ?? w.label}
            </AriaLink>
          ))}
        </div>
      )}
      <UnfinishedHere home="item" siteIds={[siteId]} recordId={recordId} />
    </>
  );
}
