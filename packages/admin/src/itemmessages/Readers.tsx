/**
 * "Who else reads these" on a site's Item messages screen (T-196c5, D-474's
 * T-196c5 bullet): the people the site's managers choose to read its
 * messages besides themselves. Shown to the managers only (the server
 * decides; anyone else's request is 404 and this draws nothing). A chosen
 * reader may read, mark and note messages while they hold a role on the
 * site; only managers delete messages or choose readers. Part of the
 * screen's lazily loaded chunk.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { Choice } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";

interface Person {
  readonly userId: string;
  readonly displayName: string;
  readonly email: string;
}

export interface ItemMessageReaders {
  readonly readers: readonly (Person & { readonly addedAt: string })[];
  readonly candidates: readonly Person[];
}

export function readersPath(siteId: string, userId?: string): string {
  const base = `/api/sites/${encodeURIComponent(siteId)}/item-message-readers`;
  return userId === undefined ? base : `${base}/${encodeURIComponent(userId)}`;
}

/** The chosen readers, and adding and removing them. */
export function Readers(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const key = ["site", siteId, "item-message-readers"];
  const list = useQuery({
    queryKey: key,
    queryFn: () => api<ItemMessageReaders>(readersPath(siteId)),
    retry: false,
  });
  const [chosen, setChosen] = useState("");
  const [done, setDone] = useState<string>();
  const add = useMutation({
    mutationFn: (userId: string) =>
      api<ItemMessageReaders>(readersPath(siteId, userId), { method: "PUT" }),
    onSuccess: (reply, userId) => {
      queries.setQueryData(key, reply);
      const who = reply.readers.find((r) => r.userId === userId);
      setChosen("");
      setDone(t("itemmessages.readers.added", { name: who?.displayName ?? "" }));
    },
  });
  const remove = useMutation({
    mutationFn: (person: Person) =>
      api<ItemMessageReaders>(readersPath(siteId, person.userId), { method: "DELETE" }),
    onSuccess: (reply, person) => {
      queries.setQueryData(key, reply);
      setDone(t("itemmessages.readers.removed", { name: person.displayName }));
    },
  });
  if (list.data === undefined) return null;
  const readers = list.data.readers;
  const open = list.data.candidates.filter((c) => !readers.some((r) => r.userId === c.userId));
  const busy = add.isPending || remove.isPending;
  return (
    <section className={records.panel} aria-labelledby="item-message-readers">
      <h2 id="item-message-readers" className={records.sectionTitle}>
        {t("itemmessages.readers.title")}
      </h2>
      <p className={records.meta}>{t("itemmessages.readers.lead")}</p>
      <div aria-live="polite">{done === undefined ? null : <Note tone="green">{done}</Note>}</div>
      {readers.length === 0 ? (
        <p className={records.meta}>{t("itemmessages.readers.none")}</p>
      ) : (
        <ul>
          {readers.map((r) => (
            <li key={r.userId} className={settings.row}>
              <span>
                {r.displayName} ({r.email})
              </span>
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  setDone(undefined);
                  remove.mutate(r);
                }}
              >
                {t("itemmessages.readers.remove", { name: r.displayName })}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {open.length === 0 ? null : (
        <div className={settings.row}>
          <Choice
            label={t("itemmessages.readers.choose")}
            value={chosen}
            placeholder={t("itemmessages.readers.choose_placeholder")}
            options={open.map((c) => ({ id: c.userId, label: `${c.displayName} (${c.email})` }))}
            onChange={setChosen}
          />
          <Button
            variant="secondary"
            isDisabled={busy || chosen === ""}
            onPress={() => {
              setDone(undefined);
              add.mutate(chosen);
            }}
          >
            {t("itemmessages.readers.add")}
          </Button>
        </div>
      )}
      <Problems error={add.error ?? remove.error} />
    </section>
  );
}

/**
 * "Email this site's managers" (T-196c3): the site's setting, off by
 * default; managers only (the server decides). The email names the kinds
 * and items, never a message or a sender.
 */
export function AlertSetting(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const key = ["site", siteId, "item-message-alerts"];
  const path = `/api/sites/${encodeURIComponent(siteId)}/item-message-alerts`;
  const setting = useQuery({
    queryKey: key,
    queryFn: () => api<{ emailManagers: boolean }>(path),
    retry: false,
  });
  const save = useMutation({
    mutationFn: (emailManagers: boolean) =>
      api<{ emailManagers: boolean }>(path, { method: "PUT", body: { emailManagers } }),
    onSuccess: (reply) => {
      queries.setQueryData(key, reply);
    },
  });
  if (setting.data === undefined) return null;
  return (
    <section className={records.panel} aria-labelledby="item-message-alerts">
      <h2 id="item-message-alerts" className={records.sectionTitle}>
        {t("itemmessages.alerts.title")}
      </h2>
      <label className={records.meta}>
        <input
          type="checkbox"
          checked={setting.data.emailManagers}
          disabled={save.isPending}
          onChange={(event) => {
            save.mutate(event.target.checked);
          }}
        />{" "}
        {t("itemmessages.alerts.label")}
      </label>
      <p className={records.meta}>{t("itemmessages.alerts.help")}</p>
      <Problems error={save.error} />
    </section>
  );
}
