/**
 * Settings › Bags (T-144b5, D-547; system managers): ask for a BagIt bag
 * of what a public site shows, or (when the organization allows full bags,
 * John's answer 6) of every record and file; see the bags asked for and
 * download a finished one in parts. Bags are made by the background job
 * within a few minutes, never while the page waits, and kept 14 days. A
 * finished bag can be checked (S-593): its checksums, its completeness and
 * its METS and PREMIS files, by the background job too. The server decides everything; this screen shows its answers. Fetched when
 * opened (BagsLazy.tsx).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import { useReauthenticated } from "../people/Reauth";
import styles from "../people/People.module.css";
import settings from "./Settings.module.css";

export const BAGS_KEY = ["system", "preservation", "bags"] as const;

type BagState = "waiting" | "building" | "done" | "failed" | "removed";

interface BagRow {
  readonly id: string;
  readonly name: string;
  readonly scope: "record" | "collection" | "site";
  readonly recordId: string | null;
  readonly siteId: string | null;
  readonly contents: "public" | "full";
  readonly state: BagState;
  readonly askedAt: string;
  readonly finishedAt: string | null;
  readonly records: number;
  readonly payloadFiles: number;
  readonly bytes: number | null;
  readonly failure: string | null;
  readonly parts: number | null;
  /** Its latest check (S-593); absent from an older server. */
  readonly check?: BagCheckRow | null;
}

interface BagCheckRow {
  readonly state: "waiting" | "passed" | "problems" | "failed";
  readonly finishedAt: string | null;
  readonly done: number;
  readonly total: number;
  readonly problems: readonly {
    readonly code: string;
    readonly path?: string;
    readonly detail?: string;
  }[];
  readonly problemCount: number;
  readonly tooLarge: number;
  readonly failure: string | null;
}

const PROBLEM_KEYS: Readonly<Record<string, string>> = {
  unreadable: "preservation.bag_check.problem.unreadable",
  unsafe_path: "preservation.bag_check.problem.unsafe_path",
  listed_twice: "preservation.bag_check.problem.listed_twice",
  bad_bagit_txt: "preservation.bag_check.problem.bad_bagit_txt",
  no_manifest: "preservation.bag_check.problem.no_manifest",
  bad_manifest: "preservation.bag_check.problem.bad_manifest",
  missing_file: "preservation.bag_check.problem.missing_file",
  not_in_manifest: "preservation.bag_check.problem.not_in_manifest",
  manifest_not_in_tag_manifest: "preservation.bag_check.problem.manifest_not_in_tag_manifest",
  wrong_checksum: "preservation.bag_check.problem.wrong_checksum",
  wrong_total: "preservation.bag_check.problem.wrong_total",
  fetch_not_supported: "preservation.bag_check.problem.fetch_not_supported",
  bad_xml: "preservation.bag_check.problem.bad_xml",
  mets_wrong_file: "preservation.bag_check.problem.mets_wrong_file",
};

function problemWords(code: string): string {
  return Object.hasOwn(PROBLEM_KEYS, code) ? t(PROBLEM_KEYS[code] ?? "") : code;
}

/** What a check found, or how far it is. */
function CheckResult(props: { readonly check: BagCheckRow }) {
  const c = props.check;
  if (c.state === "waiting") {
    return (
      <p className={styles.muted} role="status">
        {t("preservation.bag_check.waiting", {
          percent: c.total === 0 ? 0 : Math.floor((100 * c.done) / c.total),
        })}
      </p>
    );
  }
  if (c.state === "failed") {
    return (
      <Note tone="amber">{t("preservation.bag_check.failed", { failure: c.failure ?? "" })}</Note>
    );
  }
  const when = new Date(c.finishedAt ?? 0);
  return (
    <>
      <Note tone={c.state === "passed" ? "green" : "amber"}>
        {c.state === "passed"
          ? t("preservation.bag_check.passed", { when })
          : t("preservation.bag_check.problems", { when, count: c.problemCount })}
      </Note>
      {c.problems.length === 0 ? null : (
        <ul>
          {c.problems.map((p, i) => (
            <li key={`${p.code}|${p.path ?? ""}|${String(i)}`}>
              {[problemWords(p.code), p.path, p.detail]
                .filter((s) => s !== undefined && s !== "")
                .join(" · ")}
            </li>
          ))}
        </ul>
      )}
      {c.problemCount > c.problems.length ? (
        <p className={styles.muted}>
          {t("preservation.bag_check.more", { count: c.problemCount - c.problems.length })}
        </p>
      ) : null}
      {c.tooLarge > 0 ? (
        <p className={styles.muted}>
          {t("preservation.bag_check.too_large", { count: c.tooLarge })}
        </p>
      ) : null}
    </>
  );
}

