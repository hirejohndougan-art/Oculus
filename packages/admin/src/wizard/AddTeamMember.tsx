/**
 * "Add a team member" (T-187): who (an email to invite, or someone already
 * in the organization), what they will do in plain words (catalog, scan,
 * review, work with donors, manage the site, or only look) mapped to the
 * roles, and on which site; the step says plainly what that lets them see
 * and do, and what it doesn't. Sends through the routes the people screens
 * use: `POST /api/invitations` (the link goes only to the address invited:
 * this screen never sees it) and `POST /api/people/:id/roles`. Both need a
 * recent sign-in (T-065): the wizard asks for the person's own password
 * again in the same form the people screens use, then they choose Save
 * again. No password of the new person is ever set or shown.
 *
 * An invitation carries the role (S-473): the server checks it as it checks
 * any grant, and gives it, as from the person who invited them, when they
 * accept. If it can't be given by then (the inviter has left, say) they join
 * without one, and it is given from their page under People. The wizard keeps a draft of its answers, as every wizard
 * does: an address typed into an unfinished wizard is kept for its owner
 * only, and can be deleted from "Unfinished wizards".
 */
import { useNavigate } from "react-router";
import { useState } from "react";
import { ApiError, api } from "../api";
import { t } from "../i18n";
import { Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { changeProblem } from "../people/changeProblem";
import { inviteProblem } from "../people/inviteProblem";
import { Reauth } from "../people/Reauth";
import { usePeople, useRoles, siteNames } from "../people/shared";
import { PERMISSION_NAMES, ROLE_NAMES, type RoleEntry } from "../people/types";
import { Wizard } from "./Wizard";
import { WizardProblem, type WizardStep } from "./model";

export const ADD_TEAM_MEMBER = "add-team-member";

export interface MemberAnswers {
  readonly mode: "email" | "existing";
  readonly email: string;
  readonly userId: string;
  readonly userLabel: string;
  readonly job: string;
  readonly siteId: string;
  /** "whole" (every record of the site) or "part" (one fonds, series or collection and what is filed in it). */
  readonly reach: string;
  readonly scopeId: string;
  readonly scopeLabel: string;
}

const EMPTY: MemberAnswers = Object.freeze({
  mode: "email",
  email: "",
  userId: "",
  userLabel: "",
  job: "",
  siteId: "",
  reach: "whole",
  scopeId: "",
  scopeLabel: "",
});

/** The jobs people do, in plain words, and the role each is. */
export const JOBS: readonly {
  readonly id: string;
  readonly label: string;
  readonly role: string;
}[] = Object.freeze([
  {
    id: "catalog",
    get label() {
      return t("admin.wizard.add_team_member.catalog_describe_items_and_people");
    },
    role: "cataloger",
  },
  {
    id: "scan",
    get label() {
      return t("admin.wizard.add_team_member.scan_attach_photographs_and_scans");
    },
    role: "scanner",
  },
  {
    id: "review",
    get label() {
      return t("admin.wizard.add_team_member.review_check_others_work_and_publish");
    },
    role: "reviewer",
  },
  {
    id: "donors",
    get label() {
      return t("admin.wizard.add_team_member.work_with_donors_gifts_deeds_and");
    },
    role: "donor_relations",
  },
  {
    id: "manage",
    get label() {
      return t("admin.wizard.add_team_member.manage_the_site_its_settings_and");
    },
    role: "site_manager",
  },
  {
    id: "look",
    get label() {
      return t("admin.wizard.add_team_member.only_look_see_records_change_nothing");
    },
    role: "read_only",
  },
]);

/** What a role doesn't allow, in the words that matter most, from the role's own permissions. */
const SENSITIVE: readonly string[] = [
  "donors.view",
  "finances.view",
  "researchers.view",
  "records.publish",
  "records.delete",
  "site.settings",
  "site.people",
];

export function roleSummary(role: RoleEntry): { can: string[]; cannot: string[] } {
  const name = (p: string) => PERMISSION_NAMES[p] ?? p;
  return {
    can: role.permissions.map(name),
    cannot: SENSITIVE.filter((p) => !role.permissions.includes(p)).map(name),
  };
}

export const MEMBER_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "who",
    get question() {
      return t("admin.wizard.add_team_member.who_is_joining_the_team");
    },
    get why() {
      return t("admin.wizard.add_team_member.an_invitation_goes_only_to_the");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "job",
    get question() {
      return t("admin.wizard.add_team_member.what_will_they_do");
    },
    get why() {
      return t("admin.wizard.add_team_member.each_job_is_a_role_and");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "site",
    get question() {
      return t("admin.wizard.add_team_member.on_which_site");
    },
    get why() {
      return t("admin.wizard.add_team_member.a_role_works_on_one_site");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "part",
    get question() {
      return t("admin.wizard.add_team_member.the_whole_catalog_or_one_part");
    },
    get why() {
      return t("admin.wizard.add_team_member.a_role_can_be_limited_to");
    },
    required: false,
    allowNotSure: true,
  },
]);

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function decodeMember(raw: unknown): MemberAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...EMPTY };
  for (const k of Object.keys(EMPTY)) {
    const v = a[k];
    if (v === undefined) continue;
    if (typeof v !== "string") return undefined;
    out[k] = v.slice(0, 500);
  }
  if (out.mode !== "email" && out.mode !== "existing") return undefined;
  return out as unknown as MemberAnswers;
}

