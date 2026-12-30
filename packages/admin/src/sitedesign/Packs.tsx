/**
 * Widget and section packs on the Themes tab, for system managers (T-123b,
 * T-123c, D-283): the installed packs; installing one from a file on this
 * computer (`POST /api/packs`, or `PUT /api/packs/:key` with its revision
 * for a new version); and the directory of checked themes and packs
 * (`GET /api/directory`, opened only when asked, since opening it makes
 * the server reach out), each installed with one click (`POST
 * /api/directory/install`). Every install is checked whole by the server
 * (D-283) after entering the password again when the sign-in isn't
 * recent, and so is removing one (`DELETE /api/packs/:key`, S-519), after
 * saying that pages keep what they copied from it. Names and descriptions are shown as text only.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileTrigger } from "react-aria-components";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import records from "../records/Records.module.css";
import { ConfirmPanel } from "../records/controls";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";

interface InstalledPack {
  readonly pack?: {
    readonly key: string;
    readonly name: string;
    readonly version: string;
    readonly description?: string;
    readonly presets: readonly unknown[];
  };
  readonly key?: string;
  readonly unreadable?: true;
  readonly revision: number;
}

interface DirectoryEntry {
  readonly kind: "pack" | "theme";
  readonly key: string;
  readonly name: string;
  readonly version: string;
  readonly description?: string;
  readonly installed: string | null;
}

/** The key a pack file names, read only to choose between a new install and an update. */
function fileKey(text: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    const key =
      typeof parsed === "object" && parsed !== null ? (parsed as { key?: unknown }).key : undefined;
    return typeof key === "string" ? key : undefined;
  } catch {
    return undefined;
  }
}

