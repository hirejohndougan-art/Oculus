/** Pieces the people screens share: site names, the in-page confirmation, queries. */
import { useEffect, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError, api } from "../api";
import { Button } from "../components/ui";
import type { Me } from "../types";
import styles from "./People.module.css";
import { ROLE_NAMES, type PeopleList, type RoleEntry } from "./types";
import { t } from "../i18n";

export const PEOPLE_KEY = ["people"] as const;
export const INVITATIONS_KEY = [...PEOPLE_KEY, "invitations"] as const;
export const ROLES_KEY = ["roles"] as const;

export function usePeople() {
  return useQuery({ queryKey: PEOPLE_KEY, queryFn: () => api<PeopleList>("/api/people") });
}

export function useRoles() {
  return useQuery({
    queryKey: ROLES_KEY,
    queryFn: async () => (await api<{ roles: RoleEntry[] }>("/api/roles")).roles,
  });
}

/** What the organization's own roles are called, by key; empty for people who may not read them. */
export type RoleNames = ReadonlyMap<string, string>;

export function useRoleNames(): RoleNames {
  const roles = useRoles();
  return new Map((roles.data ?? []).map((r) => [r.role, r.label]));
}

/** Whether a query was refused for lack of rights (403). */
export function refused(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403;
}

/** The organization's sites the signed-in person can name, by ID. */
export function siteNames(me: Me): ReadonlyMap<string, string> {
  return new Map(
    me.sites
      .filter((s) => s.organizationId === me.organizationId)
      .map((s) => [s.siteId, s.siteName]),
  );
}

/** "Cataloger on Invented Archive", "Site manager on every site". */
export function grantText(
  grant: { readonly role: string; readonly siteId: string | null; readonly scope?: string | null },
  sites: ReadonlyMap<string, string>,
  roles: RoleNames,
): string {
  // An exhibit given to edit is in the change log as a role is, though it is none (T-207f).
  const role =
    grant.role === "exhibit_editor"
      ? t("admin.people.shared.one_exhibit_to_edit")
      : (ROLE_NAMES[grant.role] ?? roles.get(grant.role) ?? grant.role);
  const site =
    grant.siteId === null
      ? t("admin.people.shared.every_site")
      : (sites.get(grant.siteId) ?? t("admin.people.shared.a_site_you_can_t_open"));
  const scope =
    grant.scope === null || grant.scope === undefined
      ? ""
      : `, ${t("admin.people.shared.one_collection")}`;
  return t("admin.people.shared.role_on_site_scope", { role, site, scope });
}

/**
 * An in-page confirmation for a dangerous action (no modal: T-046 found
 * React Aria's modals failing Alfa). Focus moves to it when it opens, and
 * back to what opened it when it closes.
 */
export function Confirm(props: {
  readonly id: string;
  readonly title: string;
  readonly children?: ReactNode;
  readonly confirmLabel: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly isDisabled?: boolean;
}) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const from = document.activeElement;
    box.current?.focus();
    return () => {
      // Back to the button that opened it, unless the focus has gone on by itself (S-1969).
      const now = document.activeElement;
      if ((now === null || now === document.body) && from instanceof HTMLElement) from.focus();
    };
  }, []);
  return (
    <section
      ref={box}
      className={styles.confirm}
      aria-labelledby={`confirm-${props.id}-title`}
      tabIndex={-1}
    >
      <h3 id={`confirm-${props.id}-title`} className={styles.confirmTitle}>
        {props.title}
      </h3>
      {props.children}
      <div className={styles.actions}>
        <Button variant="primary" onPress={props.onConfirm} isDisabled={props.isDisabled ?? false}>
          {props.confirmLabel}
        </Button>
        <Button variant="secondary" onPress={props.onCancel}>
          {t("admin.people.shared.cancel")}
        </Button>
      </div>
    </section>
  );
}
