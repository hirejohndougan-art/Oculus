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
  const reauth = useReauthenticated(t("admin.settings.site_public_path.for_changes_to_a_site_s"));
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
          ? t("admin.settings.site_public_path.address_taken_away_the_site_has")
          : now.name === null
            ? t("admin.settings.site_public_path.saved_the_site_is_at_base", { base, publicPath })
            : t("admin.settings.site_public_path.saved_the_site_is_at_base_2", {
                base,
                publicPath,
                now: now.name,
              }),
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
        {t("admin.settings.site_public_path.base_now_set_in_the_server", {
          base,
          now: now.name ?? "",
        })}
      </span>
    );
  }
  return (
    <>
      {editing ? (
        <form onSubmit={submit} className={styles.row}>
          <TextInput
            className={styles.grow}
            label={t("admin.settings.site_public_path.public_address_name_for_site_name", {
              siteName: site.siteName,
            })}
            value={name}
            onChange={setName}
            maxLength={40}
            help={t("admin.settings.site_public_path.the_site_will_be_at_base", {
              base,
              what: name.trim() === "" ? "…" : name.trim(),
            })}
          />
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            {t("admin.settings.site_public_path.save_address")}
          </Button>
          <Button
            variant="secondary"
            onPress={() => {
              // A change waiting for the password goes too: it was called off.
              reauth.cancel();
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
              ? t("admin.settings.site_public_path.give_site_name_a_public_address", {
                  siteName: site.siteName,
                })
              : t("admin.settings.site_public_path.change_the_public_address_of_site", {
                  siteName: site.siteName,
                })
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