export function Packs() {
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("packs.reauth_reason"));
  const [done, setDone] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(false);
  const [removing, setRemoving] = useState<string>();
  const packs = useQuery({
    queryKey: ["packs"],
    queryFn: async () => (await api<{ packs: InstalledPack[] }>("/api/packs")).packs,
  });
  const directory = useQuery({
    queryKey: ["directory"],
    enabled: opened,
    retry: false,
    queryFn: async () => await api<{ entries: DirectoryEntry[]; source: string }>("/api/directory"),
  });
  const installed = packs.data ?? [];

  // Run again whole once the password is entered: its refusal is said and the lists are read then too.
  async function run(work: () => Promise<string>) {
    await reauth
      .run(async () => {
        setDone(undefined);
        setError(undefined);
        setBusy(true);
        try {
          setDone(await work());
        } catch (caught) {
          setError(caught);
          throw caught;
        } finally {
          setBusy(false);
          await queries.invalidateQueries({ queryKey: ["packs"] });
          await queries.invalidateQueries({ queryKey: ["themes"] });
          if (opened) await queries.invalidateQueries({ queryKey: ["directory"] });
        }
      })
      .catch(() => undefined);
  }

  function installFile(text: string) {
    const key = fileKey(text);
    const current = installed.find((p) => (p.pack?.key ?? p.key) === key);
    void run(async () => {
      const reply =
        current === undefined || key === undefined
          ? await api<{ pack: { name: string } }>("/api/packs", { body: { file: text } })
          : await api<{ pack: { name: string } }>(`/api/packs/${encodeURIComponent(key)}`, {
              method: "PUT",
              body: { file: text },
              ifMatch: current.revision,
            });
      return t("packs.installed", { name: reply.pack.name });
    });
  }

  function installListed(entry: DirectoryEntry) {
    void run(async () => {
      await api("/api/directory/install", { body: { kind: entry.kind, key: entry.key } });
      return t("packs.installed", { name: entry.name });
    });
  }

  /** "Remove" on an installed pack, and the question it asks first. */
  function removal(p: InstalledPack) {
    const key = p.pack?.key ?? p.key ?? "";
    const name = p.pack?.name ?? key;
    return (
      <>
        <div className={settings.row}>
          <Button
            variant="link"
            isDisabled={busy}
            onPress={() => {
              setRemoving(key);
            }}
          >
            {t("packs.remove", { name })}
          </Button>
        </div>
        <ConfirmPanel
          isOpen={removing === key}
          title={t("packs.remove_title", { name })}
          confirmLabel={t("packs.remove_confirm")}
          danger
          busy={busy}
          onCancel={() => {
            setRemoving(undefined);
          }}
          onConfirm={() => {
            setRemoving(undefined);
            void run(async () => {
              await api(`/api/packs/${encodeURIComponent(key)}`, {
                method: "DELETE",
                ifMatch: p.revision,
              });
              return t("packs.removed", { name });
            });
          }}
        >
          <p>{t("packs.remove_help")}</p>
        </ConfirmPanel>
      </>
    );
  }

  return (
    <section className={records.panel} aria-labelledby="packs-title">
      <h2 id="packs-title" className={records.sectionTitle}>
        {t("packs.title")}
      </h2>
      <p className={records.meta}>{t("packs.lead")}</p>
      <Problems error={packs.error} />
      {packs.data === undefined ? (
        packs.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : null
      ) : installed.length === 0 ? (
        <p className={records.meta}>{t("packs.none")}</p>
      ) : (
        <ul className={styles.themeList}>
          {installed.map((p) =>
            p.pack === undefined ? (
              <li key={p.key} className={styles.themeCard}>
                <h3 className={styles.themeName}>{p.key}</h3>
                <Note tone="amber">{t("packs.unreadable")}</Note>
                {removal(p)}
              </li>
            ) : (
              <li key={p.pack.key} className={styles.themeCard}>
                <h3 className={styles.themeName}>{p.pack.name}</h3>
                <p className={records.meta}>
                  {t("packs.version", {
                    version: p.pack.version,
                    count: p.pack.presets.length,
                  })}
                </p>
                {p.pack.description === undefined ? null : (
                  <p className={records.meta}>{p.pack.description}</p>
                )}
                {removal(p)}
              </li>
            ),
          )}
        </ul>
      )}
      <div className={settings.row}>
        <FileTrigger
          acceptedFileTypes={["application/json", ".json"]}
          onSelect={(files) => {
            const file = files?.[0];
            if (file === undefined) return;
            void file.text().then(installFile);
          }}
        >
          {/* Whether it is new or a newer version is known from the list. */}
          <Button variant="secondary" isDisabled={busy || packs.data === undefined}>
            {t("packs.install_file")}
          </Button>
        </FileTrigger>
        {opened ? null : (
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              setOpened(true);
            }}
          >
            {t("packs.open_directory")}
          </Button>
        )}
      </div>
      {opened ? (
        <div aria-live="polite">
          <h3 className={records.sectionTitle}>{t("packs.directory_title")}</h3>
          {directory.isPending ? (
            <p className={records.meta}>{t("packs.directory_loading")}</p>
          ) : null}
          <Problems error={directory.error} />
          {directory.data === undefined ? null : directory.data.entries.length === 0 ? (
            <p className={records.meta}>{t("packs.directory_empty")}</p>
          ) : (
            <ul className={styles.themeList}>
              {directory.data.entries.map((entry) => (
                <li key={`${entry.kind}:${entry.key}`} className={styles.themeCard}>
                  <h3 className={styles.themeName}>{entry.name}</h3>
                  <p className={records.meta}>
                    {t(entry.kind === "pack" ? "packs.kind_pack" : "packs.kind_theme", {
                      version: entry.version,
                    })}
                  </p>
                  {entry.description === undefined ? null : (
                    <p className={records.meta}>{entry.description}</p>
                  )}
                  {entry.installed === entry.version ? (
                    <p className={records.meta}>{t("packs.up_to_date")}</p>
                  ) : (
                    <div className={settings.row}>
                      <Button
                        variant="secondary"
                        isDisabled={busy}
                        onPress={() => {
                          installListed(entry);
                        }}
                      >
                        {entry.installed === null
                          ? t("packs.install", { name: entry.name })
                          : t("packs.update", { name: entry.name, version: entry.installed })}
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      {reauth.form}
      <Problems error={error} />
      {/* Always in the page, so the message is announced when it appears. */}
      <div aria-live="polite">{done === undefined ? null : <Note tone="green">{done}</Note>}</div>
    </section>
  );
}
