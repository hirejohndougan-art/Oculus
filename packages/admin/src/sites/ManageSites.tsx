/**
 * Sites (S-3340, S-3350, D-1505, D-1506; John, 2026-12-29): the sites the
 * person manages, or every site for a system manager. Make one, rename it,
 * change its address, and ask for one to be deleted: a system manager
 * approves, and it is in the trash, whole, until it is put back. The server
 * decides who may do what and what keeps a site from being deleted; this
 * says why.
 */
import { useEffect, useRef, useState, type ReactNode, type SubmitEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOutletContext } from "react-router";
import { ApiError, api, problemText } from "../api";
import colleagues from "../colleagues/colleagues.module.css";
import { Button, Note, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import frame from "../frame/Frame.module.css";
import { ME_KEY } from "../frame/useMe";
import { t } from "../i18n";
import styles from "../people/People.module.css";
import { useReauthenticated } from "../people/Reauth";
import { Confirm, refused } from "../people/shared";
import { when } from "../people/types";
import { TextInput } from "../records/controls";
import { LookChooser, USUAL_LOOK, startWithLook, useLooks } from "../settings/SiteLook";
import { SitePublicPath, type PublicPaths } from "../settings/SitePublicPath";
import { MANAGED_SITES_KEY, whyNot, type ManagedSite, type ManagedSites } from "./model";

interface Said {
  readonly tone: "green" | "amber";
  readonly lines: readonly string[];
}

/** Runs a change, asking for the password first when it must, and says how it went. */
function useChange() {
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("sites.for_changes"));
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>();
  async function act(change: () => Promise<string>, after?: () => void) {
    setBusy(true);
    setSaid(undefined);
    try {
      await reauth.run(async () => {
        try {
          const text = await change();
          setSaid({ tone: "green", lines: [text] });
          after?.();
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setSaid({ tone: "amber", lines: whyNot(error) });
        }
        await queries.invalidateQueries({ queryKey: MANAGED_SITES_KEY });
        await queries.invalidateQueries({ queryKey: ME_KEY });
      });
    } finally {
      setBusy(false);
    }
  }
  const result = (
    <>
      <div aria-live="polite">
        {said === undefined ? null : (
          <Note tone={said.tone}>
            {said.lines.map((line, i) => (
              <span key={i} className={styles.line}>
                {line}
              </span>
            ))}
          </Note>
        )}
      </div>
      {reauth.form}
    </>
  );
  return { act, busy, result };
}
type Change = ReturnType<typeof useChange>;

const deletionPath = (siteId: string) =>
  `/api/managed-sites/${encodeURIComponent(siteId)}/deletion`;

const ACCESS: Readonly<Record<ManagedSite["access"], () => string>> = {
  open: () => t("sites.access.open"),
  password: () => t("sites.access.password"),
  restricted: () => t("sites.access.restricted"),
};

