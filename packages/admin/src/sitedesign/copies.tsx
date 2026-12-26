/**
 * Copying a page or a whole exhibit (T-207n): the server makes the copy, as
 * a draft with addresses of its own, and the lists are read again.
 */
import type { ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { Problems } from "../settings/Settings";
import { MAX_PAGE_TITLE } from "./types";
import { sitePagesKey } from "./pageLists";

/** The design drafts' key, as SiteDesign.tsx has it (not imported: it draws the lists that copy). */
const designDraftKey = (siteId: string) => ["site", siteId, "design"] as const;

/** What was copied, as `POST …/copy` answers it. */
export interface Copied {
  readonly id: string;
  readonly title: string;
  readonly address: string;
  readonly exhibitId?: string;
  readonly pages: number;
}

/** Copies one of the site's pages or exhibits; `done` once the lists know of it. */
export function useCopies(
  siteId: string,
  kind: "pages" | "exhibits",
  done?: (copy: Copied) => Promise<void> | void,
) {
  const queries = useQueryClient();
  const copying = useMutation({
    mutationFn: async (part: { readonly id: string; readonly name: string }) => {
      const title = Array.from(t("site_copy.title", { name: part.name })).slice(0, MAX_PAGE_TITLE);
      const { copy } = await api<{ copy: Copied }>(
        `/api/sites/${encodeURIComponent(siteId)}/${kind}/${encodeURIComponent(part.id)}/copy`,
        { method: "POST", body: { title: title.join("").trim() } },
      );
      return copy;
    },
    onSuccess: async (copy) => {
      await Promise.all([
        queries.invalidateQueries({ queryKey: designDraftKey(siteId) }),
        queries.invalidateQueries({ queryKey: sitePagesKey(siteId) }),
      ]);
      await done?.(copy);
    },
  });
  return {
    /** The Copy button of one of them. */
    button: (part: { readonly id: string; readonly name: string }, off = false): ReactNode => (
      <Button
        variant="secondary"
        aria-label={t("site_copy.name", { name: part.name })}
        isDisabled={off || copying.isPending}
        onPress={() => {
          copying.mutate(part);
        }}
      >
        {t("site_copy.copy")}
      </Button>
    ),
    /** What came of the last one: a page's copy with where to open it, or why there is none. */
    said: (
      <>
        <div aria-live="polite">
          {copying.data === undefined || kind === "exhibits" ? null : (
            <Note tone="green">
              {t("site_copy.done", { name: copying.data.title, address: copying.data.address })}{" "}
              <TextLink href={`/sites/${siteId}/design/pages/${copying.data.id}/builder`}>
                {t("site_copy.open", { name: copying.data.title })}
              </TextLink>
            </Note>
          )}
        </div>
        <Problems error={copying.error} />
      </>
    ),
  };
}
