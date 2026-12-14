/**
 * Opens the site's public pages with the edit bar (T-087a, D-166): the
 * server makes a single-use pass (`POST /api/sites/:id/editor-pass`) for
 * those who may change the site's design, and the pass's link opens in a
 * new tab, where the public site shows the bar with Edit page.
 *
 * The tab is opened at the press (so the browser allows it) and sent to
 * the link once the server answers; it has no way back to this window
 * (`opener` is cleared first). The link must be the server's
 * `/site/editor` on an http(s) origin, or nothing is opened.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import settings from "../settings/Settings.module.css";
import { t } from "../i18n";

/** The pass link, when it is one the server would make; otherwise `undefined`. */
export function passLink(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined;
  if (parsed.username !== "" || parsed.password !== "") return undefined;
  if (parsed.pathname !== "/site/editor") return undefined;
  return parsed.toString();
}

/** What the problem means here. */
function openProblem(error: unknown): string {
  if (error instanceof ApiError && error.code === "no_public_host") {
    return "This site has no public address yet, so it can't be opened. A system manager gives it one under System settings › Sites.";
  }
  return problemText(error);
}

/** "View the site with the edit bar": the site's home page, or `path` on it. */
export function OpenSiteButton(props: { readonly siteId: string; readonly path?: string }) {
  const [problem, setProblem] = useState<string>();
  const open = useMutation({
    mutationFn: () =>
      api<{ url: string }>(`/api/sites/${encodeURIComponent(props.siteId)}/editor-pass`, {
        method: "POST",
        body: props.path === undefined ? {} : { path: props.path },
      }),
  });

  function press() {
    setProblem(undefined);
    // Opened now, while the press still counts as the person's own.
    const tab = window.open("", "_blank");
    if (tab !== null) tab.opener = null;
    open.mutate(undefined, {
      onSuccess: (reply) => {
        const link = passLink(reply.url);
        if (link === undefined) {
          tab?.close();
          setProblem("Something went wrong. Try again.");
          return;
        }
        if (tab === null) {
          setProblem("Your browser didn't open a new tab. Allow pop-ups for Oculus and try again.");
          return;
        }
        tab.location.href = link;
      },
      onError: (error) => {
        tab?.close();
        setProblem(openProblem(error));
      },
    });
  }

  return (
    <div className={settings.row}>
      <Button variant="secondary" isDisabled={open.isPending} onPress={press}>
        {t("admin.sitedesign.open_site.view_the_site_with_the")}
      </Button>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </div>
  );
}
