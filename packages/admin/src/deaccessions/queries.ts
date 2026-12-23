/**
 * The staff API's deaccession routes (T-146b, D-339) for the admin's
 * screens, through the fetch wrapper (D-073): versions go as `If-Match`,
 * every change with the CSRF token. Everything stays in the Query cache,
 * in memory only.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { t } from "../i18n";

export const REASON_LABELS: Readonly<Record<string, string>> = {
  get outside_scope() {
    return t("admin.deaccessions.queries.outside_the_collecting_scope");
  },
  get duplicate() {
    return t("admin.deaccessions.queries.a_duplicate");
  },
  get poor_condition() {
    return t("admin.deaccessions.queries.poor_condition_beyond_repair");
  },
  get hazardous() {
    return t("admin.deaccessions.queries.hazardous");
  },
  get lacks_provenance() {
    return t("admin.deaccessions.queries.lacks_provenance");
  },
  get repatriation() {
    return t("admin.deaccessions.queries.repatriation");
  },
  get returned_to_owner() {
    return t("admin.deaccessions.queries.returned_to_its_owner");
  },
  get lost_or_stolen() {
    return t("admin.deaccessions.queries.lost_or_stolen");
  },
  get better_cared_for_elsewhere() {
    return t("admin.deaccessions.queries.better_cared_for_elsewhere");
  },
  get legal_requirement() {
    return t("admin.deaccessions.queries.a_legal_requirement");
  },
  get other() {
    return t("admin.deaccessions.queries.other");
  },
};

export const METHOD_LABELS: Readonly<Record<string, string>> = {
  get transfer() {
    return t("admin.deaccessions.queries.transfer_to_another_institution");
  },
  get return_to_donor() {
    return t("admin.deaccessions.queries.return_to_the_donor");
  },
  get return_to_owner() {
    return t("admin.deaccessions.queries.return_to_the_owner");
  },
  get repatriation() {
    return t("admin.deaccessions.queries.repatriation");
  },
  get exchange() {
    return t("admin.deaccessions.queries.exchange");
  },
  get sale() {
    return t("admin.deaccessions.queries.sale");
  },
  get destruction() {
    return t("admin.deaccessions.queries.destruction");
  },
  get recycling() {
    return t("admin.deaccessions.queries.recycling");
  },
  get lost() {
    return t("admin.deaccessions.queries.lost");
  },
  get stolen() {
    return t("admin.deaccessions.queries.stolen");
  },
};

export const STATUS_LABELS: Readonly<Record<string, string>> = {
  get proposed() {
    return t("admin.deaccessions.queries.proposed");
  },
  get approved() {
    return t("admin.deaccessions.queries.approved");
  },
  get rejected() {
    return t("admin.deaccessions.queries.rejected");
  },
  get cancelled() {
    return t("admin.deaccessions.queries.cancelled");
  },
  get completed() {
    return t("admin.deaccessions.queries.completed");
  },
};

export const NOTICE_LABELS: Readonly<Record<string, string>> = {
  get not_needed() {
    return t("admin.deaccessions.queries.the_donor_needn_t_be_told");
  },
  get to_notify() {
    return t("admin.deaccessions.queries.the_donor_is_to_be_told");
  },
  get notified() {
    return t("admin.deaccessions.queries.the_donor_was_told");
  },
};

export interface Deaccession {
  readonly id: string;
  readonly organizationId: string;
  readonly number: string;
  readonly status: string;
  readonly recordIds: readonly string[];
  readonly reason: string;
  readonly reasonNote?: string;
  readonly proposedBy: string;
  readonly proposedOn: string;
  readonly donorNotice: string;
  readonly notifiedOn?: string;
  readonly restrictionsReviewed?: boolean;
  readonly approval?: {
    readonly kind: string;
    readonly by: string;
    readonly approvedOn?: string;
    readonly decidedOn?: string;
    readonly minute?: string;
    readonly note?: string;
  };
  readonly rejectionNote?: string;
  readonly disposal?: {
    readonly method: string;
    readonly recipient?: string;
    readonly recipientId?: string;
    readonly proceeds?: string;
    readonly currency?: string;
    readonly proceedsFund?: string;
    readonly disposedOn?: string;
    readonly note?: string;
  };
  readonly completedOn?: string;
  readonly notes?: string;
}

export interface DeaccessionView {
  readonly deaccession: Deaccession;
  readonly version: number;
  readonly updatedAt: string;
  readonly checks?: readonly {
    readonly recordId: string;
    readonly onAgreedLoan: boolean;
    readonly inOpenExhibition: boolean;
    readonly deedRestricted: boolean;
    readonly published: boolean;
  }[];
  readonly titles?: Readonly<Record<string, string>>;
  /** Parts filed under its records and scans of them that it doesn't name (S-312). */
  readonly parts?: readonly {
    readonly recordId: string;
    readonly underId: string;
    readonly via: "part" | "scan";
    readonly workflowState: string;
    readonly open: boolean;
    readonly title: string;
  }[];
  readonly partsNotShown?: number;
  readonly partsOpen?: boolean;
}

export const DEACCESSIONS_KEY = ["deaccessions"] as const;
export const deaccessionKey = (id: string) => ["deaccession", id] as const;

const enc = encodeURIComponent;

export function useDeaccessions() {
  return useQuery({
    queryKey: DEACCESSIONS_KEY,
    queryFn: () => api<{ deaccessions: DeaccessionView[] }>("/api/deaccessions"),
  });
}

export function useDeaccession(id: string, enabled = true) {
  return useQuery({
    queryKey: deaccessionKey(id),
    queryFn: () => api<DeaccessionView>(`/api/deaccessions/${enc(id)}`),
    enabled,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

/** Saves the whole deaccession: a new proposal without `id`, otherwise at `version`. */
export function saveDeaccession(
  deaccession: Omit<Deaccession, "id" | "organizationId" | "proposedBy">,
  id: string | undefined,
  version: number,
): Promise<DeaccessionView> {
  return id === undefined
    ? api<DeaccessionView>("/api/deaccessions", { method: "POST", body: { deaccession } })
    : api<DeaccessionView>(`/api/deaccessions/${enc(id)}`, {
        method: "PUT",
        body: { deaccession },
        ifMatch: version,
      });
}
