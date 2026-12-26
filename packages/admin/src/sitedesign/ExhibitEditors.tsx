/**
 * Who can edit only this exhibit (T-207f), on its Overview, for the site's
 * managers: people who were given it, one to add, and taking it back. It
 * gives them no role: they see this exhibit and nothing else of the site. A
 * change asks for the password again when the last sign-in is a while ago.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import { Choice } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";

interface Editor {
  readonly userId: string;
  readonly displayName: string;
}

export function ExhibitEditors(props: { readonly siteId: string; readonly exhibitId: string }) {
  const { siteId, exhibitId } = props;
  const at = `/api/sites/${encodeURIComponent(siteId)}/exhibits/${encodeURIComponent(exhibitId)}/editors`;
  const queries = useQueryClient();
  const key = ["site", siteId, "exhibit-editors", exhibitId] as const;
  const editors = useQuery({
    queryKey: key,
    queryFn: async () => (await api<{ editors: readonly Editor[] }>(at)).editors,
  });
  const people = useQuery({
    queryKey: ["people", "exhibit-editors"],
    queryFn: async () => (await api<{ people: readonly Editor[] }>("/api/people")).people,
  });
  const reauth = useReauthenticated(t("exhibit.editors.reauth"));
  const [chosen, setChosen] = useState("");
  const [problem, setProblem] = useState<unknown>(null);
  const [said, setSaid] = useState<string>();
  const [busy, setBusy] = useState(false);
  const change = (send: () => Promise<{ editors: readonly Editor[] }>, words: string) => {
    setBusy(true);
    setProblem(null);
    setSaid(undefined);
    reauth
      .run(async () => {
        const reply = await send();
        queries.setQueryData(key, reply.editors);
        setChosen("");
        setSaid(words);
      })
      .catch((error: unknown) => {
        setProblem(error);
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const has = new Set((editors.data ?? []).map((e) => e.userId));
  const free = (people.data ?? []).filter((p) => !has.has(p.userId));
  const name = free.find((p) => p.userId === chosen)?.displayName ?? "";
  return (
    <section className={records.panel} aria-labelledby="exhibit-editors">
      <h2 id="exhibit-editors" className={records.sectionTitle}>
        {t("exhibit.editors.title")}
      </h2>
      <p className={records.meta}>{t("exhibit.editors.help")}</p>
      {editors.data === undefined ? (
        editors.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(editors.error)}
          </Note>
        )
      ) : editors.data.length === 0 ? (
        <p>{t("exhibit.editors.none")}</p>
      ) : (
        <ul aria-label={t("exhibit.editors.title")}>
          {editors.data.map((e) => (
            <li key={e.userId} className={settings.row}>
              <span>{e.displayName}</span>
              <Button
                variant="secondary"
                isDisabled={busy}
                aria-label={t("exhibit.editors.take_name", { name: e.displayName })}
                onPress={() => {
                  change(
                    () =>
                      api<{ editors: readonly Editor[] }>(`${at}/${encodeURIComponent(e.userId)}`, {
                        method: "DELETE",
                      }),
                    t("exhibit.editors.taken", { name: e.displayName }),
                  );
                }}
              >
                {t("exhibit.editors.take")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {people.error !== null ? (
        <Note tone="amber" alert>
          {problemText(people.error)}
        </Note>
      ) : people.data !== undefined && free.length === 0 ? (
        <p className={records.meta}>{t("exhibit.editors.nobody_else")}</p>
      ) : (
        <div className={settings.row}>
          <Choice
            label={t("exhibit.editors.who")}
            help={t("exhibit.editors.who_help")}
            value={chosen}
            options={[
              { id: "", label: t("exhibit.editors.choose") },
              ...free.map((p) => ({ id: p.userId, label: p.displayName })),
            ]}
            onChange={setChosen}
          />
          <Button
            variant="primary"
            isDisabled={busy || chosen === ""}
            onPress={() => {
              change(
                () => api<{ editors: readonly Editor[] }>(at, { body: { userId: chosen } }),
                t("exhibit.editors.given", { name }),
              );
            }}
          >
            {t("exhibit.editors.give")}
          </Button>
        </div>
      )}
      {reauth.form}
      <div role="status">{said === undefined ? null : <Note tone="green">{said}</Note>}</div>
      <Problems error={problem} />
    </section>
  );
}
