/**
 * Settings › Archivematica (T-144b6, D-548; system managers): where the
 * organization's own Archivematica is (its Dashboard and Storage Service,
 * each with a user and API key, the transfer source location Oculus's
 * transfer folder is read through, and the processing configuration), and
 * the finished bags (Settings › Bags) sent to it. The background job sends
 * a bag within a few minutes, follows the transfer and the ingest, and
 * links each file to what Archivematica preserved; this screen shows its
 * answers. A key is never shown again, only its last four characters.
 * The server decides everything. Fetched when opened (ArchivematicaLazy).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import styles from "../people/People.module.css";
import { BAGS_KEY, type BagsView } from "./Bags";

export const ARCHIVEMATICA_KEY = ["system", "preservation", "archivematica"] as const;

type TransferState =
  "copying" | "sending" | "transferring" | "ingesting" | "linking" | "done" | "failed";

interface TransferRow {
  readonly id: string;
  readonly bagId: string;
  readonly bagName: string;
  readonly contents: "public" | "full";
  readonly state: TransferState;
  readonly waitingForPerson: boolean;
  readonly askedAt: string;
  readonly aipUuid: string | null;
  readonly dipUuid: string | null;
  readonly lookingForDip: boolean;
  readonly sentFiles: number | null;
  readonly linkedFiles: number | null;
  readonly failure: string | null;
}

interface Settings {
  readonly enabled: boolean;
  readonly dashboardUrl: string;
  readonly dashboardUser: string;
  readonly dashboardKeyHint: string;
  readonly storageUrl: string;
  readonly storageUser: string;
  readonly storageKeyHint: string;
  readonly locationUuid: string;
  readonly locationPath: string;
  readonly processingConfig: string;
  readonly version: number;
  readonly folderSet: boolean;
}

export interface ArchivematicaView {
  readonly settings: Settings;
  readonly hosts: readonly string[];
  readonly privateAllowed: boolean;
  readonly folderProblem: string | null;
  readonly transfers: readonly TransferRow[];
}

const STATE_KEYS: Readonly<Record<TransferState, string>> = {
  copying: "preservation.archivematica.state.copying",
  sending: "preservation.archivematica.state.sending",
  transferring: "preservation.archivematica.state.transferring",
  ingesting: "preservation.archivematica.state.ingesting",
  linking: "preservation.archivematica.state.linking",
  done: "preservation.archivematica.state.done",
  failed: "preservation.archivematica.state.failed",
};

type Field =
  | "dashboardUrl"
  | "dashboardUser"
  | "dashboardKey"
  | "storageUrl"
  | "storageUser"
  | "storageKey"
  | "locationUuid"
  | "locationPath"
  | "processingConfig";

const FIELDS: readonly { readonly name: Field; readonly label: string; readonly secret?: true }[] =
  [
    { name: "dashboardUrl", label: "preservation.archivematica.dashboard_url" },
    { name: "dashboardUser", label: "preservation.archivematica.dashboard_user" },
    { name: "dashboardKey", label: "preservation.archivematica.dashboard_key", secret: true },
    { name: "storageUrl", label: "preservation.archivematica.storage_url" },
    { name: "storageUser", label: "preservation.archivematica.storage_user" },
    { name: "storageKey", label: "preservation.archivematica.storage_key", secret: true },
    { name: "locationUuid", label: "preservation.archivematica.location_uuid" },
    { name: "locationPath", label: "preservation.archivematica.location_path" },
    { name: "processingConfig", label: "preservation.archivematica.processing_config" },
  ];

function unfinished(state: TransferState): boolean {
  return state !== "done" && state !== "failed";
}

export function Archivematica() {
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("preservation.archivematica.reauth"));
  const [edits, setEdits] = useState<Partial<Record<Field, string>>>({});
  const [enabled, setEnabled] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [done, setDone] = useState<string>();
  const view = useQuery({
    queryKey: ARCHIVEMATICA_KEY,
    queryFn: () => api<ArchivematicaView>("/api/system/preservation/archivematica"),
    retry: false,
    // While a bag is on its way, look again now and then.
    refetchInterval: (query) =>
      query.state.data?.transfers.some((x) => unfinished(x.state)) === true ? 60_000 : false,
  });
  const bags = useQuery({
    queryKey: BAGS_KEY,
    queryFn: () => api<BagsView>("/api/system/preservation/bags"),
    retry: false,
  });

  const title = <h2 className={styles.panelTitle}>{t("preservation.archivematica.title")}</h2>;
  if (view.error instanceof ApiError && view.error.code === "not_permitted") {
    return (
      <>
        {title}
        <Note tone="amber">{t("preservation.archivematica.not_permitted")}</Note>
      </>
    );
  }
  if (view.error !== null) {
    return (
      <>
        {title}
        <Note tone="amber" alert>
          {t("preservation.archivematica.unreadable", { problem: problemText(view.error) })}
        </Note>
      </>
    );
  }
  const v = view.data;
  if (v === undefined) {
    return (
      <>
        {title}
        <p className={styles.muted} role="status">
          {t("common.loading")}
        </p>
      </>
    );
  }
  const s = v.settings;
  const on = enabled ?? s.enabled;
  const value = (name: Field): string =>
    edits[name] ?? (name === "dashboardKey" || name === "storageKey" ? "" : s[name]);
  const sending = v.transfers.some((x) => unfinished(x.state));
  const finishedBags = (bags.data?.bags ?? []).filter((b) => b.state === "done");

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setProblem(undefined);
    setDone(undefined);
    try {
      await reauth.run(async () => {
        try {
          setDone(await work());
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(
            error instanceof ApiError && error.code === "two_step_required"
              ? t("preservation.archivematica.two_step")
              : error instanceof ApiError && error.code === "conflict"
                ? t("preservation.archivematica.conflict")
                : error instanceof ApiError && error.code === "transfer_in_progress"
                  ? t("preservation.archivematica.one_at_a_time")
                  : problemText(error),
          );
        } finally {
          await queries.invalidateQueries({ queryKey: ARCHIVEMATICA_KEY });
        }
      });
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const body: Record<string, unknown> = { enabled: on, version: s.version };
    for (const f of FIELDS) {
      const text = value(f.name).trim();
      // A key left empty keeps the one saved.
      if (f.secret === true && text === "") continue;
      body[f.name] = text;
    }
    void run(async () => {
      await api("/api/system/preservation/archivematica/settings", { method: "PUT", body });
      setEdits({});
      setEnabled(undefined);
      return t("preservation.archivematica.saved");
    });
  }

  function sendBag(bagId: string) {
    void run(async () => {
      await api("/api/system/preservation/archivematica/transfers", { body: { bagId } });
      return t("preservation.archivematica.asked");
    });
  }

  return (
    <>
      {title}
      <p>{t("preservation.archivematica.lead")}</p>
      {v.hosts.length === 0 ? (
        <Note tone="amber">{t("preservation.archivematica.no_hosts")}</Note>
      ) : (
        <p className={styles.muted}>
          {t("preservation.archivematica.hosts", { hosts: v.hosts.join(", ") })}
          {v.privateAllowed ? ` ${t("preservation.archivematica.private_allowed")}` : ""}
        </p>
      )}
      {v.folderProblem === null ? null : (
        <Note tone="amber">
          {t("preservation.archivematica.folder_problem", { code: v.folderProblem })}
        </Note>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {done === undefined ? null : <Note tone="green">{done}</Note>}
      {reauth.form}

      <h3>{t("preservation.archivematica.settings_title")}</h3>
      <p>
        <label>
          <input
            type="checkbox"
            checked={on}
            onChange={(event) => {
              setEnabled(event.target.checked);
            }}
          />{" "}
          {t("preservation.archivematica.enabled")}
        </label>
      </p>
      {FIELDS.map((f) => (
        <p key={f.name}>
          <label>
            {t(f.label)}{" "}
            <input
              type={f.secret === true ? "password" : "text"}
              autoComplete={f.secret === true ? "new-password" : "off"}
              spellCheck={false}
              value={value(f.name)}
              placeholder={
                f.secret === true && s.version > 0
                  ? t("preservation.archivematica.key_saved", {
                      hint: f.name === "dashboardKey" ? s.dashboardKeyHint : s.storageKeyHint,
                    })
                  : undefined
              }
              onChange={(event) => {
                const text = event.target.value;
                setEdits((now) => ({ ...now, [f.name]: text }));
              }}
            />
          </label>
        </p>
      ))}
      <Button variant="primary" isDisabled={busy} onPress={save}>
        {t("preservation.archivematica.save")}
      </Button>

      <h3>{t("preservation.archivematica.send_title")}</h3>
      {!s.enabled || !s.folderSet ? (
        <p>{t("preservation.archivematica.send_unavailable")}</p>
      ) : finishedBags.length === 0 ? (
        <p>{t("preservation.archivematica.no_bags")}</p>
      ) : (
        <ul>
          {finishedBags.map((bag) => (
            <li key={bag.id}>
              <code>{bag.name}</code>{" "}
              {t(
                bag.contents === "full"
                  ? "preservation.archivematica.contents_full"
                  : "preservation.archivematica.contents_public",
              )}{" "}
              <Button
                variant="secondary"
                isDisabled={busy || sending}
                onPress={() => {
                  sendBag(bag.id);
                }}
              >
                {t("preservation.archivematica.send")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {sending ? (
        <p className={styles.muted}>{t("preservation.archivematica.one_at_a_time")}</p>
      ) : null}

      <h3>{t("preservation.archivematica.list_title")}</h3>
      {v.transfers.length === 0 ? (
        <p>{t("preservation.archivematica.none")}</p>
      ) : (
        <ul>
          {v.transfers.map((x) => (
            <li key={x.id}>
              <code>{x.bagName}</code>
              {": "}
              {t(STATE_KEYS[x.state])}
              {", "}
              {t("preservation.archivematica.asked_at", { when: new Date(x.askedAt) })}
              {x.waitingForPerson ? ` ${t("preservation.archivematica.waiting_for_person")}` : ""}
              {x.state === "failed"
                ? ` ${t("preservation.archivematica.failed_row", { code: x.failure ?? "" })}`
                : ""}
              {x.aipUuid !== null && x.state === "done" ? (
                <>
                  {" "}
                  {t("preservation.archivematica.done_row", {
                    linked: x.linkedFiles ?? 0,
                    sent: x.sentFiles ?? 0,
                  })}{" "}
                  {t("preservation.archivematica.aip")} <code>{x.aipUuid}</code>
                  {x.dipUuid !== null ? (
                    <>
                      {" "}
                      {t("preservation.archivematica.dip")} <code>{x.dipUuid}</code>
                    </>
                  ) : x.lookingForDip ? (
                    ` ${t("preservation.archivematica.looking_for_dip")}`
                  ) : (
                    ""
                  )}
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