export interface BagsView {
  readonly settings: { readonly fullBags: boolean; readonly version: number };
  readonly available: boolean;
  readonly partBytes: number;
  readonly bags: readonly BagRow[];
}

const STATE_KEYS: Readonly<Record<BagState, string>> = {
  waiting: "preservation.bags.state.waiting",
  building: "preservation.bags.state.building",
  done: "preservation.bags.state.done",
  failed: "preservation.bags.state.failed",
  removed: "preservation.bags.state.removed",
};

function size(bytes: number): string {
  if (bytes < 1024 * 1024)
    return t("admin.settings.bags.value_kb", { value: Math.max(1, Math.round(bytes / 1024)) });
  if (bytes < 1024 * 1024 * 1024)
    return t("admin.settings.bags.to_fixed_mb", { toFixed: (bytes / (1024 * 1024)).toFixed(1) });
  return t("admin.settings.bags.to_fixed_gb", {
    toFixed: (bytes / (1024 * 1024 * 1024)).toFixed(1),
  });
}

export function Bags() {
  const queries = useQueryClient();
  const me = useMe();
  const reauth = useReauthenticated(t("preservation.bags.reauth"));
  const [what, setWhat] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [done, setDone] = useState<string>();
  const view = useQuery({
    queryKey: BAGS_KEY,
    queryFn: () => api<BagsView>("/api/system/preservation/bags"),
    retry: false,
    // While a bag is being made or checked, look again now and then.
    refetchInterval: (query) =>
      query.state.data?.bags.some(
        (b) => b.state === "waiting" || b.state === "building" || b.check?.state === "waiting",
      ) === true
        ? 30_000
        : false,
  });

  const title = (
    <SettingsTitle className={styles.panelTitle}>{t("preservation.bags.title")}</SettingsTitle>
  );
  if (view.error instanceof ApiError && view.error.code === "not_permitted") {
    return (
      <>
        {title}
        <Note tone="amber">{t("preservation.bags.not_permitted")}</Note>
      </>
    );
  }
  // A look again that failed leaves what is there, and what is being typed (S-1887).
  if (view.error !== null && view.data === undefined) {
    return (
      <>
        {title}
        <Note tone="amber" alert>
          {t("preservation.bags.unreadable", { problem: problemText(view.error) })}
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

  const sites = (me.data?.sites ?? []).filter(
    (s) => s.organizationId === me.data?.organizationId && (s.publicOrigin ?? null) !== null,
  );
  const siteNames = new Map(sites.map((s) => [s.siteId, s.siteName]));
  const choices = [
    ...sites.map((s) => ({
      key: `site:${s.siteId}`,
      label: t("preservation.bags.what.site", { site: s.siteName }),
    })),
    ...(v.settings.fullBags ? [{ key: "full", label: t("preservation.bags.what.full") }] : []),
  ];
  const chosen = choices.some((c) => c.key === what) ? what : (choices[0]?.key ?? "");
  const unfinished = v.bags.some((b) => b.state === "waiting" || b.state === "building");

  async function send(work: () => Promise<string>) {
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
            error instanceof ApiError && error.code === "bag_in_progress"
              ? t("preservation.bags.in_progress")
              : error instanceof ApiError && error.code === "conflict"
                ? t("preservation.bags.conflict")
                : problemText(error),
          );
        } finally {
          await queries.invalidateQueries({ queryKey: BAGS_KEY });
        }
      });
    } finally {
      setBusy(false);
    }
  }

  function ask() {
    const body =
      chosen === "full"
        ? { scope: "site", contents: "full" }
        : { scope: "site", contents: "public", siteId: chosen.slice("site:".length) };
    void send(async () => {
      await api("/api/system/preservation/bags", { body });
      return t("preservation.bags.asked");
    });
  }

  function check(id: string) {
    void send(async () => {
      await api(`/api/system/preservation/bags/${id}/check`, { body: {} });
      return t("preservation.bag_check.asked");
    });
  }

  function setFull(on: boolean) {
    void send(async () => {
      await api("/api/system/preservation/bags/settings", {
        method: "PUT",
        body: { fullBags: on, version: v?.settings.version ?? 0 },
      });
      return on ? t("preservation.bags.full_on") : t("preservation.bags.full_off");
    });
  }

  function whatText(bag: BagRow): string {
    if (bag.scope === "site") {
      return bag.contents === "full"
        ? t("preservation.bags.what.full")
        : t("preservation.bags.what.site", {
            site: siteNames.get(bag.siteId ?? "") ?? bag.siteId ?? "",
          });
    }
    return t("preservation.bags.what.record", {
      scope: bag.scope,
      contents: bag.contents,
      record: bag.recordId ?? "",
    });
  }

  return (
    <>
      {title}
      <p>{t("preservation.bags.lead")}</p>
      {!v.available ? <Note tone="amber">{t("preservation.bags.unavailable")}</Note> : null}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {done === undefined ? null : <Note tone="green">{done}</Note>}
      {reauth.form}

      <h3>{t("preservation.bags.make_title")}</h3>
      {choices.length === 0 ? (
        <p>{t("preservation.bags.nothing_to_choose")}</p>
      ) : (
        <div className={settings.row}>
          <label>
            {t("preservation.bags.what")}{" "}
            <select
              value={chosen}
              onChange={(event) => {
                setWhat(event.target.value);
              }}
            >
              {choices.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <Button variant="primary" isDisabled={busy || unfinished || !v.available} onPress={ask}>
            {t("preservation.bags.make")}
          </Button>
        </div>
      )}
      {unfinished ? <p className={styles.muted}>{t("preservation.bags.one_at_a_time")}</p> : null}

      <h3>{t("preservation.bags.full_title")}</h3>
      <p>
        {t(v.settings.fullBags ? "preservation.bags.full_is_on" : "preservation.bags.full_is_off")}
      </p>
      <Button
        variant="secondary"
        isDisabled={busy}
        onPress={() => {
          setFull(!v.settings.fullBags);
        }}
      >
        {t(v.settings.fullBags ? "preservation.bags.turn_off" : "preservation.bags.turn_on")}
      </Button>

      <h3>{t("preservation.bags.list_title")}</h3>
      {v.bags.length === 0 ? (
        <p>{t("preservation.bags.none")}</p>
      ) : (
        <ul>
          {v.bags.map((bag) => (
            <li key={bag.id}>
              <strong>{whatText(bag)}</strong>
              {": "}
              {t(STATE_KEYS[bag.state])}
              {", "}
              {t("preservation.bags.asked_at", { when: new Date(bag.askedAt) })}
              {bag.state === "done" && bag.bytes !== null
                ? ` ${t("preservation.bags.done_row", {
                    records: bag.records,
                    files: bag.payloadFiles,
                    size: size(bag.bytes),
                  })}`
                : ""}
              {bag.state === "failed"
                ? ` ${t("preservation.bags.failed_row", { code: bag.failure ?? "" })}`
                : ""}
              {bag.state === "done" && bag.parts !== null ? (
                <span>
                  {" "}
                  {Array.from({ length: bag.parts }, (_, i) => (
                    <a
                      key={i}
                      style={{ marginInlineEnd: "0.75em" }}
                      href={`/api/system/preservation/bags/${bag.id}/parts/${String(i + 1)}`}
                      download
                    >
                      {bag.parts === 1
                        ? t("preservation.bags.download")
                        : t("preservation.bags.download_part", {
                            part: i + 1,
                            parts: bag.parts ?? 1,
                          })}
                    </a>
                  ))}
                  {bag.check === undefined || bag.check?.state === "waiting" ? null : (
                    <Button
                      variant="secondary"
                      isDisabled={busy}
                      aria-label={t("preservation.bag_check.ask_for", { what: whatText(bag) })}
                      onPress={() => {
                        check(bag.id);
                      }}
                    >
                      {t("preservation.bag_check.ask")}
                    </Button>
                  )}
                </span>
              ) : null}
              {bag.state !== "done" || bag.check == null ? null : <CheckResult check={bag.check} />}
            </li>
          ))}
        </ul>
      )}
      <p className={styles.muted}>{t("preservation.bags.kept")}</p>
    </>
  );
}
