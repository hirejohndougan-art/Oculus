/**
 * The staff API's deaccession routes (T-146b, D-339) for the admin's
 * screens, through the fetch wrapper (D-073): versions go as `If-Match`,
 * every change with the CSRF token. Everything stays in the Query cache,
 * in memory only.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

export const REASON_LABELS: Readonly<Record<string, string>> = {
  outside_scope: "Outside the collecting scope",
  duplicate: "A duplicate",
  poor_condition: "Poor condition beyond repair",
  hazardous: "Hazardous",
  lacks_provenance: "Lacks provenance",
  repatriation: "Repatriation",
  returned_to_owner: "Returned to its owner",
  lost_or_stolen: "Lost or stolen",
  better_cared_for_elsewhere: "Better cared for elsewhere",
  legal_requirement: "A legal requirement",
  other: "Other",
};

export const METHOD_LABELS: Readonly<Record<string, string>> = {
  transfer: "Transfer to another institution",
  return_to_donor: "Return to the donor",
  return_to_owner: "Return to the owner",
  repatriation: "Repatriation",
  exchange: "Exchange",
  sale: "Sale",
  destruction: "Destruction",
  recycling: "Recycling",
  lost: "Lost",
  stolen: "Stolen",
};

export const STATUS_LABELS: Readonly<Record<string, string>> = {
  proposed: "Proposed",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
  completed: "Completed",
};

export const NOTICE_LABELS: Readonly<Record<string, string>> = {
  not_needed: "The donor needn't be told",
  to_notify: "The donor is to be told",
  notified: "The donor was told",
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
