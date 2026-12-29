/**
 * Site settings › Visitor groups and Cultural protocols (T-172d, D-502,
 * D-507), as Mukurtu's: the site's groups of public visitors (a family, a
 * community, members, approved researchers) and the protocols that say who
 * may see a record put under one: open (anyone), group (signed-in members
 * of any of the site's groups) or strict (members of the groups it names),
 * with an optional time of year outside which no one sees it publicly.
 *
 * Only the site's managers see these sections (the server answers 404 to
 * anyone else, and the sections then show nothing). Until they let visitors
 * sign in (T-172c, VisitorMembers.tsx) a record under a protocol that isn't
 * open is shown to no one publicly, and the page says so. A group a protocol names, or a protocol a
 * record is under, can't be removed (the server says which). Changing a
 * protocol records are under so that it hides less takes permission to
 * publish on the site.
 */
import { Suspense, useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import styles from "../settings/Settings.module.css";
import { GroupMembers, VisitorSignInPanel, useVisitorSignIn } from "./VisitorMembers";
import { lazyPart } from "../lazyScreen";

/** Loaded with the section, not with Site settings (S-655). */
const VisitorProvidersPanel = lazyPart(() =>
  import("./VisitorProviders").then((m) => ({ default: m.VisitorProvidersPanel })),
);

export interface VisitorGroup {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly description: string;
  readonly protocolCount: number;
}

export interface CulturalProtocol {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly access: "open" | "group" | "strict";
  readonly groupIds: readonly string[];
  readonly season: { readonly from: string; readonly to: string } | null;
  readonly recordCount: number;
}

const GROUP_KINDS = ["family", "community", "members", "researchers", "other"] as const;
const ACCESS = ["open", "group", "strict"] as const;

export const visitorGroupsKey = (siteId: string) => ["site", siteId, "visitor-groups"] as const;
export const culturalProtocolsKey = (siteId: string) =>
  ["site", siteId, "cultural-protocols"] as const;

const base = (siteId: string) => `/api/sites/${encodeURIComponent(siteId)}`;

/** The site's cultural protocols (its managers, and its records' editors and publishers). */
export function useCulturalProtocols(siteId: string) {
  return useQuery({
    queryKey: culturalProtocolsKey(siteId),
    queryFn: async () =>
      (
        await api<{ protocols: CulturalProtocol[] }>(`${base(siteId)}/cultural-protocols`, {
          site: siteId,
        })
      ).protocols,
    retry: false,
    enabled: siteId !== "",
  });
}

export function CulturalProtocolsSection(props: { readonly siteId: string }) {
  const groups = useQuery({
    queryKey: visitorGroupsKey(props.siteId),
    queryFn: async () =>
      (
        await api<{ groups: VisitorGroup[] }>(`${base(props.siteId)}/visitor-groups`, {
          site: props.siteId,
        })
      ).groups,
    retry: false,
  });
  const protocols = useCulturalProtocols(props.siteId);
  // Not the site's manager: the server says there is no such site to them.
  if (groups.error instanceof ApiError && groups.error.status === 404) return null;
  if (groups.data === undefined || protocols.data === undefined) {
    const error = groups.error ?? protocols.error;
    return error === null ? null : (
      <Note tone="amber" alert>
        {problemText(error)}
      </Note>
    );
  }
  return (
    <>
      <VisitorSignInPanel siteId={props.siteId} />
      <Suspense fallback={null}>
        <VisitorProvidersPanel siteId={props.siteId} />
      </Suspense>
      <GroupsPanel siteId={props.siteId} groups={groups.data} />
      <ProtocolsPanel siteId={props.siteId} groups={groups.data} protocols={protocols.data} />
    </>
  );
}

function GroupsPanel(props: { readonly siteId: string; readonly groups: readonly VisitorGroup[] }) {
  const { siteId, groups } = props;
  const queries = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<string>("family");
  const [description, setDescription] = useState("");
  const [done, setDone] = useState<string>();
  const reset = () => {
    setEditing(null);
    setName("");
    setKind("family");
    setDescription("");
  };
  const save = useMutation({
    mutationFn: () =>
      api<{ groups: VisitorGroup[] }>(
        editing === null
          ? `${base(siteId)}/visitor-groups`
          : `${base(siteId)}/visitor-groups/${encodeURIComponent(editing)}`,
        {
          method: editing === null ? "POST" : "PUT",
          body: { name: name.trim(), kind, description: description.trim() },
          site: siteId,
        },
      ),
    onSuccess: (reply) => {
      queries.setQueryData(visitorGroupsKey(siteId), reply.groups);
      setDone(t("protocols.groups.saved"));
      reset();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      api(`${base(siteId)}/visitor-groups/${encodeURIComponent(id)}`, {
        method: "DELETE",
        site: siteId,
      }),
    onSuccess: async (_, id) => {
      // One being changed that is gone can't be saved: the form starts a new one.
      if (id === editing) reset();
      await queries.invalidateQueries({ queryKey: visitorGroupsKey(siteId) });
      setDone(t("protocols.groups.removed"));
    },
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setDone(undefined);
    save.mutate();
  }

  return (
    <section className={records.panel} aria-labelledby="visitor-groups-title">
      <h2 id="visitor-groups-title" className={records.sectionTitle}>
        {t("protocols.groups.title")}
      </h2>
      <p className={records.meta}>{t("protocols.groups.help")}</p>
      {groups.length === 0 ? (
        <p className={records.meta}>{t("protocols.groups.none")}</p>
      ) : (
        <ul className={styles.fieldList}>
          {groups.map((g) => (
            <li key={g.id} className={styles.fieldCard}>
              <span className={styles.fieldName}>{g.name}</span>{" "}
              <span className={records.meta}>
                {t(`protocols.kind.${g.kind}`)}
                {" · "}
                {t("protocols.groups.used", { count: String(g.protocolCount) })}
              </span>
              {g.description === "" ? null : <p className={records.meta}>{g.description}</p>}
              <div className={records.actions}>
                <Button
                  variant="link"
                  aria-label={t("protocols.edit_named", { name: g.name })}
                  onPress={() => {
                    setEditing(g.id);
                    setName(g.name);
                    setKind(g.kind);
                    setDescription(g.description);
                    setDone(undefined);
                  }}
                >
                  {t("protocols.edit")}
                </Button>
                <Button
                  variant="link"
                  aria-label={t("protocols.remove_named", { name: g.name })}
                  isDisabled={remove.isPending}
                  onPress={() => {
                    setDone(undefined);
                    remove.mutate(g.id);
                  }}
                >
                  {t("protocols.remove")}
                </Button>
              </div>
              <GroupMembers siteId={siteId} groupId={g.id} name={g.name} />
            </li>
          ))}
        </ul>
      )}
      <Problems error={remove.error} />
      <form onSubmit={submit} aria-labelledby="visitor-group-form-title">
        <h3 id="visitor-group-form-title" className={records.legend}>
          {editing === null ? t("protocols.groups.add") : t("protocols.groups.change")}
        </h3>
        <Field
          label={t("protocols.name")}
          name="group-name"
          value={name}
          onChange={setName}
          maxLength={200}
          isRequired
        />
        <label className={records.meta}>
          {t("protocols.groups.kind")}{" "}
          <select
            name="group-kind"
            value={kind}
            onChange={(event) => {
              setKind(event.currentTarget.value);
            }}
          >
            {GROUP_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`protocols.kind.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <Field
          label={t("protocols.description")}
          name="group-description"
          value={description}
          onChange={setDescription}
          maxLength={2000}
        />
        <Problems error={save.error} />
        {done === undefined ? null : (
          <div aria-live="polite">
            <Note tone="green">{done}</Note>
          </div>
        )}
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={save.isPending || name.trim() === ""}>
            {editing === null ? t("protocols.groups.add_button") : t("protocols.save")}
          </Button>
          {editing === null ? null : (
            <Button variant="secondary" onPress={reset}>
              {t("protocols.cancel")}
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}

function ProtocolsPanel(props: {
  readonly siteId: string;
  readonly groups: readonly VisitorGroup[];
  readonly protocols: readonly CulturalProtocol[];
}) {
  const { siteId, groups, protocols } = props;
  const visitors = useVisitorSignIn(siteId);
  const queries = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [access, setAccess] = useState<(typeof ACCESS)[number]>("group");
  const [groupIds, setGroupIds] = useState<ReadonlySet<string>>(new Set());
  const [seasonFrom, setSeasonFrom] = useState("");
  const [seasonTo, setSeasonTo] = useState("");
  const [description, setDescription] = useState("");
  const [done, setDone] = useState<string>();
  const reset = () => {
    setEditing(null);
    setName("");
    setAccess("group");
    setGroupIds(new Set());
    setSeasonFrom("");
    setSeasonTo("");
    setDescription("");
  };
  const save = useMutation({
    mutationFn: () =>
      api<{ protocols: CulturalProtocol[] }>(
        editing === null
          ? `${base(siteId)}/cultural-protocols`
          : `${base(siteId)}/cultural-protocols/${encodeURIComponent(editing)}`,
        {
          method: editing === null ? "POST" : "PUT",
          body: {
            name: name.trim(),
            access,
            // A ticked group removed since has no box to untick.
            groupIds:
              access === "strict" ? groups.filter((g) => groupIds.has(g.id)).map((g) => g.id) : [],
            season:
              seasonFrom.trim() === "" && seasonTo.trim() === ""
                ? null
                : { from: seasonFrom.trim(), to: seasonTo.trim() },
            description: description.trim(),
          },
          site: siteId,
        },
      ),
    onSuccess: async (reply) => {
      queries.setQueryData(culturalProtocolsKey(siteId), reply.protocols);
      // How many protocols name each group changed too.
      await queries.invalidateQueries({ queryKey: visitorGroupsKey(siteId) });
      setDone(t("protocols.saved"));
      reset();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      api(`${base(siteId)}/cultural-protocols/${encodeURIComponent(id)}`, {
        method: "DELETE",
        site: siteId,
      }),
    onSuccess: async (_, id) => {
      if (id === editing) reset();
      await queries.invalidateQueries({ queryKey: culturalProtocolsKey(siteId) });
      await queries.invalidateQueries({ queryKey: visitorGroupsKey(siteId) });
      setDone(t("protocols.removed"));
    },
  });
  const names = new Map(groups.map((g) => [g.id, g.name]));

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setDone(undefined);
    save.mutate();
  }

  return (
    <section className={records.panel} aria-labelledby="cultural-protocols-title">
      <h2 id="cultural-protocols-title" className={records.sectionTitle}>
        {t("protocols.title")}
      </h2>
      <p className={records.meta}>{t("protocols.help")}</p>
      <Note tone="blue">
        {t(visitors.data?.on === true ? "protocols.visitors_on" : "protocols.no_visitors_yet")}
      </Note>
      {protocols.length === 0 ? (
        <p className={records.meta}>{t("protocols.none")}</p>
      ) : (
        <ul className={styles.fieldList}>
          {protocols.map((p) => (
            <li key={p.id} className={styles.fieldCard}>
              <span className={styles.fieldName}>{p.name}</span>{" "}
              <span className={records.meta}>
                {t(`protocols.access.${p.access}`)}
                {p.access === "strict"
                  ? ` (${p.groupIds.map((id) => names.get(id) ?? "?").join(", ")})`
                  : ""}
                {p.season === null
                  ? ""
                  : ` · ${t("protocols.season_shown", { from: p.season.from, to: p.season.to })}`}
                {" · "}
                {t("protocols.records", { count: String(p.recordCount) })}
              </span>
              {p.description === "" ? null : <p className={records.meta}>{p.description}</p>}
              <div className={records.actions}>
                <Button
                  variant="link"
                  aria-label={t("protocols.edit_named", { name: p.name })}
                  onPress={() => {
                    setEditing(p.id);
                    setName(p.name);
                    setAccess(p.access);
                    setGroupIds(new Set(p.groupIds));
                    setSeasonFrom(p.season?.from ?? "");
                    setSeasonTo(p.season?.to ?? "");
                    setDescription(p.description);
                    setDone(undefined);
                  }}
                >
                  {t("protocols.edit")}
                </Button>
                <Button
                  variant="link"
                  aria-label={t("protocols.remove_named", { name: p.name })}
                  isDisabled={remove.isPending}
                  onPress={() => {
                    setDone(undefined);
                    remove.mutate(p.id);
                  }}
                >
                  {t("protocols.remove")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Problems error={remove.error} />
      <form onSubmit={submit} aria-labelledby="cultural-protocol-form-title">
        <h3 id="cultural-protocol-form-title" className={records.legend}>
          {editing === null ? t("protocols.add") : t("protocols.change")}
        </h3>
        <Field
          label={t("protocols.name")}
          name="protocol-name"
          value={name}
          onChange={setName}
          maxLength={200}
          isRequired
        />
        <fieldset className={records.fieldset}>
          <legend className={records.legend}>{t("protocols.who")}</legend>
          {ACCESS.map((a) => (
            <label key={a} className={styles.check}>
              <input
                type="radio"
                name="protocol-access"
                value={a}
                checked={access === a}
                onChange={() => {
                  setAccess(a);
                }}
              />
              <span>
                {t(`protocols.access.${a}`)}
                <span className={records.meta}> {t(`protocols.access.${a}.help`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {access === "strict" ? (
          <fieldset className={records.fieldset}>
            <legend className={records.legend}>{t("protocols.strict_groups")}</legend>
            {groups.length === 0 ? (
              <p className={records.meta}>{t("protocols.strict_no_groups")}</p>
            ) : (
              groups.map((g) => (
                <label key={g.id} className={styles.check}>
                  <input
                    type="checkbox"
                    checked={groupIds.has(g.id)}
                    onChange={(event) => {
                      const next = new Set(groupIds);
                      if (event.currentTarget.checked) next.add(g.id);
                      else next.delete(g.id);
                      setGroupIds(next);
                    }}
                  />
                  <span>{g.name}</span>
                </label>
              ))
            )}
          </fieldset>
        ) : null}
        <fieldset className={records.fieldset}>
          <legend className={records.legend}>{t("protocols.season")}</legend>
          <p className={records.meta}>{t("protocols.season_help")}</p>
          <Field
            label={t("protocols.season_from")}
            name="protocol-season-from"
            value={seasonFrom}
            onChange={setSeasonFrom}
            maxLength={5}
            help={t("protocols.season_format")}
          />
          <Field
            label={t("protocols.season_to")}
            name="protocol-season-to"
            value={seasonTo}
            onChange={setSeasonTo}
            maxLength={5}
          />
        </fieldset>
        <Field
          label={t("protocols.description")}
          name="protocol-description"
          value={description}
          onChange={setDescription}
          maxLength={2000}
        />
        <Problems error={save.error} />
        {done === undefined ? null : (
          <div aria-live="polite">
            <Note tone="green">{done}</Note>
          </div>
        )}
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={save.isPending || name.trim() === ""}>
            {editing === null ? t("protocols.add_button") : t("protocols.save")}
          </Button>
          {editing === null ? null : (
            <Button variant="secondary" onPress={reset}>
              {t("protocols.cancel")}
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}
