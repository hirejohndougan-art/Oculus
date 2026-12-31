/**
 * Settings › Custom roles (T-041g1; T-041a, D-036, D-121): the organization's own
 * roles, named sets of permissions a system manager makes, and an editor
 * for one of them.
 *
 * Everything goes through T-041a's routes; the server decides who may
 * (system managers only, with a recent sign-in, asked for here when the
 * server wants one) and what needs confirming:
 *
 * - **Sensitive permissions** (publishing, donor details) added to a role,
 *   or gained by people moved to another role, are named one by one
 *   (`409 confirmation_required`, `needs_confirmation`), and the save is
 *   sent again with exactly those confirmations only when the person says so.
 * - **People affected:** changing what a role allows, or deleting one,
 *   while people hold it lists who (`affects_people`), and is sent again
 *   with their number as the server counted it. If the number changed
 *   meanwhile, the server asks again and the panel shows the new list.
 * - **Deleting** a role people hold moves each of them to a role chosen
 *   here (a built-in role below site manager, or another of the
 *   organization's roles), then deletes it.
 *
 * An edit made on an old copy is refused (`412`) and the editor offers the
 * latest version instead of overwriting. Role text is shown as text by
 * React, never as HTML; a key goes into an address only once it matches
 * core's key rule.
 */