/** The part of the catalog a role is limited to: the unit chosen, or null for the whole catalog (also when "not sure"). */
export function memberScope(a: MemberAnswers, notSure: readonly string[]): string | null {
  return a.reach === "part" && a.scopeId !== "" && !notSure.includes("part") ? a.scopeId : null;
}

export function memberAnswerText(
  step: WizardStep,
  a: MemberAnswers,
  sites: ReadonlyMap<string, string>,
): string {
  if (step.key === "who") {
    if (a.mode === "email")
      return EMAIL.test(a.email.trim())
        ? t("admin.wizard.add_team_member.invite_email", { email: a.email.trim() })
        : "";
    return a.userId === "" ? "" : a.userLabel || a.userId;
  }
  if (step.key === "job") return JOBS.find((j) => j.id === a.job)?.label ?? "";
  if (step.key === "part") {
    // Nothing chosen isn't "the whole catalog" (S-1966).
    if (a.reach === "part" && a.scopeId === "") return "";
    return a.reach === "part"
      ? t("admin.wizard.add_team_member.only_scope_label", {
          scopeLabel: a.scopeLabel || a.scopeId,
        })
      : t("admin.wizard.add_team_member.the_whole_catalog");
  }
  if (a.siteId === "") return "";
  return a.siteId === "*"
    ? t("admin.wizard.add_team_member.every_site")
    : (sites.get(a.siteId) ?? "");
}

