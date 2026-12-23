/**
 * Choosing files already in Oculus (T-120): beside "Add files" on an item's
 * Files section, browse or search this site's scans and recordings, tick
 * one or more and link them to the item (each scan's `represents` becomes
 * the item). A scan that already represents another item asks first before
 * it is moved.
 *
 * Nothing here is new to the server: the list is the ordinary
 * `GET /api/records` (only what the person may see), and each link is an
 * ordinary `PUT /api/records/:id` that the server permits only for scans the
 * person may edit, so a refusal is shown beside that scan.
 */
import { useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { useQuery } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import settings from "../settings/Settings.module.css";
import { TextInput } from "./controls";
import { fileUrl } from "./FileViewer";
import { Thumbnail, VIEWABLE, servable, type FileListReply } from "./FilesPanel";
import type { ListedRecord, ReadRecordReply } from "./model";
import { useRecordTypes } from "./queries";
import styles from "./Records.module.css";
import { t } from "../i18n";

/** How many scans one search shows. */
const SHOWN = 50;

/** The scan record the server will accept: only what it keeps, with the new `represents`. */
export function relinked(record: ReadRecordReply["record"], itemId: string) {
  return {
    kind: record.kind,
    title: record.title,
    templateKey: record.templateKey,
    fields: record.fields,
    ...(record.recordTypeKey === undefined ? {} : { recordTypeKey: record.recordTypeKey }),
    ...(record.mediaType === undefined ? {} : { mediaType: record.mediaType }),
    represents: itemId,
  };
}

interface Props {
  readonly siteId: string;
  readonly recordId: string;
  /** The IDs of the item's scans already, which are not offered again. */
  readonly linked: ReadonlySet<string>;
  /** Called after scans were linked, to read the item's scans again. */
  readonly onLinked: () => Promise<unknown>;
}

interface Outcome {
  readonly id: string;
  readonly ok: boolean;
  readonly text: string;
}

export function ExistingScans(props: Props) {
  const { siteId, recordId } = props;
  const types = useRecordTypes(siteId);
  const [words, setWords] = useState("");
  const [found, setFound] = useState<readonly ListedRecord[]>();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [outcomes, setOutcomes] = useState<readonly Outcome[]>([]);
  const [moving, setMoving] = useState<readonly string[]>();

  async function search() {
    setBusy(true);
    setProblem(undefined);
    setOutcomes([]);
    setMoving(undefined);
    try {
      const q = words.trim();
      let records: ListedRecord[] = [];
      if (q !== "") {
        const query = new URLSearchParams({ q, limit: "100" });
        records = (
          await api<{ records: ListedRecord[] }>(`/api/records?${query.toString()}`, {
            site: siteId,
          })
        ).records.filter((r) => r.kind === "digital_asset");
      } else {
        // Without words: the newest scans of each type that holds them.
        const keys = (types.data ?? []).filter((t) => t.kind === "digital_asset").map((t) => t.key);
        const pages = await Promise.all(
          keys.map((type) => {
            const query = new URLSearchParams({ type, limit: String(SHOWN) });
            return api<{ records: ListedRecord[] }>(`/api/records?${query.toString()}`, {
              site: siteId,
            });
          }),
        );
        records = pages
          .flatMap((p) => p.records)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      }
      setFound(records.filter((r) => !props.linked.has(r.recordId)).slice(0, SHOWN));
      setChosen(new Set());
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  async function link(ids: readonly string[], confirmed: boolean) {
    setBusy(true);
    setProblem(undefined);
    try {
      const reads = new Map<string, ReadRecordReply>();
      for (const id of ids) {
        reads.set(
          id,
          await api<ReadRecordReply>(`/api/records/${encodeURIComponent(id)}`, { site: siteId }),
        );
      }
      const elsewhere = ids.filter((id) => {
        const represents = reads.get(id)?.record.represents;
        return represents !== undefined && represents !== recordId;
      });
      if (elsewhere.length > 0 && !confirmed) {
        setMoving(elsewhere);
        return;
      }
      setMoving(undefined);
      const done: Outcome[] = [];
      for (const id of ids) {
        const reply = reads.get(id);
        if (reply === undefined) continue;
        try {
          await api(`/api/records/${encodeURIComponent(id)}`, {
            method: "PUT",
            body: { record: relinked(reply.record, recordId) },
            ifMatch: reply.version,
            site: siteId,
          });
          done.push({ id, ok: true, text: t("admin.records.existing_scans.linked") });
        } catch (error) {
          done.push({
            id,
            ok: false,
            text:
              error instanceof ApiError && error.code === "not_permitted"
                ? t("admin.records.existing_scans.you_may_not_change_this_scan")
                : problemText(error),
          });
        }
      }
      setOutcomes(done);
      const ok = new Set(done.filter((d) => d.ok).map((d) => d.id));
      setFound((all) => all?.filter((r) => !ok.has(r.recordId)));
      setChosen(new Set());
      await props.onLinked();
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  const titleOf = (id: string) => found?.find((r) => r.recordId === id)?.title ?? id;
  const picked = [...chosen];

  return (
    <div
      className={styles.panel}
      role="group"
      aria-label={t("admin.records.existing_scans.choose_files_already_in_oculus")}
    >
      <form
        className={styles.actions}
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <TextInput
          label={t("admin.records.existing_scans.search_this_site_s_scans")}
          help={t("admin.records.existing_scans.words_from_a_title_or")}
          value={words}
          onChange={setWords}
          name="scan-q"
        />
        <Button variant="dark" type="submit" isDisabled={busy}>
          {t("admin.records.existing_scans.search")}
        </Button>
      </form>
      {problem === undefined ? null : <Note tone="amber">{problem}</Note>}
      {outcomes.length === 0 ? null : (
        <ul
          className={styles.uploads}
          aria-label={t("admin.records.existing_scans.result_of_linking")}
        >
          {outcomes.map((o) => (
            <li key={o.id} className={styles.upload}>
              <span className={styles.uploadName}>{titleOf(o.id)}</span>
              <span className={styles.meta}>{o.text}</span>
            </li>
          ))}
        </ul>
      )}
      {found === undefined ? null : found.length === 0 ? (
        <p className={styles.meta}>
          {t("admin.records.existing_scans.no_scans_or_recordings_found")}
        </p>
      ) : (
        <ul
          className={styles.uploads}
          aria-label={t("admin.records.existing_scans.scans_and_recordings_you_may")}
        >
          {found.map((r) => (
            <Choosable
              key={r.recordId}
              siteId={siteId}
              record={r}
              selected={chosen.has(r.recordId)}
              onChange={(on) => {
                setChosen((all) => {
                  const next = new Set(all);
                  if (on) next.add(r.recordId);
                  else next.delete(r.recordId);
                  return next;
                });
              }}
            />
          ))}
        </ul>
      )}
      {moving === undefined ? null : (
        <Note tone="amber">
          {t("admin.records.existing_scans.n_of_these_already_show_other", {
            count: moving.length,
            titleOf: titleOf(moving[0] ?? ""),
          })}
          <span className={styles.actions}>
            <Button
              variant="primary"
              isDisabled={busy}
              onPress={() => {
                void link(picked, true);
              }}
            >
              {t("admin.records.existing_scans.move_and_link")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setMoving(undefined);
              }}
            >
              {t("admin.records.existing_scans.cancel")}
            </Button>
          </span>
        </Note>
      )}
      {picked.length === 0 ? null : (
        <div className={styles.actions}>
          <Button
            variant="primary"
            isDisabled={busy}
            onPress={() => {
              void link(picked, false);
            }}
          >
            {t("admin.records.existing_scans.link_n_files_to_this_item", { picked: picked.length })}
          </Button>
        </div>
      )}
    </div>
  );
}

function Choosable(props: {
  readonly siteId: string;
  readonly record: ListedRecord;
  readonly selected: boolean;
  readonly onChange: (on: boolean) => void;
}) {
  const { record } = props;
  const files = useQuery({
    queryKey: ["record", record.recordId, "files"],
    queryFn: () =>
      api<FileListReply>(`/api/records/${encodeURIComponent(record.recordId)}/files`, {
        site: props.siteId,
      }),
    refetchOnWindowFocus: false,
  });
  const image = (files.data?.files ?? []).find((f) => VIEWABLE.has(f.mediaType) && servable(f));
  return (
    <li className={styles.upload}>
      <CheckboxField isSelected={props.selected} onChange={props.onChange}>
        <CheckboxButton className={settings.check}>
          <span className={settings.box} aria-hidden="true" />
          {record.title}
        </CheckboxButton>
      </CheckboxField>
      {image === undefined ? null : (
        <Thumbnail
          url={`${fileUrl(record.recordId, image.id, "thumbnail")}?size=small`}
          label={t("admin.records.existing_scans.image")}
        />
      )}
      <span className={styles.meta}>
        {record.state === "published"
          ? t("admin.records.existing_scans.published")
          : t("admin.records.existing_scans.draft")}
      </span>
    </li>
  );
}
