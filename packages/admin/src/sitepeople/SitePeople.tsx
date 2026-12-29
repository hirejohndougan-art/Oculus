/**
 * People on the site (T-201, D-730; `/sites/:siteId/people`): who the public
 * site names, by group, in the order they show. A site's managers mark
 * someone, choose what of them shows, put them in order, take them off, and
 * name the groups. Marking someone gives them no access. Loaded when opened.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import { ProfileFields, Tick } from "./ProfileFields";
import {
  bodyOf,
  formOf,
  sitePeopleKey,
  sitePeoplePath,
  type Group,
  type ProfileView,
  type SitePeopleView,
} from "./model";

function Editor(props: {
  readonly siteId: string;
  readonly view: SitePeopleView;
  readonly person?: ProfileView;
  readonly onDone: (words?: string) => void;
}) {
  const { person, siteId, view } = props;
  const queries = useQueryClient();
  const [form, setForm] = useState(() => formOf(person?.profile));
  // The version the words above came from: the list may be read again while
  // this is open, and a save must not go over what someone changed since (S-1759).
  const [version] = useState(person?.version);
  const [type, setType] = useState(person?.type ?? view.types[0]?.key ?? "");
  const [listed, setListed] = useState(person?.listed ?? true);
  const [linked, setLinked] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function save() {
    setBusy(true);
    setProblem(undefined);
    const body = {
      type,
      listed,
      profile: bodyOf(form),
      ...(linked ? {} : { userId: null }),
    };
    try {
      if (person === undefined) await api(sitePeoplePath(siteId), { method: "POST", body });
      else {
        await api(`${sitePeoplePath(siteId)}/${person.id}`, {
          method: "PUT",
          body,
          ifMatch: version ?? person.version,
        });
      }
      await queries.invalidateQueries({ queryKey: sitePeopleKey(siteId) });
      props.onDone(t("site_people.saved", { name: form.name.trim() }));
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  const heading =
    person === undefined
      ? t("site_people.add")
      : t("site_people.change", { name: person.profile.name });
  return (
    <section className={styles.panel} aria-label={heading}>
      <h2 className={styles.sectionTitle}>{heading}</h2>
      <Choice
        label={t("site_people.group")}
        value={type}
        options={view.types.map((g) => ({ id: g.key, label: g.name }))}
        onChange={setType}
      />
      {person?.userId == null ? null : (
        <Tick
          label={t("site_people.linked", { name: person.userName ?? "" })}
          on={linked}
          onChange={setLinked}
        />
      )}
      <ProfileFields siteId={siteId} form={form} onChange={setForm} mayChoosePhoto />
      <Tick label={t("site_people.listed")} on={listed} onChange={setListed} />
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button variant="primary" isDisabled={busy} onPress={() => void save()}>
          {t("site_people.save")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            props.onDone();
          }}
        >
          {t("common.cancel")}
        </Button>
      </div>
    </section>
  );
}

function Groups(props: {
  readonly siteId: string;
  readonly view: SitePeopleView;
  readonly onDone: (words?: string) => void;
}) {
  const { siteId, view } = props;
  const queries = useQueryClient();
  const [groups, setGroups] = useState<readonly Group[]>(view.types);
  const [typesVersion] = useState(view.typesVersion);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const put = (i: number, change: Partial<Group>) => {
    setGroups(groups.map((g, at) => (at === i ? { ...g, ...change } : g)));
  };

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`${sitePeoplePath(siteId)}-types`, {
        method: "PUT",
        body: { types: groups, expectedVersion: typesVersion },
      });
      await queries.invalidateQueries({ queryKey: sitePeopleKey(siteId) });
      props.onDone(t("site_people.groups_saved"));
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-label={t("site_people.groups")}>
      <h2 className={styles.sectionTitle}>{t("site_people.groups")}</h2>
      <p className={styles.meta}>{t("site_people.groups_help")}</p>
      {groups.map((g, i) => (
        // A new group has no key until it is saved; each is edited in place.
        <div key={i} role="group" aria-label={t("site_people.group_n", { n: i + 1 })}>
          <TextInput
            label={t("site_people.group_name")}
            value={g.name}
            maxLength={60}
            onChange={(name) => {
              put(i, { name });
            }}
          />
          <TextInput
            label={t("site_people.group_plural")}
            value={g.plural}
            maxLength={60}
            onChange={(plural) => {
              put(i, { plural });
            }}
          />
          <div className={styles.actions}>
            <Button
              variant="link"
              isDisabled={i === 0}
              onPress={() => {
                setGroups(moved(groups, i, -1));
              }}
            >
              {t("site_people.up", { name: g.name })}
            </Button>
            <Button
              variant="link"
              isDisabled={groups.length === 1}
              onPress={() => {
                setGroups(groups.filter((_, at) => at !== i));
              }}
            >
              {t("site_people.remove_group", { name: g.name })}
            </Button>
          </div>
        </div>
      ))}
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          isDisabled={groups.length >= 20}
          onPress={() => {
            setGroups([...groups, { name: "", plural: "" }]);
          }}
        >
          {t("site_people.add_group")}
        </Button>
        <Button variant="primary" isDisabled={busy} onPress={() => void save()}>
          {t("site_people.save_groups")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            props.onDone();
          }}
        >
          {t("common.cancel")}
        </Button>
      </div>
    </section>
  );
}

/** A list with the item at `i` one place earlier or later. */
export function moved<T>(list: readonly T[], i: number, by: -1 | 1): readonly T[] {
  const next = [...list];
  const [item] = next.splice(i, 1);
  if (item !== undefined) next.splice(i + by, 0, item);
  return next;
}