export function AddTeamMember(props: {
  readonly siteId: string;
  readonly draftId?: string | null;
}) {
  const people = usePeople();
  const roles = useRoles();
  const me = useMe();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  if (people.isPending || roles.isPending || me.isPending)
    return <p role="status">{t("common.loading")}</p>;
  const rights = people.data?.rights;
  if (
    rights === undefined ||
    me.data === undefined ||
    (!rights.manageAccounts && rights.manageSites.length === 0)
  ) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("wizard.team.title")}</h1>
        <Note tone="blue">{t("wizard.team.no_rights")}</Note>
      </>
    );
  }
  // Only a system manager invites by email; a site manager gives a role to
  // someone already here, and isn't asked for an address (S-1966).
  const mayInvite = (a: MemberAnswers): MemberAnswers =>
    rights.manageAccounts ? a : { ...a, mode: "existing" };
  const names = siteNames(me.data);
  const siteChoices: { id: string; label: string }[] = [
    ...(rights.manageAccounts ? [...names.keys()] : rights.manageSites).map((id) => ({
      id,
      label: names.get(id) ?? t("admin.wizard.add_team_member.a_site_you_manage"),
    })),
    ...(rights.manageAccounts
      ? [{ id: "*", label: t("admin.wizard.add_team_member.every_site") }]
      : []),
  ];
  const jobChoices = JOBS.filter((j) => {
    const role = roles.data?.find((r) => r.role === j.role);
    return role?.grantable === true;
  });
  const members = (people.data?.people ?? []).filter(
    (p) => p.nameOnly !== true && p.disabled !== true,
  );

  async function save(a: MemberAnswers, notSure: readonly string[]) {
    const job = JOBS.find((j) => j.id === a.job);
    if (job === undefined) throw new ApiError(400, "bad_body", {});
    setConfirmed(false);
    // One part asked for and none chosen would give them all of it (S-1966).
    if (a.reach === "part" && a.scopeId === "" && !notSure.includes("part"))
      throw new WizardProblem(t("admin.wizard.add_team_member.choose_the_part"));
    try {
      if (a.mode === "email") {
        const sent = await api<{ email: string }>("/api/invitations", {
          body: {
            email: a.email.trim(),
            expiresInDays: 7,
            grant: {
              role: job.role,
              siteId: a.siteId === "*" ? null : a.siteId,
              scope: memberScope(a, notSure),
            },
          },
        });
        return {
          title: t("admin.wizard.add_team_member.the_invitation_to_email_they_get", {
            email: sent.email,
            role: ROLE_NAMES[job.role] ?? job.role,
            what:
              memberScope(a, notSure) === null
                ? ""
                : ` ${t("admin.wizard.add_team_member.limited_to_scope_label", { scopeLabel: a.scopeLabel || t("admin.wizard.add_team_member.the_part_you_chose") })}`,
          }),
          href: "/people",
        };
      }
      await api(`/api/people/${encodeURIComponent(a.userId)}/roles`, {
        body: {
          role: job.role,
          siteId: a.siteId === "*" ? null : a.siteId,
          scope: memberScope(a, notSure),
        },
      });
      return {
        title: t("admin.wizard.add_team_member.user_label_as_role", {
          userLabel: a.userLabel || t("admin.wizard.add_team_member.the_person"),
          role: ROLE_NAMES[job.role] ?? job.role,
        }),
        href: `/people/${encodeURIComponent(a.userId)}`,
      };
    } catch (error) {
      if (error instanceof ApiError && error.code === "reauthentication_required") {
        setAsking(true);
        setConfirmed(false);
        throw new ApiError(error.status, "reauthentication_asked", {});
      }
      if (a.mode === "email") throw new WizardProblem(inviteProblem(error), { cause: error });
      if (error instanceof ApiError && error.status === 409)
        throw new WizardProblem(changeProblem(error), { cause: error });
      throw error;
    }
  }

  const role = (a: MemberAnswers) =>
    roles.data?.find((r) => r.role === JOBS.find((j) => j.id === a.job)?.role);

  return (
    <>
      {asking ? (
        <Reauth
          what={t("admin.wizard.add_team_member.adding_someone_to_the_team")}
          onDone={() => {
            setAsking(false);
            setConfirmed(true);
          }}
          onCancel={() => {
            setAsking(false);
          }}
        />
      ) : null}
      {confirmed ? (
        <Note tone="green" alert>
          {t("wizard.team.save_again")}
        </Note>
      ) : null}
      <Wizard<MemberAnswers>
        key={props.draftId ?? "new"}
        siteId={props.siteId}
        wizard={ADD_TEAM_MEMBER}
        title={t("wizard.team.title")}
        lead={t("wizard.team.lead")}
        steps={MEMBER_STEPS}
        initial={mayInvite(EMPTY)}
        draftId={props.draftId ?? undefined}
        decode={(raw) => {
          const read = decodeMember(raw);
          return read === undefined ? undefined : mayInvite(read);
        }}
        encode={(a) => ({ ...a })}
        label={(a) =>
          (a.mode === "email" ? a.email.trim() : a.userLabel) ||
          t("admin.wizard.add_team_member.a_new_team_member")
        }
        renderStep={(step, a, set) => {
          if (step.key === "who") {
            return (
              <>
                <Choice
                  label={t("wizard.team.new_or_existing")}
                  value={a.mode}
                  onChange={(v) => {
                    set({ ...a, mode: v === "existing" ? "existing" : "email" });
                  }}
                  options={[
                    ...(rights.manageAccounts
                      ? [
                          {
                            id: "email",
                            label: t(
                              "admin.wizard.add_team_member.someone_new_invite_them_by_email",
                            ),
                          },
                        ]
                      : []),
                    {
                      id: "existing",
                      label: t("admin.wizard.add_team_member.someone_already_in_the_organization"),
                    },
                  ]}
                />
                {a.mode === "email" ? (
                  <TextInput
                    label={t("wizard.team.email")}
                    value={a.email}
                    onChange={(v) => {
                      set({ ...a, email: v });
                    }}
                    maxLength={254}
                    isRequired
                  />
                ) : (
                  <Choice
                    label={t("wizard.team.who")}
                    value={a.userId}
                    onChange={(v) => {
                      set({
                        ...a,
                        userId: v,
                        userLabel: members.find((p) => p.userId === v)?.displayName ?? "",
                      });
                    }}
                    options={members.map((p) => ({ id: p.userId, label: p.displayName }))}
                  />
                )}
              </>
            );
          }
          if (step.key === "job") {
            const picked = role(a);
            const summary = picked === undefined ? undefined : roleSummary(picked);
            return (
              <>
                <Choice
                  label={t("wizard.team.job")}
                  value={a.job}
                  onChange={(v) => {
                    set({ ...a, job: v });
                  }}
                  options={jobChoices.map((j) => ({ id: j.id, label: j.label }))}
                />
                {summary === undefined ? null : (
                  <div aria-live="polite">
                    <p>
                      {t("wizard.team.can", {
                        list: summary.can.join(", ") || t("wizard.team.nothing_yet"),
                      })}
                    </p>
                    <p>
                      {t("wizard.team.cannot", {
                        list: summary.cannot.join(", ") || t("wizard.team.nothing_listed"),
                      })}
                    </p>
                  </div>
                )}
              </>
            );
          }
          if (step.key === "part") {
            return (
              <>
                <Choice
                  label={t("wizard.team.reach")}
                  value={a.reach}
                  onChange={(v) => {
                    set({ ...a, reach: v === "part" ? "part" : "whole" });
                  }}
                  options={[
                    { id: "whole", label: t("admin.wizard.add_team_member.the_whole_catalog") },
                    {
                      id: "part",
                      label: t("admin.wizard.add_team_member.one_part_a_fonds_series_or"),
                    },
                  ]}
                />
                {a.reach === "part" ? (
                  <>
                    {a.scopeId === "" ? null : (
                      <p>
                        {t("wizard.team.limited_to")} <strong>{a.scopeLabel || a.scopeId}</strong>
                      </p>
                    )}
                    <CatalogPicker
                      label={t("wizard.team.find_part")}
                      want="record"
                      verb={t("admin.wizard.add_team_member.choose")}
                      onChoose={(hit) => {
                        set({ ...a, scopeId: hit.recordId, scopeLabel: hit.title });
                      }}
                    />
                  </>
                ) : null}
              </>
            );
          }
          return (
            <Choice
              label={t("wizard.team.site")}
              value={a.siteId}
              onChange={(v) => {
                set({ ...a, siteId: v });
              }}
              options={siteChoices}
            />
          );
        }}
        answerText={(step, a) => memberAnswerText(step, a, names)}
        fullForm={() => {
          // Inviting is a system manager's form; a site manager gives roles from each person's page.
          void navigate(rights.manageAccounts ? "/people/invite" : "/people");
        }}
        save={save}
        madeWhat=""
        saveLabel={t("admin.wizard.add_team_member.send_the_invitation_or_give_the")}
      />
      <p>
        <TextLink href="/people">{t("wizard.team.back_to_people")}</TextLink>
      </p>
    </>
  );
}
