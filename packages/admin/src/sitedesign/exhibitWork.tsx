/** What the tabs of an exhibit's workspace share (T-207d): the exhibit held there, and saving it. */
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import type { Exhibit } from "./exhibits";
import type { PageChanges } from "./pageLists";
import { SaveProblems } from "./SaveProblems";

/** The exhibit as it is held here, and how a tab changes it. */
export interface ExhibitWork {
  readonly siteId: string;
  readonly exhibit: Exhibit;
  /**
   * The person may edit this exhibit and nothing else of the site (T-207f):
   * what only a site manager may do isn't offered. The server refuses it.
   */
  readonly exhibitOnly: boolean;
  /** Saves a change of it, with whatever else goes with it; refused, it rejects with why. */
  readonly save: (exhibit: SavedExhibit, more?: Partial<PageChanges>) => Promise<void>;
  /**
   * Changes a part of it as it is by then (S-2950): what two forms on one
   * screen save by themselves goes one after the other, each on the last.
   */
  readonly change: (part: (now: Exhibit) => Exhibit) => Promise<void>;
  /** Reads it again, in place of what is held here. */
  readonly reload: () => Promise<void>;
}

/** An exhibit as sent: a header of `"site"` asks for one of its own, made from the site's (D-1052). */
export type SavedExhibit = Omit<Exhibit, "header"> & {
  readonly header?: Exhibit["header"] | "site";
};

/** What a save said, and its button. */
export function Saving(props: {
  readonly error: unknown;
  readonly saved: boolean;
  readonly busy: boolean;
  readonly reload: () => Promise<void>;
  readonly words: string;
}) {
  return (
    <>
      <SaveProblems error={props.error} onReload={props.reload} />
      <div aria-live="polite">
        {props.saved ? <Note tone="green">{t("exhibit.saved")}</Note> : null}
      </div>
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={props.busy}>
          {props.words}
        </Button>
      </div>
    </>
  );
}
