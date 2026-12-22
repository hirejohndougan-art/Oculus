/**
 * The steps T-190b2 adds to "Set up a site step by step" (D-617): the
 * starting pages, who works here, and the address check on the last step.
 * Like the others (D-613, D-616), each calls the route its own screen
 * calls, so the same permission checks, recent sign-in, versions and change
 * log apply. Part of the site-setup chunk, fetched when that screen opens.
 *
 * - **Starting pages:** the legal pages (privacy notice, terms of use,
 *   accessibility statement) from the approved starter wording (T-102,
 *   legal-starters.ts), added to the site's pages draft (`PUT
 *   /api/sites/:id/design/pages`, as the Pages tab's "Add from the starter
 *   wording"), with the "include only if" paragraphs the site uses; pages
 *   already there are kept as they are, and a legal page the site has is
 *   never added again.
 * - **Who works here:** a role on this site for someone already in the
 *   organization (`POST /api/people/:id/roles`, as their People page), and,
 *   for system managers, an invitation (`POST /api/invitations`, as People
 *   › Invite; roles are given once they have accepted).
 * - **The address check:** whether the site's public address answers, read
 *   as a visitor (no cookies) when it is on the admin's own address; the
 *   admin's pages may only reach their own address (`connect-src 'self'`),
 *   so a site on a host of its own is checked by opening it.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { layoutBlocks, layoutFromBlocks, newNodeId } from "@oculus/core/builder";
import { elementBlocks } from "@oculus/core/blueprint";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import type { PeopleList, RoleEntry } from "../people/types";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import {
  LEGAL_FEATURES,
  legalStarterBlocks,
  type LegalFeature,
} from "../sitedesign/legal-starters";
import {
  LEGAL_PAGES,
  type PagesDraftView,
  type SitePage,
  type SitePages,
} from "../sitedesign/types";
import { Problems } from "./Settings";
import styles from "./Settings.module.css";

// ---------------------------------------------------------------------------
// Starting pages

type LegalPage = (typeof LEGAL_PAGES)[number];

/** The legal pages a site's pages don't have yet (by their fixed address). */
export function missingLegalPages(pages: SitePages): LegalPage[] {
  const have = new Set(pages.pages.map((p) => p.address));
  return LEGAL_PAGES.filter((l) => !have.has(l.address));
}

/**
 * The site's pages with `add` appended from the starter wording, each a
 * builder page (as the Pages tab makes new pages, T-131u2), everything else
 * (other pages, global blocks, exhibits) sent back as it was read.
 */
export function withLegalPages(
  pages: SitePages,
  add: readonly LegalPage[],
  features: ReadonlySet<LegalFeature>,
  newId: () => string,
): SitePages {
  const added = add.map((legal) => ({
    id: newId(),
    title: legal.title,
    address: legal.address,
    blocks: [],
    layout: layoutFromBlocks(
      legalStarterBlocks(legal.kind, features) as Parameters<typeof layoutFromBlocks>[0],
      (taken) => newNodeId(Math.random, taken),
    ),
  }));
  return { ...pages, pages: [...pages.pages, ...added] };
}

/** A page's blocks: a builder page's widgets that are blocks, or a simple page's. */
function blocksOf(page: SitePage): readonly { readonly type: string }[] {
  if (page.blueprint !== undefined)
    return elementBlocks(page.blueprint.elements).map((b) => b.block);
  return page.layout === undefined ? page.blocks : layoutBlocks(page.layout);
}

/**
 * The "include only if" paragraphs to tick, worked out as the Pages tab
 * does from what the site's pages use. Forms are ticked for every site, as
 * the Pages tab's list says: messages about an item are on every public
 * item page (T-196c5). The deed form isn't in the design: the person says.
 */
export function legalDefaults(
  pages: SitePages | undefined,
  passwordAccess: boolean,
): Readonly<Record<LegalFeature, boolean>> {
  const list = pages?.pages ?? [];
  return {
    password: passwordAccess,
    popups: list.some((p) => p.popup !== undefined),
    maps: list.some((p) => blocksOf(p).some((b) => b.type === "map")),
    forms: true,
    deedForm: false,
  };
}