function NewSite(props: { readonly data: ManagedSites; readonly onDone: () => void }) {
  const { data } = props;
  const { me } = useOutletContext<FrameContext>();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const change = useChange();
  const { choices } = useLooks(data.systemManager);
  const [look, setLook] = useState(USUAL_LOOK);
  const [made, setMade] = useState<{ siteId: string; name: string }>();
  function submit(event: SubmitEvent) {
    event.preventDefault();
    void change.act(async () => {
      const reply = await api<{ site: { id: string; name: string } }>("/api/sites", {
        body: {
          organizationId: me.organizationId,
          name: name.trim(),
          ...(address.trim() === "" ? {} : { publicPath: address.trim() }),
        },
      });
      const choice = choices.find((c) => c.key === look);
      const dressed = await startWithLook(reply.site.id, choice);
      setMade({ siteId: reply.site.id, name: reply.site.name });
      const said = t("sites.new.made", { name: reply.site.name });
      return dressed ? said : `${said} ${t("sites.new.look_later")}`;
    });
  }
  return (
    <section className={styles.panel} aria-labelledby="new-site">
      <h2 id="new-site" className={styles.panelTitle}>
        {t("sites.new.title")}
      </h2>
      <p>{data.systemManager ? t("sites.new.help_system") : t("sites.new.help")}</p>
      {change.result}
      {made === undefined ? (
        <form onSubmit={submit} aria-labelledby="new-site" className={styles.stack}>
          <div className={styles.form}>
            <TextInput
              label={t("sites.new.name")}
              value={name}
              onChange={setName}
              maxLength={200}
              isRequired
              autoFocus
            />
            {data.base === null ? null : (
              <TextInput
                label={t("sites.new.address")}
                value={address}
                onChange={setAddress}
                maxLength={40}
                help={t("sites.new.address_help", {
                  base: data.base,
                  what: address.trim() === "" ? "…" : address.trim(),
                })}
              />
            )}
          </div>
          {choices.length === 0 ? null : (
            <LookChooser choices={choices} chosen={look} onChoose={setLook} />
          )}
          <div className={styles.actions}>
            <Button type="submit" isDisabled={change.busy || name.trim() === ""}>
              {t("sites.new.make")}
            </Button>
            <Button variant="secondary" onPress={props.onDone}>
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      ) : (
        <div className={styles.actions}>
          <TextLink href={`/sites/${made.siteId}/home`}>
            {t("sites.new.open", { name: made.name })}
          </TextLink>
          <TextLink href={`/sites/${made.siteId}/settings`}>{t("sites.new.set_up")}</TextLink>
          <Button variant="secondary" onPress={props.onDone}>
            {t("sites.new.done")}
          </Button>
        </div>
      )}
    </section>
  );
}

