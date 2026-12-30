/**
 * "Save a copy of this look" (S-2830): the site's theme with its own colors,
 * fonts and layouts becomes a theme of its own among those to choose from, so
 * the look can be gone back to. For who may install themes.
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { adminLanguage, t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import { Problems } from "../settings/Settings";
import type { InstalledTheme, SiteThemeView, ThemeAdjustments } from "./types";

/** What a saved look's key starts with (public-pages.ts knows it too): its colors are its own. */
export const COPY_KEY = "copy-";

/** What the site keeps of its own changes with this theme: a saved look comes back as it was saved. */
export const keptWith = (key: string, own: ThemeAdjustments | undefined): ThemeAdjustments =>
  key.startsWith(COPY_KEY) ? {} : (own ?? {});

export function SaveLook(props: {
  readonly theme: InstalledTheme["theme"];
  readonly current: SiteThemeView;
}) {
  const { theme, current } = props;
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("look.to_save_copy"));
  const [saved, setSaved] = useState<string>();
  const save = useMutation({
    mutationFn: async () => {
      const now = new Date();
      const date = new Intl.DateTimeFormat(adminLanguage(), { dateStyle: "medium" }).format(now);
      const name = t("look.copy_name", { name: theme.name.slice(0, 30), date });
      const { colors, fonts, layouts } = current.effective;
      const copy = {
        ...theme,
        ...(layouts === undefined ? {} : { layouts: { ...theme.layouts, ...layouts } }),
        key: `${COPY_KEY}${now.getTime().toString(36)}`,
        name,
        version: "1.0.0",
        colors,
        fonts,
      };
      await api("/api/themes", { body: { theme: copy } });
      return name;
    },
    onSuccess: async (name) => {
      setSaved(name);
      await queries.invalidateQueries({ queryKey: ["themes"] });
    },
  });
  return (
    <>
      <Button
        variant="secondary"
        isDisabled={save.isPending}
        onPress={() => {
          setSaved(undefined);
          void reauth
            .run(async () => {
              await save.mutateAsync();
            })
            .catch(() => undefined);
        }}
      >
        {t("look.save_copy")}
      </Button>
      {reauth.form}
      <Problems error={save.error} />
      <div role="status">
        {saved === undefined ? null : (
          <Note tone="green">{t("look.copy_saved", { name: saved })}</Note>
        )}
      </div>
    </>
  );
}
