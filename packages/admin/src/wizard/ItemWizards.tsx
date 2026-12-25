/**
 * On an item's own page (S-931c), the person's unfinished wizards that name
 * it. Starting one (move, lend, deaccession) is in the page's More menu
 * (records/RecordMenu.tsx, T-204e).
 */
import { UnfinishedHere } from "./DraftList";

export default function ItemWizards(props: { readonly siteId: string; readonly recordId: string }) {
  return <UnfinishedHere home="item" siteIds={[props.siteId]} recordId={props.recordId} />;
}
