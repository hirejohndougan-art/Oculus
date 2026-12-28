/**
 * Opens the site's public pages with the edit bar (T-087a, D-166): the
 * server makes a single-use pass (`POST /api/sites/:id/editor-pass`) for
 * those who may change the site's design, and the pass's link opens in a
 * new tab, where the public site shows the bar with Edit page.
 *
 * The tab is opened at the press (so the browser allows it) and sent to
 * the link once the server answers; it has no way back to this window
 * (`opener` is cleared first). The link must be the server's
 * `/site/editor` on an http(s) origin, or nothing is opened. Unlike the
 * other ways there (openPublic.ts), trouble is said, not passed over: this
 * button is for the bar.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { newTab, passLink } from "../frame/openPublic";
import settings from "../settings/Settings.module.css";
import { t } from "../i18n";

/** What the problem means here. */
function openProblem(error: unknown): string {
  if (error instanceof ApiError && error.code === "no_public_host") {
    return t("admin.sitedesign.open_site.this_site_has_no_public_address");
  }
  return problemText(error);
}

/**
 * Opens the site for its editor: its home page, `path` on it, or the whole
 * site in another `theme` that only this browser sees (S-2830).
 */
export function useOpenSite(siteId: string) {
  const [problem, setProblem] = useState<string>();
  const open = useMutation({
    mutationFn: (body: { readonly path?: string; readonly theme?: string }) =>
      api<{ url: string }>(`/api/sites/${encodeURIComponent(siteId)}/editor-pass`, {
        method: "POST",
        body,
      }),
  });

  function press(body: { readonly path?: string; readonly theme?: string }) {
    setProblem(undefined);
    // Opened now, while the press still counts as the person's own.
    const tab = newTab();
    open.mutate(body, {
      onSuccess: (reply) => {
        const link = passLink(reply.url);
        if (link === undefined) {
          tab?.close();
          setProblem(t("admin.sitedesign.open_site.something_went_wrong_try_again"));
          return;
        }
        if (tab === undefined) {
          setProblem(t("admin.sitedesign.open_site.your_browser_didn_t_open_a"));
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
  return { press, problem, busy: open.isPending };
}

/** "View the site with the edit bar": the site's home page, or `path` on it. */
export function OpenSiteButton(props: { readonly siteId: string; readonly path?: string }) {
  const { path } = props;
  const { press, problem, busy } = useOpenSite(props.siteId);
  return (
    <div className={settings.row}>
      <Button
        variant="secondary"
        isDisabled={busy}
        onPress={() => {
          press(path === undefined ? {} : { path });
        }}
      >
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
