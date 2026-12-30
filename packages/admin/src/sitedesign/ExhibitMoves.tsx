/**
 * Moving an exhibit onto the site, off it and back (S-2940; John, 2026-12-27;
 * a draft published from the list, S-3390; John, 2026-12-30): to Past exhibits, to the Trash, back on the site, or erased for good. What
 * visitors would see changed, and anything that can't be undone, is asked
 * first, under the exhibit's own line in the list.
 */
import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import { confirmationOf, issuesOf, type Confirmation } from "../settings/templateForm";
import { readExhibit, useExhibit, type ExhibitView } from "./ExhibitBar";
import { dayInWords } from "./exhibitDays";
import styles from "./ExhibitsTab.module.css";
import { readPart, sitePagesKey, useSavePages, type ListedPart } from "./pageLists";
import type { Exhibit } from "./exhibits";
import { Unfinished } from "./Unfinished";

export type Move = "publish" | "past" | "trash" | "put-back" | "erase";

/** Sends one of them, for the exhibit as it is now. */
export async function moveExhibit(
  siteId: string,
  exhibitId: string,
  move: Move,
  confirm?: Confirmation["confirm"],
): Promise<void> {
  const { tag } = await readExhibit(siteId, exhibitId);
  const at = `/api/sites/${encodeURIComponent(siteId)}/exhibits/${encodeURIComponent(exhibitId)}`;
  if (move === "erase") await api(at, { method: "DELETE", ifMatchDraft: tag });
  else
    await api(`${at}/${move}`, {
      body: confirm === undefined ? {} : { confirm },
      ifMatchDraft: tag,
    });
}

/** Does it, then has the lists read again. */
export function useMove(siteId: string, done: () => void) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      move,
      confirm,
    }: {
      readonly id: string;
      readonly move: Move;
      readonly confirm?: Confirmation["confirm"];
    }) => moveExhibit(siteId, id, move, confirm),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: sitePagesKey(siteId) });
      done();
    },
  });
}

function questionOf(move: Move, part: ListedPart): { readonly ask: string; readonly say: string } {
  const { name } = part;
  switch (move) {
    case "publish":
      return { ask: t("exhibits.publish_sure", { name }), say: t("exhibits.publish_what") };
    case "past":
      return { ask: t("exhibits.past_sure", { name }), say: t("exhibits.past_what") };
    case "trash":
      return {
        ask: t("exhibits.delete_sure", { name }),
        say: t(part.live ? "exhibits.delete_live" : "exhibits.delete_unseen"),
      };
    case "put-back":
      return {
        ask: t("exhibits.back_sure", { name }),
        say:
          part.past === true && part.closesOn !== undefined
            ? t("exhibits.back_what_day", { day: dayInWords(part.closesOn) })
            : t("exhibits.back_what"),
      };
    case "erase":
      return { ask: t("exhibits.erase_sure", { name }), say: t("exhibits.erase_what") };
  }
}

const YES = {
  publish: "exhibits.publish_yes",
  past: "exhibits.past_yes",
  trash: "exhibits.delete_yes",
  "put-back": "exhibits.back_yes",
  erase: "exhibits.erase_yes",
} as const;

/**
 * What stands in the way of publishing a draft, or would be seen by visitors
 * unfinished (S-3390): the setup steps left, words still to write, and pages
 * still marked as drafts.
 */
function BeforePublishing(props: {
  readonly siteId: string;
  readonly part: ListedPart;
  readonly now: ExhibitView | undefined;
}) {
  const { siteId, part, now } = props;
  return (
    <>
      {part.setup === undefined ? null : <Note tone="amber">{t("exhibits.publish_setup")}</Note>}
      {now === undefined ? null : now.waits !== undefined ? (
        <Note tone="amber">{now.waits}</Note>
      ) : now.waiting > 0 ? (
        <Note tone="amber">{t("exhibits.publish_drafts", { count: now.waiting })}</Note>
      ) : null}
      {now === undefined ? null : <Unfinished siteId={siteId} exhibit={now.exhibit} />}
    </>
  );
}

