/**
 * An exhibit's review on its Publish tab (T-207f). Someone who may edit only
 * the exhibit sends it to a site manager, and reads the note of one who sent
 * it back. A site manager sees that it waits, whether it changed since, and
 * publishes it below or sends it back saying what to change.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { useSiteAbilities } from "../records/queries";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import { useExhibit, type ExhibitView } from "./ExhibitBar";
import { returnExhibit, sendExhibit } from "./reviewCalls";
import { sitePagesKey } from "./pageLists";

/** core's MAX_REVIEW_NOTE (the service checks it). */
const MAX_NOTE = 2000;

/** Whether the person may edit exhibits of the site and nothing else of it; undefined until it is known. */
export function useExhibitOnly(siteId: string): boolean | undefined {
  const { data, isError } = useSiteAbilities(siteId);
  // Unknown, it is as for a site manager: the server refuses what isn't theirs.
  return data === undefined ? (isError ? false : undefined) : data.exhibits === true;
}

const dayOf = (iso: string) => new Date(iso).toLocaleDateString(document.documentElement.lang);

/** Where the review stands, in words, with its note. */
function Standing(props: { readonly now: ExhibitView; readonly own: boolean }) {
  const { review } = props.now;
  if (review === undefined) return null;
  const { state, by, at, note, changedSince } = review;
  const who = { name: by, day: dayOf(at) };
  return (
    <Note tone={state === "sent" ? "blue" : "amber"}>
      {state === "sent"
        ? t(props.own ? "exhibit.review.sent_own" : "exhibit.review.sent", who)
        : t("exhibit.review.returned", who)}
      {changedSince && state === "sent" ? ` ${t("exhibit.review.changed_since")}` : null}
      {note === undefined ? null : (
        <>
          {" "}
          <q>{note}</q>
        </>
      )}
    </Note>
  );
}

function useNow(siteId: string, exhibitId: string) {
  const read = useExhibit(siteId, exhibitId);
  const queries = useQueryClient();
  return { read, refresh: () => queries.invalidateQueries({ queryKey: sitePagesKey(siteId) }) };
}

/** For someone who may edit only the exhibit: in place of publishing it. */
export function SendForReview(props: { readonly siteId: string; readonly exhibitId: string }) {
  const { siteId, exhibitId } = props;
  const { read, refresh } = useNow(siteId, exhibitId);
  const [note, setNote] = useState("");
  const now = read.data;
  const sending = useMutation({
    mutationFn: () =>
      sendExhibit(siteId, exhibitId, { note, ...(now === undefined ? {} : { tag: now.tag }) }),
    onSuccess: () => {
      setNote("");
    },
    onSettled: refresh,
  });
  if (now === undefined) {
    return read.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(read.error)}
      </Note>
    );
  }
  const waiting = now.review?.state === "sent" && !now.review.changedSince;
  return (
    <form
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        sending.mutate();
      }}
    >
      <p className={records.meta}>{t("exhibit.review.help")}</p>
      <div role="status">
        <Standing now={now} own />
        {now.nothing ? <Note tone="green">{t("exhibit.all_published")}</Note> : null}
      </div>
      {now.nothing || waiting ? null : (
        <>
          <TextInput
            label={t("exhibit.review.note")}
            help={t("exhibit.review.note_help")}
            multiline
            value={note}
            maxLength={MAX_NOTE}
            onChange={setNote}
          />
          <div className={settings.row}>
            <Button type="submit" variant="primary" isDisabled={sending.isPending}>
              {t("exhibit.review.send")}
            </Button>
          </div>
        </>
      )}
      <Problems error={sending.error} />
    </form>
  );
}

/** For a site manager: what waits for them, and sending it back. Nothing when nothing does. */
export function ReviewWaiting(props: { readonly siteId: string; readonly exhibitId: string }) {
  const { siteId, exhibitId } = props;
  const { read, refresh } = useNow(siteId, exhibitId);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const now = read.data;
  const sending = useMutation({
    mutationFn: () => returnExhibit(siteId, exhibitId, note, now?.tag ?? "d"),
    onSuccess: () => {
      setNote("");
      setOpen(false);
    },
    onSettled: refresh,
  });
  if (now?.review === undefined) return null;
  return (
    <div>
      <Standing now={now} own={false} />
      {now.review.state !== "sent" ? null : !open ? (
        <div className={settings.row}>
          <Button
            variant="secondary"
            onPress={() => {
              setOpen(true);
            }}
          >
            {t("exhibit.review.send_back")}
          </Button>
        </div>
      ) : (
        <form
          onSubmit={(event: SubmitEvent) => {
            event.preventDefault();
            sending.mutate();
          }}
        >
          <TextInput
            label={t("exhibit.review.what_to_change")}
            help={t("exhibit.review.what_to_change_help")}
            multiline
            isRequired
            value={note}
            maxLength={MAX_NOTE}
            onChange={setNote}
          />
          <div className={settings.row}>
            <Button
              type="submit"
              variant="primary"
              isDisabled={sending.isPending || note.trim() === ""}
            >
              {t("exhibit.review.send_back")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setOpen(false);
              }}
            >
              {t("exhibit.review.not_now")}
            </Button>
          </div>
          <Problems error={sending.error} />
        </form>
      )}
    </div>
  );
}