export function PagesStep(props: { readonly siteId: string; readonly passwordAccess: boolean }) {
  const { siteId } = props;
  const site = encodeURIComponent(siteId);
  const queries = useQueryClient();
  const draft = useQuery({
    queryKey: ["site", siteId, "design"],
    queryFn: () => api<{ draft: { pages?: PagesDraftView | null } }>(`/api/sites/${site}/design`),
  });
  const draftPages = draft.data?.draft.pages ?? null;
  const live = useQuery({
    queryKey: ["site", siteId, "pages"],
    queryFn: () => api<{ pages: SitePages; version: number }>(`/api/sites/${site}/pages`),
    enabled: draft.data !== undefined && draftPages === null,
  });
  const start: SitePages | undefined =
    draftPages?.pages ?? (draft.data === undefined ? undefined : live.data?.pages);
  const [chosen, setChosen] = useState<Partial<Record<LegalFeature, boolean>>>({});
  const [added, setAdded] = useState<number>();
  const defaults = legalDefaults(start, props.passwordAccess);
  const uses = (f: LegalFeature) => chosen[f] ?? defaults[f];
  const missing = start === undefined ? [] : missingLegalPages(start);

  const save = useMutation({
    mutationFn: (body: SitePages) =>
      api<{ pages: PagesDraftView }>(`/api/sites/${site}/design/pages`, {
        method: "PUT",
        body,
        ...(draftPages === null ? { ifNoneMatch: true } : { ifMatch: draftPages.version }),
      }),
    onSuccess: async (_reply, body) => {
      setAdded(body.pages.length - (start?.pages.length ?? 0));
      await queries.invalidateQueries({ queryKey: ["site", siteId, "design"] });
      await queries.invalidateQueries({ queryKey: ["site", siteId, "pages"] });
    },
  });

  function add() {
    if (start === undefined || missing.length === 0) return;
    const features = new Set(LEGAL_FEATURES.map((f) => f.id).filter(uses));
    save.mutate(withLegalPages(start, missing, features, () => crypto.randomUUID()));
  }

  return (
    <>
      <p>{t("site_setup.pages_lead")}</p>
      <Problems error={draft.error ?? live.error} />
      {start === undefined && draft.error === null && live.error === null ? (
        <p role="status">{t("common.loading")}</p>
      ) : null}
      {start === undefined ? null : (
        <>
          <ul className={styles.setupList} aria-label={t("site_setup.pages_list")}>
            {start.pages.map((p) => (
              <li key={p.id}>
                {t("site_setup.pages_page", { title: p.title, address: p.address })}
              </li>
            ))}
          </ul>
          {missing.length === 0 ? (
            <p>{t("site_setup.pages_legal_all")}</p>
          ) : (
            <section className={records.panel} aria-labelledby="site-setup-legal">
              <h4 id="site-setup-legal">{t("site_setup.pages_legal_title")}</h4>
              <p>
                {t("site_setup.pages_legal_lead", {
                  pages: missing.map((m) => m.title).join(", "),
                })}
              </p>
              <fieldset className={records.fieldset}>
                <legend className={records.legend}>{t("site_setup.pages_features")}</legend>
                {LEGAL_FEATURES.map((f) => (
                  <label key={f.id} className={styles.check}>
                    <input
                      type="checkbox"
                      checked={uses(f.id)}
                      onChange={(event) => {
                        const on = event.currentTarget.checked;
                        setChosen((old) => ({ ...old, [f.id]: on }));
                      }}
                    />
                    {f.label}
                  </label>
                ))}
              </fieldset>
              <Problems error={save.error} />
              <div className={records.actions}>
                <Button variant="secondary" isDisabled={save.isPending} onPress={add}>
                  {t("site_setup.pages_legal_add")}
                </Button>
              </div>
            </section>
          )}
          {added === undefined ? null : (
            <p role="status">{t("site_setup.pages_added", { count: added })}</p>
          )}
        </>
      )}
      <p className={records.meta}>{t("site_setup.pages_later")}</p>
    </>
  );
}

// ---------------------------------------------------------------------------
// Who works here

/** The people who hold a role on this site (or on every site), with those roles. */
export function workersOf(
  list: PeopleList,
  siteId: string,
): { readonly name: string; readonly roles: readonly string[] }[] {
  return list.people
    .map((p) => ({
      name: p.displayName,
      roles: p.roles.filter((g) => g.siteId === siteId || g.siteId === null).map((g) => g.role),
    }))
    .filter((p) => p.roles.length > 0);
}