export default function SitePeople() {
  const { siteId = "" } = useParams();
  const queries = useQueryClient();
  const people = useQuery({
    queryKey: sitePeopleKey(siteId),
    queryFn: () => api<SitePeopleView>(sitePeoplePath(siteId)),
  });
  // What is open: a person's ID, "new", "groups", or a person being taken off.
  const [open, setOpen] = useState<string>();
  const [removing, setRemoving] = useState<ProfileView>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const view = people.data;

  async function act(change: () => Promise<unknown>, words: string) {
    setBusy(true);
    setProblem(undefined);
    setDone(undefined);
    try {
      await change();
      await queries.invalidateQueries({ queryKey: sitePeopleKey(siteId) });
      setRemoving(undefined);
      setDone(words);
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }
  /** Moves someone within their group; the others keep their places. */
  function order(group: readonly ProfileView[], i: number, by: -1 | 1) {
    if (view === undefined) return;
    const next = moved(group, i, by);
    const rest = view.people.map((p) =>
      group.includes(p) ? (next[group.indexOf(p)] ?? p).id : p.id,
    );
    void act(
      () => api(`${sitePeoplePath(siteId)}-order`, { method: "PUT", body: { profileIds: rest } }),
      t("site_people.ordered"),
    );
  }
  const finish = (words?: string) => {
    setOpen(undefined);
    setDone(words);
  };
  const start = (what: string) => {
    setDone(undefined);
    setProblem(undefined);
    setOpen(what);
  };

  return (
    <>
      <h1 className={styles.pageTitle}>{t("site_people.title")}</h1>
      <p className={styles.lead}>{t("site_people.lead")}</p>
      <div aria-live="polite">{done === undefined ? null : <Note tone="green">{done}</Note>}</div>
      <Problem>{people.error === null ? problem : problemOf(people.error)}</Problem>
      {view === undefined ? (
        people.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : null
      ) : (
        <>
          <div className={styles.actions}>
            <Button
              variant="primary"
              onPress={() => {
                start("new");
              }}
            >
              {t("site_people.add")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                start("groups");
              }}
            >
              {t("site_people.groups")}
            </Button>
          </div>
          {open === "new" ? <Editor siteId={siteId} view={view} onDone={finish} /> : null}
          {open === "groups" ? <Groups siteId={siteId} view={view} onDone={finish} /> : null}
          {view.people.length === 0 ? <p>{t("site_people.none")}</p> : null}
          {view.types.map((group) => {
            const own = view.people.filter((p) => p.type === group.key);
            if (own.length === 0) return null;
            return (
              <section key={group.key} className={styles.panel} aria-label={group.plural}>
                <h2 className={styles.sectionTitle}>{group.plural}</h2>
                <ul>
                  {own.map((p, i) => (
                    <li key={p.id}>
                      <strong>{p.profile.name}</strong>
                      {p.profile.title === "" ? null : ` · ${p.profile.title}`}
                      <p className={styles.meta}>
                        {p.listed ? t("site_people.is_listed") : t("site_people.not_listed")}{" "}
                        {p.listed && p.profile.show.length > 0
                          ? t("site_people.showing", {
                              fields: p.profile.show
                                .map((f) => t(`site_people.field.${f}`))
                                .join(", "),
                            })
                          : null}
                      </p>
                      <div className={styles.actions}>
                        <Button
                          variant="secondary"
                          aria-label={t("site_people.change", { name: p.profile.name })}
                          onPress={() => {
                            start(p.id);
                          }}
                        >
                          {t("site_people.change_short")}
                        </Button>
                        <Button
                          variant="link"
                          isDisabled={busy || i === 0}
                          onPress={() => {
                            order(own, i, -1);
                          }}
                        >
                          {t("site_people.up", { name: p.profile.name })}
                        </Button>
                        <Button
                          variant="link"
                          isDisabled={busy || i === own.length - 1}
                          onPress={() => {
                            order(own, i, 1);
                          }}
                        >
                          {t("site_people.down", { name: p.profile.name })}
                        </Button>
                        <Button
                          variant="link"
                          onPress={() => {
                            setRemoving(p);
                          }}
                        >
                          {t("site_people.remove", { name: p.profile.name })}
                        </Button>
                      </div>
                      <ConfirmPanel
                        isOpen={removing?.id === p.id}
                        title={t("site_people.remove_title", { name: p.profile.name })}
                        confirmLabel={t("site_people.remove_confirm")}
                        danger
                        busy={busy}
                        onCancel={() => {
                          setRemoving(undefined);
                        }}
                        onConfirm={() =>
                          void act(
                            () =>
                              api(`${sitePeoplePath(siteId)}/${p.id}`, {
                                method: "DELETE",
                                ifMatch: p.version,
                              }),
                            t("site_people.removed", { name: p.profile.name }),
                          )
                        }
                      >
                        <p>{t("site_people.remove_help")}</p>
                      </ConfirmPanel>
                      {open === p.id ? (
                        <Editor siteId={siteId} view={view} person={p} onDone={finish} />
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </>
      )}
    </>
  );
}