/** Asking for a site to be deleted: why, and its name typed to be sure. */
function DeleteSite(props: {
  readonly site: ManagedSite;
  readonly system: boolean;
  readonly days: number;
  readonly change: Change;
  readonly onDone: () => void;
}) {
  const { site, change, system } = props;
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, []);
  function submit(event: SubmitEvent) {
    event.preventDefault();
    void change.act(async () => {
      await api(deletionPath(site.siteId), { body: { name: typed, reason } });
      return system
        ? t("sites.delete.in_trash", { name: site.name })
        : t("sites.delete.asked", { name: site.name });
    }, props.onDone);
  }
  return (
    <form
      ref={box}
      tabIndex={-1}
      className={styles.confirm}
      onSubmit={submit}
      aria-labelledby={`delete-${site.siteId}`}
    >
      <h4 id={`delete-${site.siteId}`} className={styles.confirmTitle}>
        {t("sites.delete.title", { name: site.name })}
      </h4>
      <p>{system ? t("sites.delete.help_system") : t("sites.delete.help")}</p>
      <p>{t("sites.delete.kept", { count: props.days })}</p>
      <TextInput
        label={t("sites.delete.reason")}
        value={reason}
        onChange={setReason}
        maxLength={1000}
        multiline
        isRequired
      />
      <TextInput
        label={t("sites.delete.type_name", { name: site.name })}
        value={typed}
        onChange={setTyped}
        maxLength={200}
        isRequired
      />
      <div className={styles.actions}>
        <Button
          type="submit"
          isDisabled={change.busy || reason.trim() === "" || typed.trim() !== site.name}
        >
          {system ? t("sites.delete.to_trash") : t("sites.delete.ask")}
        </Button>
        <Button variant="secondary" onPress={props.onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

function Rename(props: {
  readonly site: ManagedSite;
  readonly change: Change;
  readonly onDone: () => void;
}) {
  const { site, change } = props;
  const { me } = useOutletContext<FrameContext>();
  const [name, setName] = useState(site.name);
  function submit(event: SubmitEvent) {
    event.preventDefault();
    void change.act(async () => {
      await api(`/api/sites/${encodeURIComponent(site.siteId)}`, {
        method: "PUT",
        body: { organizationId: me.organizationId, name: name.trim() },
      });
      return t("sites.rename.done", { name: name.trim() });
    }, props.onDone);
  }
  return (
    <form
      className={styles.stack}
      onSubmit={submit}
      aria-label={t("sites.rename.of", { name: site.name })}
    >
      <TextInput
        label={t("sites.rename.new_name")}
        value={name}
        onChange={setName}
        maxLength={200}
        isRequired
        autoFocus
      />
      <div className={styles.actions}>
        <Button type="submit" isDisabled={change.busy || name.trim() === ""}>
          {t("sites.rename.save")}
        </Button>
        <Button variant="secondary" onPress={props.onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}

function SiteCard(props: { readonly site: ManagedSite; readonly data: ManagedSites }) {
  const { site, data } = props;
  const { me } = useOutletContext<FrameContext>();
  const change = useChange();
  const [open, setOpen] = useState<"rename" | "delete" | "approve">();
  const close = () => {
    setOpen(undefined);
  };
  const { deletion } = site;
  const asked = deletion?.state === "asked" ? deletion : undefined;
  const trashed = deletion?.state === "trash" ? deletion : undefined;
  const paths: PublicPaths = {
    base: data.base,
    fixed: data.fixed,
    paths:
      site.publicPath === null
        ? []
        : [{ organizationId: me.organizationId, siteId: site.siteId, publicPath: site.publicPath }],
  };
  const answer = (approve: boolean) =>
    change.act(async () => {
      await api(deletionPath(site.siteId), { method: "PUT", body: { approve } });
      return approve
        ? t("sites.delete.in_trash", { name: site.name })
        : t("sites.asked.said_no", { name: site.name });
    }, close);
  const button = (label: string, act: () => void, isDisabled = change.busy): ReactNode => (
    <Button
      variant="secondary"
      isDisabled={isDisabled}
      aria-label={t("sites.action_for", { action: label, name: site.name })}
      onPress={act}
    >
      {label}
    </Button>
  );
  return (
    <li className={styles.panel}>
      <div className={colleagues.head}>
        <h3 className={styles.panelTitle}>{site.name}</h3>
        <span className={`${styles.pill} ${trashed === undefined ? "" : styles.pillRed}`}>
          {trashed === undefined ? ACCESS[site.access]() : t("sites.in_trash")}
        </span>
      </div>
      <dl className={colleagues.facts}>
        {data.base === null || trashed !== undefined ? null : (
          <div>
            <dt>{t("sites.address")}</dt>
            <dd>
              <SitePublicPath
                key={site.publicPath}
                data={paths}
                site={{
                  siteId: site.siteId,
                  siteName: site.name,
                  organizationId: me.organizationId,
                  organizationName: me.organizationName,
                }}
              />
            </dd>
          </div>
        )}
        <div>
          <dt>{t("sites.records")}</dt>
          <dd>{t("sites.n_records", { count: site.records })}</dd>
        </div>
        <div>
          <dt>{t("sites.managers")}</dt>
          <dd>{site.managers.length === 0 ? t("sites.no_managers") : site.managers.join(", ")}</dd>
        </div>
      </dl>
      {asked === undefined ? null : (
        <Note tone="amber">
          {t("sites.asked.by", { name: asked.askedBy, when: when(asked.askedAt) })}{" "}
          <q>{asked.reason}</q>{" "}
          {data.systemManager ? t("sites.asked.yours_to_answer") : t("sites.asked.waiting")}
        </Note>
      )}
      {deletion?.state === "refused" ? (
        <Note tone="blue">
          {t("sites.asked.turned_down", {
            name: deletion.decidedBy ?? "",
            when: when(deletion.decidedAt),
          })}
        </Note>
      ) : null}
      {trashed === undefined ? null : (
        <p>
          {t("sites.trash.by", {
            asked: trashed.askedBy,
            approved: trashed.decidedBy ?? "",
            when: when(trashed.trashedAt),
          })}{" "}
          <q>{trashed.reason}</q> {t("sites.trash.kept_until", { when: when(trashed.keptUntil) })}
        </p>
      )}
      {change.result}
      {open === "rename" ? <Rename site={site} change={change} onDone={close} /> : null}
      {open === "delete" ? (
        <DeleteSite
          site={site}
          system={data.systemManager}
          days={data.trashDays}
          change={change}
          onDone={close}
        />
      ) : null}
      {open === "approve" ? (
        <Confirm
          id={`approve-${site.siteId}`}
          title={t("sites.asked.sure", { name: site.name })}
          confirmLabel={t("sites.asked.approve")}
          isDisabled={change.busy}
          onCancel={close}
          onConfirm={() => void answer(true)}
        >
          <p>{t("sites.delete.kept", { count: data.trashDays })}</p>
        </Confirm>
      ) : null}
      {open !== undefined ? null : trashed !== undefined ? (
        <div className={styles.actions}>
          {button(
            t("sites.trash.put_back"),
            () =>
              void change.act(async () => {
                await api(`/api/managed-sites/${encodeURIComponent(site.siteId)}/restore`, {
                  method: "POST",
                  body: {},
                });
                return t("sites.trash.is_back", { name: site.name });
              }),
          )}
        </div>
      ) : (
        <div className={styles.actions}>
          {asked !== undefined && data.systemManager ? (
            <>
              {button(t("sites.asked.approve"), () => {
                setOpen("approve");
              })}
              {button(t("sites.asked.say_no"), () => void answer(false))}
            </>
          ) : null}
          {asked !== undefined && !data.systemManager
            ? button(
                t("sites.asked.take_back"),
                () =>
                  void change.act(async () => {
                    await api(deletionPath(site.siteId), { method: "DELETE" });
                    return t("sites.asked.taken_back", { name: site.name });
                  }),
              )
            : null}
          {button(t("sites.rename.rename"), () => {
            setOpen("rename");
          })}
          {asked === undefined
            ? button(t("sites.delete.delete"), () => {
                setOpen("delete");
              })
            : null}
          <span>
            <TextLink href={`/sites/${site.siteId}/settings`}>
              {t("sites.settings")}
              <span className="visually-hidden">{` ${site.name}`}</span>
            </TextLink>
          </span>
        </div>
      )}
    </li>
  );
}

export default function ManageSites() {
  const [making, setMaking] = useState(false);
  const sites = useQuery({
    queryKey: MANAGED_SITES_KEY,
    queryFn: () => api<ManagedSites>("/api/managed-sites"),
  });
  const title = <h1 className={frame.pageTitle}>{t("sites.title")}</h1>;
  if (sites.error !== null && sites.data === undefined) {
    return (
      <>
        {title}
        <Note tone="amber">
          {refused(sites.error) ? t("sites.not_yours") : problemText(sites.error)}
        </Note>
      </>
    );
  }
  if (sites.data === undefined) {
    return (
      <>
        {title}
        <p role="status">{t("common.loading")}</p>
      </>
    );
  }
  const data = sites.data;
  const here = data.sites.filter((s) => s.deletion?.state !== "trash");
  const trash = data.sites.filter((s) => s.deletion?.state === "trash");
  const done = () => {
    setMaking(false);
  };
  return (
    <>
      <div className={colleagues.head}>
        <div>
          {title}
          <p className={frame.lead}>
            {data.systemManager ? t("sites.lead_system") : t("sites.lead")}
          </p>
        </div>
        {data.mayCreate && !making ? (
          <Button
            onPress={() => {
              setMaking(true);
            }}
          >
            {t("sites.new.title")}
          </Button>
        ) : null}
      </div>
      {making ? <NewSite data={data} onDone={done} /> : null}
      <section aria-labelledby="sites-here">
        <h2 id="sites-here" className="visually-hidden">
          {t("sites.title")}
        </h2>
        <ul className={styles.list}>
          {here.map((s) => (
            <SiteCard key={s.siteId} site={s} data={data} />
          ))}
        </ul>
      </section>
      <section aria-labelledby="sites-trash" className={styles.stack}>
        <h2 id="sites-trash" className={styles.panelTitle}>
          {t("sites.trash.title")}
        </h2>
        <p className={styles.muted}>{t("sites.trash.help", { count: data.trashDays })}</p>
        {trash.length === 0 ? (
          <p>{t("sites.trash.none")}</p>
        ) : (
          <ul className={styles.list}>
            {trash.map((s) => (
              <SiteCard key={s.siteId} site={s} data={data} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
