/**
 * "Ask GitHub now" on the Updates tab (T-125a, D-431): the server asks
 * GitHub at once for the newest commit on the branch the site follows and
 * says whether it is newer than the one the site runs. Nothing is installed
 * here: the update job does that ("Check for updates now", T-129). GitHub is
 * asked at most once a minute for the whole server; a second press within
 * the minute shows the last answer.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { when } from "../people/types";

/** What the last "Ask GitHub now" found (update-git-now.ts `GitCheckNow`). */
export interface GitCheckNow {
  readonly checkedAt: string;
  readonly branch: string;
  readonly latest: string | null;
  readonly running: string | null;
  readonly newer: boolean | null;
  readonly problem:
    | "github_unreachable"
    | "github_rate_limited"
    | "branch_not_found"
    | "bad_answer"
    | "checking"
    | null;
}

export function GitHubCheckNow(props: {
  readonly last: GitCheckNow | null;
  /** Where the status is cached, to read it again after an answer. */
  readonly statusKey: readonly unknown[];
}) {
  const queries = useQueryClient();
  const [answer, setAnswer] = useState<{ check: GitCheckNow; fresh: boolean } | null>(null);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const shown = answer?.check ?? props.last;
  async function ask() {
    setBusy(true);
    setProblem(undefined);
    try {
      const reply = await api<{ gitCheckNow: GitCheckNow; fresh: boolean }>(
        "/api/system/update/git-check-now",
        { method: "POST", body: {} },
      );
      setAnswer({ check: reply.gitCheckNow, fresh: reply.fresh });
      await queries.invalidateQueries({ queryKey: props.statusKey });
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <Button variant="secondary" isDisabled={busy} onPress={() => void ask()}>
        {busy ? t("updates.check_now.asking") : t("updates.check_now.button")}
      </Button>
      {shown === null ? null : <CheckNowAnswer check={shown} kept={answer?.fresh === false} />}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </div>
  );
}

function CheckNowAnswer(props: { readonly check: GitCheckNow; readonly kept: boolean }) {
  const { check } = props;
  const asked = t("updates.check_now.when", { time: when(check.checkedAt) });
  const kept = props.kept ? ` ${t("updates.check_now.kept")}` : "";
  if (check.latest === null || check.problem !== null) {
    return (
      <Note tone={check.problem === "checking" ? "blue" : "amber"}>
        {t(`updates.check_now.${check.problem ?? "bad_answer"}`, { branch: check.branch })} {asked}
        {kept}
      </Note>
    );
  }
  const commit = check.latest.slice(0, 8);
  const words =
    check.newer === null
      ? t("updates.check_now.unknown", { branch: check.branch, commit })
      : check.newer
        ? t("updates.check_now.newer", { branch: check.branch, commit })
        : t("updates.check_now.same", { branch: check.branch, commit });
  return (
    <Note tone={check.newer === true ? "blue" : "green"}>
      {words} {asked}
      {kept}
    </Note>
  );
}