import { CardTable } from "../components/CardTable";
import { useState, type SubmitEvent } from "react";
import { useNavigate, useOutletContext, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { useReauthenticated } from "../people/Reauth";
import { PERMISSION_NAMES, ROLE_NAMES } from "../people/types";
import { KeyTaken, Problems, type SettingsContext } from "./Settings";
import { issuesOf, type Issue } from "./templateForm";
import styles from "./Settings.module.css";
import { t } from "../i18n";
import { tx } from "../tx";

/**
 * The permissions a custom role may hold, in core's order
 * (`CUSTOM_ROLE_PERMISSIONS`; a test checks the two agree).
 */
export const ROLE_PERMISSIONS = [
  "records.view",
  "records.create",
  "records.edit",
  "records.delete",
  "records.history",
  "records.publish",
  "media.attach",
  "donors.view",
  "donors.edit",
  "finances.view",
  "finances.edit",
  "researchers.view",
  "researchers.edit",
  "nagpra.view",
  "nagpra.edit",
  "site.settings",
  "site.people",
] as const;

/** Adding these needs a confirmation (core's `SENSITIVE_PERMISSIONS`). */
export const SENSITIVE = new Set<string>([
  "records.publish",
  "donors.view",
  "donors.edit",
  "finances.view",
  "finances.edit",
  "researchers.view",
  "researchers.edit",
  "nagpra.view",
  "nagpra.edit",
  "site.people",
]);

/** Built-in roles a deleted role's holders may be moved to (never site manager). */
const MOVE_TO_BUILT_IN = ["cataloger", "reviewer", "read_only", "scanner", "donor_relations"];

/** A custom role's key (core's `isCustomRoleKey`, less the built-in names checked by the server). */
export const ROLE_KEY = /^[a-z][a-z_]{0,39}$/;

/** A role as `GET /api/custom-roles` gives it. */
export interface CustomRole {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  readonly permissions: readonly string[];
  readonly version: number;
  readonly grants: number;
}

/** Someone holding a role (`GET /api/custom-roles/:key/holders`). */
interface Holder {
  readonly assignmentId: string;
  readonly displayName: string;
  readonly siteId: string | null;
}

const rolesKey = (organizationId: string) => ["custom-roles", organizationId] as const;

/** What the server asked to confirm, as this screen shows and answers it. */
export interface RoleConfirmation {
  /** Sensitive permissions, with the server's sentence for each. */
  readonly permissions: readonly { readonly permission: string; readonly message: string }[];
  /** The people affected, by name, and how many grants the server counted. */
  readonly people: readonly string[];
  readonly grants: number;
}

/** Reads a `409 confirmation_required`'s issues; undefined when it asks for nothing shown here. */
export function roleConfirmationOf(issues: readonly Issue[]): RoleConfirmation | undefined {
  const permissions = issues
    .filter((i) => i.code === "needs_confirmation" && i.path[0] === "confirm")
    .map((i) => ({ permission: String(i.path[1] ?? ""), message: i.message }))
    .filter((p) => SENSITIVE.has(p.permission));
  const holders = issues.filter((i) => i.code === "holder" && i.path[0] === "holders");
  const asksPeople = issues.some((i) => i.code === "affects_people" || i.code === "role_in_use");
  if (permissions.length === 0 && !asksPeople) return undefined;
  return {
    permissions,
    // The server's own sentence names each person ("<name> holds this role.").
    people: holders.map((h) => h.message),
    grants: asksPeople ? holders.length : 0,
  };
}

/**
 * What to show and answer next (S-1531): the server asks for the permissions
 * first and the people after, each only while its own answer is missing, so
 * what was already confirmed is kept and sent with the next answer.
 */
export function withConfirmed(
  next: RoleConfirmation | undefined,
  sent: RoleConfirmation | undefined,
): RoleConfirmation | undefined {
  if (next === undefined || sent === undefined) return next;
  return {
    permissions: next.permissions.length > 0 ? next.permissions : sent.permissions,
    ...(next.grants > 0
      ? { people: next.people, grants: next.grants }
      : { people: sent.people, grants: sent.grants }),
  };
}

function permissionsText(permissions: readonly string[]): string {
  return permissions.map((p) => PERMISSION_NAMES[p] ?? p).join(", ");
}

function useRoles(organizationId: string) {
  return useQuery({
    queryKey: rolesKey(organizationId),
    queryFn: async () => (await api<{ roles: CustomRole[] }>("/api/custom-roles")).roles,
    // A form starts from what it read: a background refetch would drop typed edits.
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
}

/** Settings › Custom roles: the list. */
export function CustomRoleList() {
  const { me } = useOutletContext<SettingsContext>();
  const list = useRoles(me.organizationId);
  return (
    <section className={records.panel} aria-labelledby="roles-list">
      <div className={records.header}>
        <div>
          <h2 id="roles-list" className={records.sectionTitle}>
            {t("admin.settings.custom_roles.custom_roles_of_organization_name", {
              organizationName: me.organizationName,
            })}
          </h2>
          <p className={records.meta}>
            {t("admin.settings.custom_roles.besides_the_built_in_roles")}
          </p>
        </div>
        <TextLink href="/settings/new-role">
          {"+ "}
          {t("admin.settings.custom_roles.new_custom_role")}
        </TextLink>
      </div>
      {list.data === undefined ? (
        list.error === null ? (
          <p role="status">{t("admin.settings.custom_roles.loading")}</p>
        ) : (
          <Problems error={list.error} />
        )
      ) : list.data.length === 0 ? (
        <p className={records.meta}>
          {t("admin.settings.custom_roles.this_organization_has_no_roles")}
        </p>
      ) : (
        <div className={records.tableWrap}>
          <CardTable className={records.table}>
            <thead>
              <tr>
                <th scope="col">{t("admin.settings.custom_roles.role")}</th>
                <th scope="col">{t("admin.settings.custom_roles.permissions")}</th>
                <th scope="col">{t("admin.settings.custom_roles.people")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((r) => (
                <tr key={r.key}>
                  <td>
                    {ROLE_KEY.test(r.key) ? (
                      <TextLink href={`/settings/roles/${r.key}`}>{r.label}</TextLink>
                    ) : (
                      r.label
                    )}
                    <div className={styles.muted}>{r.key}</div>
                  </td>
                  <td>{permissionsText(r.permissions)}</td>
                  <td>
                    {r.grants === 0 ? t("admin.settings.custom_roles.nobody") : String(r.grants)}
                  </td>
                </tr>
              ))}
            </tbody>
          </CardTable>
        </div>
      )}
    </section>
  );
}

/** Settings › Custom roles › one role (or a new one). */
export function CustomRoleScreen(props: { readonly isNew?: boolean }) {
  const { me } = useOutletContext<SettingsContext>();
  const { key = "" } = useParams();
  const known = props.isNew !== true && ROLE_KEY.test(key);
  const list = useRoles(me.organizationId);
  const [savedVersion, setSavedVersion] = useState<number>();
  if (props.isNew === true) {
    return <RoleForm key="new" organizationId={me.organizationId} others={list.data ?? []} />;
  }
  const stored = list.data?.find((r) => r.key === key);
  if (!known || (list.data !== undefined && stored === undefined)) {
    return (
      <Note tone="amber">
        {tx("admin.settings.custom_roles.there_is_no_role_with_that", {
          organizationName: me.organizationName,
          link: (
            <TextLink href="/settings/roles">
              {t("admin.settings.custom_roles.back_to_the_custom_roles")}
            </TextLink>
          ),
        })}
      </Note>
    );
  }
  if (stored === undefined || list.data === undefined) {
    return list.error === null ? (
      <p role="status">{t("admin.settings.custom_roles.loading")}</p>
    ) : (
      <Problems error={list.error} />
    );
  }
  return (
    <>
      <RoleForm
        key={`${key}-${String(stored.version)}`}
        organizationId={me.organizationId}
        stored={stored}
        others={list.data.filter((r) => r.key !== key)}
        justSaved={savedVersion === stored.version}
        onSaved={setSavedVersion}
      />
      <DeleteRole
        key={`delete-${key}-${String(stored.version)}`}
        organizationId={me.organizationId}
        role={stored}
        others={list.data.filter((r) => r.key !== key)}
      />
    </>
  );
}

function Check(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly isDisabled?: boolean;
  readonly onChange: (value: boolean) => void;
}) {
  return (
    <CheckboxField
      isSelected={props.isSelected}
      isDisabled={props.isDisabled ?? false}
      onChange={props.onChange}
    >
      <CheckboxButton className={styles.check}>
        <span className={styles.box} aria-hidden="true" />
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

/** What the confirmation panel lists. */
function Asked(props: { readonly asked: RoleConfirmation; readonly verb: string }) {
  const { asked } = props;
  return (
    <>
      {asked.permissions.length === 0 ? null : (
        <>
          <p>{t("admin.settings.custom_roles.this_gives_people_more_than")}</p>
          <ul>
            {asked.permissions.map((p) => (
              <li key={p.permission}>
                <strong>{PERMISSION_NAMES[p.permission] ?? p.permission}.</strong> {p.message}
              </li>
            ))}
          </ul>
        </>
      )}
      {asked.grants === 0 ? null : (
        <>
          <p>
            {t("admin.settings.custom_roles.n_grants_of_this_role_verb", {
              grants: asked.grants,
              verb: props.verb,
            })}
          </p>
          <ul>
            {asked.people.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function RoleForm(props: {
  readonly organizationId: string;
  readonly stored?: CustomRole;
  readonly others: readonly CustomRole[];
  readonly justSaved?: boolean;
  readonly onSaved?: (version: number) => void;
}) {
  const { stored, organizationId } = props;
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [newKey, setNewKey] = useState("");
  const [label, setLabel] = useState(stored?.label ?? "");
  const [description, setDescription] = useState(stored?.description ?? "");
  const [permissions, setPermissions] = useState<readonly string[]>(stored?.permissions ?? []);
  const [asked, setAsked] = useState<RoleConfirmation>();
  const [edited, setEdited] = useState(false);
  const reauth = useReauthenticated(t("admin.settings.custom_roles.to_save_this_role"));
  const key = stored?.key ?? newKey.trim();

  const save = useMutation({
    mutationFn: (confirmation: RoleConfirmation | undefined) =>
      api<{ role: CustomRole }>(`/api/custom-roles/${key}`, {
        method: "PUT",
        body: {
          role: {
            key,
            label: label.trim(),
            ...(description.trim() === "" ? {} : { description: description.trim() }),
            // Core's order, whatever order they were ticked in.
            permissions: ROLE_PERMISSIONS.filter((p) => permissions.includes(p)),
          },
          ...(confirmation === undefined || confirmation.permissions.length === 0
            ? {}
            : { confirm: confirmation.permissions.map((p) => p.permission) }),
          ...(confirmation === undefined || confirmation.grants === 0
            ? {}
            : { confirmHolders: confirmation.grants }),
        },
        ...(stored === undefined ? { ifNoneMatch: true } : { ifMatch: stored.version }),
      }),
    onSuccess: async (reply) => {
      setAsked(undefined);
      setEdited(false);
      props.onSaved?.(reply.role.version);
      await queries.invalidateQueries({ queryKey: rolesKey(organizationId) });
      if (stored === undefined) await navigate(`/settings/roles/${reply.role.key}`);
    },
    onError: (error, sent) => {
      const next =
        error instanceof ApiError && error.code === "confirmation_required"
          ? roleConfirmationOf(issuesOf(error.body))
          : undefined;
      setAsked(withConfirmed(next, sent));
    },
  });

  function change(apply: () => void) {
    // While a save is on its way the form stays as sent.
    if (save.isPending) return;
    apply();
    setEdited(true);
    setAsked(undefined);
    if (save.error !== null) save.reset();
  }
  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!ROLE_KEY.test(key) || label.trim() === "" || permissions.length === 0) return;
    void reauth
      .run(async () => {
        await save.mutateAsync(undefined);
      })
      .catch(() => undefined);
  }

  const error = save.error;
  const conflict = error instanceof ApiError && error.status === 412;
  const confirming = asked !== undefined;
  const keyProblem =
    stored === undefined && newKey !== "" && !ROLE_KEY.test(newKey.trim())
      ? t("admin.settings.custom_roles.use_1_to_40_lower_case")
      : stored === undefined && Object.hasOwn(ROLE_NAMES, newKey.trim())
        ? t("admin.settings.custom_roles.that_is_a_built_in_role")
        : undefined;
  const missing = label.trim() === "" || permissions.length === 0 || !ROLE_KEY.test(key);

  return (
    <>
      <form
        className={records.layout}
        onSubmit={submit}
        aria-label={t("admin.settings.custom_roles.role")}
      >
        <div className={records.panel}>
          <div>
            <h2 className={records.sectionTitle}>
              {stored === undefined
                ? t("admin.settings.custom_roles.new_role")
                : label.trim() || stored.key}
            </h2>
            {stored === undefined ? null : (
              <p className={records.meta}>
                {t("admin.settings.custom_roles.key_key_what", {
                  key: stored.key,
                  what:
                    stored.grants === 0
                      ? t("admin.settings.custom_roles.nobody_holds_it")
                      : t("admin.settings.custom_roles.n_grants", { grants: stored.grants }),
                })}
              </p>
            )}
          </div>
          <div className={records.grid}>
            {stored === undefined ? (
              <TextInput
                label={t("admin.settings.custom_roles.key")}
                value={newKey}
                isReadOnly={save.isPending}
                onChange={(v) => {
                  change(() => {
                    setNewKey(v);
                  });
                }}
                isRequired
                maxLength={40}
                help={t("admin.settings.custom_roles.grants_and_the_change_log")}
                errors={keyProblem === undefined ? undefined : [keyProblem]}
              />
            ) : null}
            <TextInput
              label={t("admin.settings.custom_roles.name")}
              value={label}
              isReadOnly={save.isPending}
              onChange={(v) => {
                change(() => {
                  setLabel(v);
                });
              }}
              isRequired
              maxLength={100}
              help={t("admin.settings.custom_roles.what_staff_see_such_as")}
            />
            <TextInput
              label={t("admin.settings.custom_roles.description")}
              value={description}
              isReadOnly={save.isPending}
              onChange={(v) => {
                change(() => {
                  setDescription(v);
                });
              }}
              maxLength={500}
              help={t("admin.settings.custom_roles.optional_who_the_role_is")}
            />
          </div>
          <fieldset className={records.fieldset}>
            <legend className={records.legend}>
              {t("admin.settings.custom_roles.permissions_on_the_site_where")}
            </legend>
            <div className={styles.checks}>
              {ROLE_PERMISSIONS.map((p) => (
                <Check
                  key={p}
                  label={`${PERMISSION_NAMES[p] ?? p}${SENSITIVE.has(p) ? ` ${t("admin.settings.custom_roles.asks_to_confirm")}` : ""}`}
                  isSelected={permissions.includes(p)}
                  isDisabled={save.isPending}
                  onChange={(on) => {
                    change(() => {
                      setPermissions((now) => (on ? [...now, p] : now.filter((x) => x !== p)));
                    });
                  }}
                />
              ))}
            </div>
            <p className={records.meta}>
              {t("admin.settings.custom_roles.adding_editing_deleting_publishing_and")}
            </p>
          </fieldset>
          <div aria-live="polite">
            {props.justSaved === true && !edited ? (
              <Note tone="green">{t("admin.settings.custom_roles.saved")}</Note>
            ) : null}
          </div>
          {conflict && stored === undefined ? (
            <KeyTaken />
          ) : conflict ? (
            <div role="alert">
              <Note tone="amber">
                {t("admin.settings.custom_roles.someone_else_changed_this_role")}{" "}
                <Button
                  variant="link"
                  onPress={() => {
                    void queries.invalidateQueries({ queryKey: rolesKey(organizationId) });
                  }}
                >
                  {t("admin.settings.custom_roles.show_the_latest_version")}
                </Button>{" "}
                {t("admin.settings.custom_roles.your_changes_here_are_dropped")}
              </Note>
            </div>
          ) : confirming ? null : (
            <Problems error={error} />
          )}
          <div className={records.actions}>
            <Button
              type="submit"
              isDisabled={save.isPending || confirming || missing || reauth.form !== null}
            >
              {stored === undefined
                ? t("admin.settings.custom_roles.make_the_role")
                : t("admin.settings.custom_roles.save")}
            </Button>
          </div>
        </div>
        <ConfirmPanel
          isOpen={asked !== undefined}
          title={t("admin.settings.custom_roles.save_this_role")}
          confirmLabel={t("admin.settings.custom_roles.save_it")}
          busy={save.isPending}
          onCancel={() => {
            setAsked(undefined);
            save.reset();
            // A save waiting for the password is dropped with it.
            reauth.cancel();
          }}
          onConfirm={() => {
            const sent = asked;
            void reauth
              .run(async () => {
                await save.mutateAsync(sent);
              })
              .catch(() => undefined);
          }}
        >
          {asked === undefined ? null : (
            <Asked
              asked={asked}
              verb={t("admin.settings.custom_roles.change_what_their_holders_may_do")}
            />
          )}
        </ConfirmPanel>
      </form>
      {/* Outside the form: the re-entry form is a form of its own, whose sending would save this one too (S-1531). */}
      {reauth.form}
    </>
  );
}

function DeleteRole(props: {
  readonly organizationId: string;
  readonly role: CustomRole;
  readonly others: readonly CustomRole[];
}) {
  const { role, organizationId } = props;
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const [moveTo, setMoveTo] = useState("");
  const [asked, setAsked] = useState<RoleConfirmation>();
  const reauth = useReauthenticated(t("admin.settings.custom_roles.to_delete_this_role"));
  const holders = useQuery({
    queryKey: ["custom-role-holders", organizationId, role.key, role.version],
    queryFn: async () =>
      (await api<{ holders: Holder[] }>(`/api/custom-roles/${role.key}/holders`)).holders,
    enabled: open && role.grants > 0,
  });
  const remove = useMutation({
    mutationFn: (confirmation: RoleConfirmation | undefined) =>
      api(`/api/custom-roles/${role.key}/delete`, {
        method: "POST",
        ifMatch: role.version,
        body: {
          ...(role.grants === 0 ? {} : { moveTo }),
          ...(confirmation === undefined || confirmation.permissions.length === 0
            ? {}
            : { confirm: confirmation.permissions.map((p) => p.permission) }),
          ...(confirmation === undefined || confirmation.grants === 0
            ? {}
            : { confirmHolders: confirmation.grants }),
        },
      }),
    onSuccess: async () => {
      setAsked(undefined);
      setOpen(false);
      await queries.invalidateQueries({ queryKey: rolesKey(organizationId) });
      await navigate("/settings/roles", { replace: true });
    },
    onError: (error, sent) => {
      setAsked(
        withConfirmed(
          error instanceof ApiError && error.code === "confirmation_required"
            ? roleConfirmationOf(issuesOf(error.body))
            : undefined,
          sent,
        ),
      );
    },
  });
  const targets = [
    ...MOVE_TO_BUILT_IN.map((r) => ({ id: r, label: ROLE_NAMES[r] ?? r })),
    ...props.others.filter((r) => ROLE_KEY.test(r.key)).map((r) => ({ id: r.key, label: r.label })),
  ];
  const needsTarget = role.grants > 0;
  return (
    <section className={records.panel} aria-labelledby="delete-role">
      <h2 id="delete-role" className={records.sectionTitle}>
        {t("admin.settings.custom_roles.delete_this_role")}
      </h2>
      {needsTarget ? (
        <>
          <p className={records.meta}>
            {t("admin.settings.custom_roles.people_hold_this_role_choose")}
          </p>
          <Choice
            label={t("admin.settings.custom_roles.move_its_holders_to")}
            value={moveTo}
            placeholder={t("admin.settings.custom_roles.choose_a_role")}
            options={targets}
            isDisabled={remove.isPending}
            onChange={(v) => {
              setMoveTo(v);
              setAsked(undefined);
              if (remove.error !== null) remove.reset();
            }}
          />
        </>
      ) : (
        <p className={records.meta}>{t("admin.settings.custom_roles.nobody_holds_this_role")}</p>
      )}
      {asked === undefined ? <Problems error={remove.error} /> : null}
      <div className={records.actions}>
        <Button
          variant="secondary"
          isDisabled={remove.isPending || open || (needsTarget && moveTo === "")}
          onPress={() => {
            setOpen(true);
          }}
        >
          {t("admin.settings.custom_roles.delete_the_role")}
        </Button>
      </div>
      <ConfirmPanel
        isOpen={open}
        danger
        title={t("admin.settings.custom_roles.delete_role", { role: role.label })}
        confirmLabel={t("admin.settings.custom_roles.delete_it")}
        busy={remove.isPending}
        onCancel={() => {
          setOpen(false);
          setAsked(undefined);
          remove.reset();
          // A deletion waiting for the password is dropped with it.
          reauth.cancel();
        }}
        onConfirm={() => {
          const sent = asked;
          void reauth
            .run(async () => {
              await remove.mutateAsync(sent);
            })
            .catch(() => undefined);
        }}
      >
        {asked !== undefined ? (
          <Asked
            asked={asked}
            verb={t("admin.settings.custom_roles.move_to_find", {
              find: targets.find((t) => t.id === moveTo)?.label ?? moveTo,
            })}
          />
        ) : needsTarget ? (
          <>
            <p>
              {t("admin.settings.custom_roles.its_holders_move_to_find_then", {
                find: targets.find((t) => t.id === moveTo)?.label ?? moveTo,
              })}
            </p>
            {holders.data === undefined ? null : (
              <ul>
                {holders.data.map((h) => (
                  <li key={h.assignmentId}>{h.displayName}</li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p>{t("admin.settings.custom_roles.the_role_is_deleted_this")}</p>
        )}
      </ConfirmPanel>
      {reauth.form}
    </section>
  );
}
