/**
 * Settings › Sites: a site's public address on shared hosting (S-197,
 * D-289, D-230). Every site lives at `<admin address>/<name>/`; the name is
 * kept in Oculus, so a new site gets its address here with no server file
 * to edit. System managers change it (the server decides, with a recent
 * sign-in); old links to the former name are sent on to the new one. A
 * site the server's settings file names (`OCULUS_PATH_SITES`) is changed
 * there, and this says so.
 *
 * `GET /api/sites/public-paths` is read once for the whole list (one
 * request, not one per site: every request on shared hosting starts Oculus
 * afresh).
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { ME_KEY } from "../frame/useMe";
import { useReauthenticated } from "../people/Reauth";
import { TextInput } from "../records/controls";
import type { SiteChoice } from "../types";
import { Problems, RowButton } from "./Settings";
import styles from "./Settings.module.css";
import { t } from "../i18n";

/** What `GET /api/sites/public-paths` answers. */
export interface PublicPaths {
  /** `<admin address>/`, or null when this install serves no sites at a path. */
  readonly base: string | null;
  readonly paths: readonly {
    readonly organizationId: string;
    readonly siteId: string;
    readonly publicPath: string;
  }[];
  /** Names the server's settings file holds; they win. */
  readonly fixed: readonly { readonly name: string; readonly siteId: string }[];
}

export const PUBLIC_PATHS_KEY = ["site-public-paths"] as const;

/** The name a site is at now: the settings file's first, then Oculus's own. */
export function publicPathOf(
  data: PublicPaths | undefined,
  site: Pick<SiteChoice, "siteId" | "organizationId">,
): { readonly name: string | null; readonly fixed: boolean } {
  const fixed = data?.fixed.find((f) => f.siteId === site.siteId);
  if (fixed !== undefined) return { name: fixed.name, fixed: true };
  const stored = data?.paths.find(
    (p) => p.siteId === site.siteId && p.organizationId === site.organizationId,
  );
  return { name: stored?.publicPath ?? null, fixed: false };
}

/** The public address cell and its change form for one site. */
export function SitePublicPath(props: { readonly site: SiteChoice; readonly data: PublicPaths }) {
  const { site, data } = props;
  const base = data.base ?? "";
  const now = publicPathOf(data, site);
  const queries = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(now.name ?? "");
  const [done, setDone] = useState<string>();
  const reauth = useReauthenticated("For changes to a site's public address");
  const save = useMutation({
    mutationFn: (publicPath: string | null) =>
      api(`/api/sites/${encodeURIComponent(site.siteId)}/public-path`, {
        method: "PUT",
        body: { organizationId: site.organizationId, publicPath },
      }),
    onSuccess: async (_reply, publicPath) => {
      setEditing(false);
      setDone(
        publicPath === null
          ? "Address taken away. The site has no public address now."
          : now.name === null
            ? `Saved. The site is at ${base}${publicPath}/ now.`
            : `Saved. The site is at ${base}${publicPath}/ now; links to /${now.name}/ are sent there.`,
      );
      await queries.invalidateQueries({ queryKey: PUBLIC_PATHS_KEY });
      await queries.invalidateQueries({ queryKey: ME_KEY });
    },
  });
  function submit(event: SubmitEvent) {
    event.preventDefault();
    setDone(undefined);
    const value = name.trim();
    void reauth
      .run(async () => {
        await save.mutateAsync(value === "" ? null : value);
      })
      .catch(() => undefined);
  }
  if (now.fixed) {
    return (
      <span className={styles.muted}>
        {base}
        {now.name}/ (set in the server&apos;s settings file, OCULUS_PATH_SITES)
      </span>
    );
  }
  return (
    <>
      {editing ? (
        <form onSubmit={submit} className={styles.row}>
          <TextInput
            className={styles.grow}
            label={`Public address name for ${site.siteName}`}
            value={name}
            onChange={setName}
            maxLength={40}
            help={`The site will be at ${base}${name.trim() === "" ? "…" : name.trim()}/. Lower-case letters, digits and single hyphens. Leave it empty to take the address away.`}
          />
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            {t("admin.settings.site_public_path.save_address")}
          </Button>
          <Button
            variant="secondary"
            onPress={() => {
              setEditing(false);
              setName(now.name ?? "");
              save.reset();
            }}
          >
            {t("admin.settings.site_public_path.cancel")}
          </Button>
        </form>
      ) : now.name === null ? (
        <span>{t("admin.settings.site_public_path.this_site_has_no_public")}</span>
      ) : (
        <span>
          {base}
          {now.name}/
        </span>
      )}
      {reauth.form}
      <Problems error={save.error} />
      {done === undefined ? null : (
        <div aria-live="polite">
          <Note tone="green">{done}</Note>
        </div>
      )}
      {editing ? null : (
        <RowButton
          label={
            now.name === null
              ? `Give ${site.siteName} a public address`
              : `Change the public address of ${site.siteName}`
          }
          onPress={() => {
            setEditing(true);
            setDone(undefined);
          }}
        >
          {now.name === null
            ? t("admin.settings.site_public_path.give_it_an_address")
            : t("admin.settings.site_public_path.change_address")}
        </RowButton>
      )}
    </>
  );
}
