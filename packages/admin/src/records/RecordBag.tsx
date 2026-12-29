/**
 * "Make a bag" on a record's screen (S-539, D-547; system managers): asks
 * the background job for a BagIt bag of this record and its files, or of an
 * archival unit with everything filed under it and its finding aid: as the
 * public sees it on this site, or, while full bags are on, with every field
 * and file. The finished bag is downloaded from Settings › Bags. Fetched
 * when shown (RecordBagLazy.tsx).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import { BAGS_KEY, type BagsView } from "../settings/Bags";
import { RecordPanel } from "./RecordPanel";
import styles from "./Records.module.css";

export default function RecordBag(props: { recordId: string; siteId: string; isUnit: boolean }) {
  const queries = useQueryClient();
  const me = useMe();
  const reauth = useReauthenticated(t("preservation.bags.reauth"));
  const [what, setWhat] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [asked, setAsked] = useState(false);
  const view = useQuery({
    queryKey: BAGS_KEY,
    queryFn: () => api<BagsView>("/api/system/preservation/bags"),
    retry: false,
    // One bag is made at a time: the button comes back once it is done (S-1889).
    refetchInterval: (query) =>
      query.state.data?.bags.some((b) => b.state === "waiting" || b.state === "building") === true
        ? 30_000
        : false,
  });
  const v = view.data;
  // Someone who can't make bags, or a server that can't: Settings › Bags says why.
  if (!v?.available) return null;

  const site = me.data?.sites.find((s) => s.siteId === props.siteId);
  const scopes = props.isUnit ? (["collection", "record"] as const) : (["record"] as const);
  const contents = [
    ...((site?.publicOrigin ?? null) === null ? [] : (["public"] as const)),
    ...(v.settings.fullBags ? (["full"] as const) : []),
  ];
  const choices = scopes.flatMap((scope) =>
    contents.map((held) => ({
      key: `${scope}:${held}`,
      label: t("preservation.bags.record.choice", { scope, contents: held }),
      body:
        held === "public"
          ? { scope, recordId: props.recordId, contents: held, siteId: props.siteId }
          : { scope, recordId: props.recordId, contents: held },
    })),
  );
  const chosen = choices.find((c) => c.key === what) ?? choices[0];
  const unfinished = v.bags.some((b) => b.state === "waiting" || b.state === "building");

  async function ask(body: Readonly<Record<string, string>>) {
    setBusy(true);
    setProblem(undefined);
    setAsked(false);
    try {
      await reauth.run(async () => {
        try {
          await api("/api/system/preservation/bags", { body });
          setAsked(true);
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(
            error instanceof ApiError && error.code === "bag_in_progress"
              ? t("preservation.bags.in_progress")
              : problemText(error),
          );
        }
        await queries.invalidateQueries({ queryKey: BAGS_KEY });
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <RecordPanel titleId="record-bag-title" title={t("preservation.bags.make_title")}>
      <p className={styles.meta}>
        {t(props.isUnit ? "preservation.bags.record.unit_lead" : "preservation.bags.record.lead")}
      </p>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {asked ? <Note tone="green">{t("preservation.bags.record.asked")}</Note> : null}
      {reauth.form}
      {chosen === undefined ? (
        <p>{t("preservation.bags.record.nothing_to_choose")}</p>
      ) : (
        <p>
          <label>
            {t("preservation.bags.what")}{" "}
            <select
              value={chosen.key}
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
          </label>{" "}
          <Button
            variant="secondary"
            isDisabled={busy || unfinished}
            onPress={() => void ask(chosen.body)}
          >
            {t("preservation.bags.make")}
          </Button>
        </p>
      )}
      {unfinished && !asked ? (
        <p className={styles.meta}>{t("preservation.bags.one_at_a_time")}</p>
      ) : null}
      <p>
        <TextLink href="/settings/bags">{t("preservation.bags.record.see_all")}</TextLink>
      </p>
    </RecordPanel>
  );
}