/** Asks before a draft goes on the site, with what of it isn't finished (S-3390). */
export function AskPublish(props: Omit<Parameters<typeof AskMove>[0], "move" | "before">) {
  const { siteId, part } = props;
  const read = useExhibit(siteId, part.id);
  if (read.data === undefined && read.error === null)
    return (
      <div className={styles.asking}>
        <p role="status">{t("common.loading")}</p>
      </div>
    );
  return (
    <AskMove
      {...props}
      move="publish"
      before={<BeforePublishing siteId={siteId} part={part} now={read.data} />}
      // An opening page that is a draft: the server would only refuse.
      cannot={read.data?.waits !== undefined}
    />
  );
}

/** The question, with what it does, and its two buttons. */
export function AskMove(props: {
  readonly siteId: string;
  readonly part: ListedPart;
  readonly move: Move;
  readonly onDone: (done: boolean) => void;
  /** Said under the question. */
  readonly before?: ReactNode;
  /** It can't be done yet, as `before` says, so there is no yes. */
  readonly cannot?: boolean;
}) {
  const { siteId, part, move, onDone, before, cannot = false } = props;
  /** Deleting may leave the pages to the site; then there is nothing to put in the Trash. */
  const [withPages, setWithPages] = useState(true);
  const [warnings, setWarnings] = useState<Confirmation>();
  const moving = useMove(siteId, () => {
    onDone(true);
  });
  const save = useSavePages(siteId);
  const leaving = useMutation({
    mutationFn: async () => {
      const { version } = await readPart<Exhibit>(siteId, part.id);
      await save.mutateAsync({ remove: [part.id], versions: { [part.id]: version } });
    },
    onSuccess: () => {
      onDone(true);
    },
  });
  const go = (confirm?: Confirmation["confirm"]) => {
    if (move === "trash" && !withPages) {
      leaving.mutate();
      return;
    }
    moving.mutate(
      { id: part.id, move, ...(confirm === undefined ? {} : { confirm }) },
      {
        onError: (error) => {
          const asked =
            error instanceof ApiError && error.code === "confirmation_required"
              ? confirmationOf(issuesOf(error.body))
              : undefined;
          setWarnings(asked !== undefined && asked.confirm.length > 0 ? asked : undefined);
        },
      },
    );
  };
  const { ask, say } = questionOf(move, part);
  const busy = moving.isPending || leaving.isPending;
  const error = warnings === undefined ? (moving.error ?? leaving.error) : leaving.error;
  let more: ReactNode = before;
  if (warnings !== undefined) {
    more = (
      <div role="alert">
        <Note tone="amber">
          {t("admin.sitedesign.site_design.the_accessibility_check_found_things")}
          <ul className={records.issues}>
            {warnings.messages.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </Note>
      </div>
    );
  } else if (move === "trash") {
    more = (
      <CheckboxField isSelected={withPages} onChange={setWithPages}>
        <CheckboxButton className={settings.check}>
          <span className={settings.box} aria-hidden="true" />
          {t("exhibits.delete_pages", { count: part.pages ?? 0 })}
        </CheckboxButton>
      </CheckboxField>
    );
  }
  return (
    <div className={styles.asking} role="group" aria-label={ask}>
      <p role="status">
        <strong>{ask}</strong>
      </p>
      <p>
        {move === "trash" && !withPages
          ? t(part.live ? "exhibits.delete_only_live" : "exhibits.delete_only")
          : say}
      </p>
      {more}
      <div className={settings.row}>
        {cannot ? null : (
          <Button
            variant="primary"
            isDisabled={busy}
            onPress={() => {
              go(warnings?.confirm);
            }}
          >
            {t(
              warnings === undefined
                ? YES[move]
                : move === "publish"
                  ? "exhibits.publish_anyway"
                  : "exhibits.back_anyway",
            )}
          </Button>
        )}
        <Button
          variant="secondary"
          onPress={() => {
            onDone(false);
          }}
        >
          {t("exhibits.leave_it")}
        </Button>
      </div>
      <Problems error={error} />
    </div>
  );
}
