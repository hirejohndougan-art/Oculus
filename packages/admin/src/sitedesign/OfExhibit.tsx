/**
 * On the site's Menus and Headers and Footers (T-207a, T-207d): these are
 * the site's; an exhibit's own are on its workspace, opened from here by
 * the exhibit's name. Nothing while the site has no exhibits.
 */
import { useNavigate } from "react-router";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { PartPicker } from "./PartPicker";
import { usePagesSummary } from "./pageLists";

export function OfExhibit(props: { readonly siteId: string; readonly tab: "header" | "menus" }) {
  const { siteId, tab } = props;
  const summary = usePagesSummary(siteId);
  const go = useNavigate();
  if ((summary.data?.exhibits ?? 0) === 0) return null;
  return (
    <div className={records.panel}>
      <PartPicker
        siteId={siteId}
        kind="exhibit"
        label={t(`exhibit.of.${tab}`)}
        help={t("exhibit.of.help")}
        value=""
        onChange={(id) => {
          void go(`/sites/${siteId}/design/exhibits/${id}/${tab}`);
        }}
      />
    </div>
  );
}