export function PeopleStep(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("site_setup.reauth"));
  const people = useQuery({ queryKey: ["people"], queryFn: () => api<PeopleList>("/api/people") });
  const roles = useQuery({
    queryKey: ["roles"],
    queryFn: async () => (await api<{ roles: RoleEntry[] }>("/api/roles")).roles,
  });
  const [person, setPerson] = useState("");
  const [role, setRole] = useState("");
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<string>();
  const [problem, setProblem] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const grantable = (roles.data ?? []).filter((r) => r.grantable);
  const roleName = new Map((roles.data ?? []).map((r) => [r.role, r.label]));
  const list = people.data;
  const workers = list === undefined ? [] : workersOf(list, siteId);
  const mayInvite = list?.rights.manageAccounts === true;

  function act(change: () => Promise<string>) {
    setBusy(true);
    setStatus(undefined);
    setProblem(undefined);
    void reauth
      .run(async () => {
        try {
          setStatus(await change());
          await queries.invalidateQueries({ queryKey: ["people"] });
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(error);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        setBusy(false);
      });
  }

  return (
    <>
      <p>{t("site_setup.people_lead")}</p>
      <Problems error={people.error ?? roles.error} />
      {list === undefined ? null : workers.length === 0 ? (
        <p>{t("site_setup.people_none")}</p>
      ) : (
        <ul className={styles.setupList} aria-label={t("site_setup.people_list")}>
          {workers.map((w, i) => (
            <li key={i}>
              {t("site_setup.people_row", {
                name: w.name,
                roles: w.roles.map((r) => roleName.get(r) ?? r).join(", "),
              })}
            </li>
          ))}
        </ul>
      )}
      {list === undefined || grantable.length === 0 ? null : (
        <form
          className={records.panel}
          aria-labelledby="site-setup-give"
          onSubmit={(event) => {
            event.preventDefault();
            if (person === "" || role === "") return;
            const who = list.people.find((p) => p.userId === person)?.displayName ?? "";
            const label = roleName.get(role) ?? role;
            act(async () => {
              await api(`/api/people/${encodeURIComponent(person)}/roles`, {
                body: { role, siteId, scope: null },
              });
              setRole("");
              return t("site_setup.people_given", { name: who, role: label });
            });
          }}
        >
          <h4 id="site-setup-give">{t("site_setup.people_give")}</h4>
          <div>
            <label htmlFor="site-setup-person">{t("site_setup.people_person")}</label>
            <select
              id="site-setup-person"
              className={records.select}
              value={person}
              onChange={(event) => {
                setPerson(event.target.value);
              }}
            >
              <option value="">{t("site_setup.people_choose_person")}</option>
              {list.people
                .filter((p) => p.disabled !== true)
                .map((p) => (
                  <option key={p.userId} value={p.userId}>
                    {p.displayName}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label htmlFor="site-setup-role">{t("site_setup.people_role")}</label>
            <select
              id="site-setup-role"
              className={records.select}
              value={role}
              onChange={(event) => {
                setRole(event.target.value);
              }}
            >
              <option value="">{t("site_setup.people_choose_role")}</option>
              {grantable.map((r) => (
                <option key={r.role} value={r.role}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <p className={records.meta}>{t("site_setup.people_role_help")}</p>
          <div className={records.actions}>
            <Button
              type="submit"
              variant="secondary"
              isDisabled={busy || person === "" || role === ""}
            >
              {t("site_setup.people_give_button")}
            </Button>
          </div>
        </form>
      )}
      {mayInvite ? (
        <form
          className={records.panel}
          aria-labelledby="site-setup-invite"
          onSubmit={(event) => {
            event.preventDefault();
            const address = email.trim();
            if (address === "") return;
            act(async () => {
              const sent = await api<{ email: string }>("/api/invitations", {
                body: { email: address, expiresInDays: 7 },
              });
              setEmail("");
              return t("site_setup.people_invited", { email: sent.email });
            });
          }}
        >
          <h4 id="site-setup-invite">{t("site_setup.people_invite")}</h4>
          <TextInput
            label={t("site_setup.people_email")}
            value={email}
            onChange={setEmail}
            maxLength={320}
            help={t("site_setup.people_invite_help")}
          />
          <div className={records.actions}>
            <Button type="submit" variant="secondary" isDisabled={busy || email.trim() === ""}>
              {t("site_setup.people_invite_button")}
            </Button>
          </div>
        </form>
      ) : null}
      <Problems error={problem} />
      {status === undefined ? null : <p role="status">{status}</p>}
      <p className={records.meta}>{t("site_setup.people_later")}</p>
      {reauth.form}
    </>
  );
}

// ---------------------------------------------------------------------------
// The address check

export type AddressAnswer =
  | { readonly kind: "answers" }
  | { readonly kind: "not_yet"; readonly status: number }
  | { readonly kind: "unreachable" }
  | { readonly kind: "elsewhere" };

/**
 * Whether `home` answers a visitor. Only an address on the admin's own
 * origin can be read from here (`connect-src 'self'`); any other is
 * `elsewhere`, to be checked by opening it. A page that is there but closed
 * (restricted, or asking for the password) answers too.
 */
export async function checkAddress(
  home: string,
  here: string,
  get: (url: string) => Promise<{ status: number }>,
): Promise<AddressAnswer> {
  let url: URL;
  try {
    url = new URL(home);
  } catch {
    return { kind: "unreachable" };
  }
  if (url.origin !== here) return { kind: "elsewhere" };
  try {
    const reply = await get(url.href);
    if (reply.status === 404 || reply.status >= 500)
      return { kind: "not_yet", status: reply.status };
    return { kind: "answers" };
  } catch {
    return { kind: "unreachable" };
  }
}

export function AddressCheck(props: { readonly home: string }) {
  const [answer, setAnswer] = useState<AddressAnswer>();
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <Button
        variant="secondary"
        isDisabled={busy}
        onPress={() => {
          setBusy(true);
          setAnswer(undefined);
          void checkAddress(props.home, window.location.origin, (url) =>
            fetch(url, { credentials: "omit", redirect: "follow", cache: "no-store" }),
          ).then((a) => {
            setAnswer(a);
            setBusy(false);
          });
        }}
      >
        {t("site_setup.address_check")}
      </Button>
      <div aria-live="polite">
        {answer === undefined ? null : (
          <Note
            tone={
              answer.kind === "answers" ? "green" : answer.kind === "elsewhere" ? "blue" : "amber"
            }
          >
            {answer.kind === "not_yet"
              ? t("site_setup.address_not_yet", { status: answer.status })
              : t(`site_setup.address_${answer.kind}`, { address: props.home })}
          </Note>
        )}
      </div>
    </div>
  );
}
