/**
 * A research request becomes a booked visit in one step (S-616, D-649): on
 * a research request in Public submissions, the site's managers choose the
 * day and the person's agent record (and any objects asked for), and the
 * server books a research visit in Use of collections, its summary made
 * from what the visitor asked (`POST /api/collection-uses/from-request`). A
 * request already booked says so, with the way to the visits. The visitor's
 * email and phone number stay on the request and on their record. Loaded
 * only when opened.
 */
import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { BookedNoteLazy } from "../bookings/lazy";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { RecordPicker, type Picked } from "../records/RecordPicker";
import records from "../records/Records.module.css";
import { TextInput } from "../records/controls";
import settings from "../settings/Settings.module.css";
import { PickedList, problemOf } from "./parts";
import { withPicked, type UseView } from "./use-words";

/** Today in the browser's own time, `YYYY-MM-DD`. */
function today(): string {
  const now = new Date();
  return `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export default function BookVisit(props: {
  readonly siteId: string;
  readonly submissionId: string;
  readonly onDone: (text: string) => void;
}) {
  const { siteId, submissionId } = props;
  const queries = useQueryClient();
  const [date, setDate] = useState(today);
  const [person, setPerson] = useState<Picked>();
  const [objects, setObjects] = useState<readonly Picked[]>([]);
  const already = useQuery({
    queryKey: ["collection-uses", siteId, "from-request", submissionId],
    queryFn: () =>
      api<{ useId: string | null }>(
        `/api/collection-uses/from-request/${encodeURIComponent(submissionId)}`,
        { site: siteId },
      ),
  });
  const book = useMutation({
    mutationFn: () =>
      api<UseView>("/api/collection-uses/from-request", {
        method: "POST",
        body: {
          submissionId,
          date: date.trim(),
          personId: person?.id ?? "",
          objectIds: objects.map((o) => o.id),
        },
        site: siteId,
      }),
    onSuccess: async (view) => {
      await queries.invalidateQueries({ queryKey: ["collection-uses", siteId] });
      await queries.invalidateQueries({ queryKey: ["site", siteId, "submissions"] });
      props.onDone(t("admin.uses.book.done", { day: view.use.date }));
    },
  });
  const usesLink = `/sites/${encodeURIComponent(siteId)}/uses`;
  return (
    <section className={records.panel} aria-label={t("admin.uses.book.title")}>
      <h3 className={records.sectionTitle}>{t("admin.uses.book.title")}</h3>
      {already.data?.useId !== undefined && already.data.useId !== null ? (
        <>
          <Note tone="blue">{t("admin.uses.book.already")}</Note>
          <p>
            <Link to={usesLink}>{t("admin.uses.book.open_uses")}</Link>
          </p>
        </>
      ) : (
        <>
          <p className={records.meta}>{t("admin.uses.book.lead")}</p>
          <TextInput
            day
            label={t("admin.uses.form.date")}
            value={date}
            onChange={setDate}
            maxLength={10}
            isRequired
          />
          <RecordPicker
            label={t("admin.uses.book.person")}
            siteId={siteId}
            source="agents"
            value={person}
            onChange={setPerson}
          />
          <div role="group" aria-label={t("admin.uses.form.objects")}>
            <PickedList
              items={objects}
              none={t("admin.uses.form.none_objects")}
              onRemove={(id) => {
                setObjects(objects.filter((o) => o.id !== id));
              }}
            />
            <RecordPicker
              label={t("admin.uses.form.find_object")}
              siteId={siteId}
              kinds={["object", "archival_unit", "digital_asset"]}
              value={undefined}
              onChange={(picked) => {
                setObjects(withPicked(objects, picked));
              }}
            />
          </div>
          <BookedNoteLazy
            recordIds={objects.map((o) => o.id)}
            from={date}
            to={date}
            nameOf={(id) => objects.find((o) => o.id === id)?.title ?? t("admin.uses.unseen")}
          />
          <div aria-live="polite">
            {book.error === null ? null : (
              <Note tone="amber" alert>
                {problemOf(book.error)}
              </Note>
            )}
          </div>
          <div className={settings.row}>
            <Button
              isDisabled={book.isPending || person === undefined || date.trim() === ""}
              onPress={() => {
                book.mutate();
              }}
            >
              {t("admin.uses.book.save")}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
