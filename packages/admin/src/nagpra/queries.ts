/**
 * The staff API's NAGPRA summaries and inventories (T-171c, D-607) for the
 * admin's screens (T-171c2), through the fetch wrapper (D-073). In memory only.
 */
import { useQuery } from "@tanstack/react-query";
import type { NagpraRequestState, NagpraWindow } from "@oculus/core/nagpra-requests";
import { api } from "../api";

export type Kind = "summary" | "inventory";
export type Reminder = "overdue" | "within_30_days" | "within_90_days";

export interface DocumentFields {
  readonly title: string;
  readonly situation: string;
  readonly situationOn: string | null;
  readonly description: string;
  readonly location: string;
  readonly acquisition: string;
  readonly hazards: string;
  readonly other: string;
}

export interface DocumentSummary extends DocumentFields {
  readonly id: string;
  readonly siteId: string;
  readonly kind: Kind;
  readonly version: number;
  readonly dueOn: string;
  readonly dueSource: string;
  readonly completedOn: string | null;
  readonly items: number;
  readonly extensionsWaiting: number;
  readonly workedOutDue: string;
  readonly overdue: boolean;
  readonly noticeDue: string | null;
  readonly reminder: Reminder | null;
  readonly noticeReminder: Reminder | null;
  readonly noticeSubmittedOn: string | null;
  readonly noticeReturnedOn: string | null;
  readonly noticePublishedOn: string | null;
  /** Its repatriation requests (T-171e): how many are open, and the soonest last day. */
  readonly requestsOpen: number;
  readonly requestDueOn: string | null;
  readonly requestReminder: Reminder | null;
}

export interface Entry {
  readonly recordId: string;
  readonly title: string | null;
  readonly category: string | null;
  readonly individuals: number | null;
  readonly objects: number;
  readonly determination: string | null;
  readonly note: string;
}

export interface Extension {
  readonly id: string;
  readonly requestedOn: string;
  readonly agreedBy: readonly string[];
  readonly plan: string;
  readonly funding: string;
  readonly dueBefore: string;
  readonly outcome: "requested" | "granted" | "denied";
  readonly decidedOn: string | null;
  readonly newDueOn: string | null;
}

export type PartyKind = "indian_tribe" | "native_hawaiian_organization" | "lineal_descendant";

export interface Party {
  readonly recordId: string;
  readonly title: string | null;
  readonly agentType: string | null;
  readonly kind: PartyKind;
}

export interface ConsultationFields {
  readonly heldOn: string;
  readonly method: string;
  readonly subject: string;
  readonly parties: readonly string[];
  readonly present: string;
  readonly proof: string;
  readonly receivedOn: string | null;
  readonly responseDays: number | null;
  readonly outcome: "pending" | "concurrence" | "disagreement" | "nonresponse";
  readonly notes: string;
}

/** A letter or other file kept with a consultation (T-171d2). */
export interface ConsultationFile {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly mediaType: string;
  readonly createdAt: string;
}

export interface ConsultationEntry extends ConsultationFields {
  readonly id: string;
  readonly version: number;
  readonly responseDueOn: string | null;
  readonly responseOverdue: boolean;
  readonly files: readonly ConsultationFile[];
}

/** One step of a repatriation request (T-171e). */
export interface RequestStep {
  readonly id: string;
  readonly kind: string;
  readonly outcome: string | null;
  readonly doneOn: string;
  readonly resolvedOn: string | null;
  readonly text: string;
  readonly lateReason: string;
  readonly exitId: string | null;
  readonly takenBackAt: string | null;
  readonly takenBackReason: string | null;
  readonly late: boolean;
}

export interface RepatriationRequest {
  readonly id: string;
  readonly version: number;
  readonly receivedOn: string;
  readonly parties: readonly string[];
  readonly records: readonly string[];
  readonly support: string;
  readonly sensitive: string;
  readonly notes: string;
  readonly steps: readonly RequestStep[];
  readonly status: NagpraRequestState["status"];
  readonly countedOn: string | null;
  readonly due: NagpraWindow | null;
  readonly reminder: Reminder | null;
  readonly allowed: NagpraRequestState["allowed"];
  readonly competing: readonly {
    readonly id: string;
    readonly documentTitle: string;
    readonly receivedOn: string;
  }[];
  readonly open: boolean;
}

export interface DocumentView extends DocumentSummary {
  readonly today: string;
  readonly entries: readonly Entry[];
  readonly totals: { readonly individuals: number; readonly objects: number };
  readonly extensions: readonly Extension[];
  readonly parties: readonly Party[];
  readonly consultations: readonly ConsultationEntry[];
  readonly requests: readonly RepatriationRequest[];
  readonly canChange: boolean;
}

export interface DocumentList {
  readonly today: string;
  readonly documents: readonly DocumentSummary[];
  readonly canCreateOn: readonly string[];
}

export interface HistoryEvent {
  readonly id: string;
  readonly at: string;
  readonly actor: string;
  readonly actorName: string;
  readonly action: string;
}

const enc = encodeURIComponent;
export const documentsKey = ["nagpra", "documents"] as const;
export const documentKey = (id: string) => ["nagpra", "document", id] as const;
export const historyKey = (id: string) => ["nagpra", "document-history", id] as const;
export const documentPath = (id: string) => `/api/nagpra/documents/${enc(id)}`;

export function useDocuments() {
  return useQuery({
    queryKey: documentsKey,
    queryFn: () => api<DocumentList>("/api/nagpra/documents"),
    retry: false,
  });
}

export function useDocument(id: string) {
  return useQuery({
    queryKey: documentKey(id),
    queryFn: () => api<DocumentView>(documentPath(id)),
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function useHistory(id: string, enabled: boolean) {
  return useQuery({
    queryKey: historyKey(id),
    enabled,
    queryFn: async () =>
      (await api<{ readonly changes: readonly HistoryEvent[] }>(`${documentPath(id)}/history`))
        .changes,
  });
}

/** A consultation's files (T-171d2): upload here, `/:fileId` to take one off, `/:fileId/content` to download. */
export const consultationFilesPath = (id: string, consultationId: string) =>
  `${documentPath(id)}/consultations/${enc(consultationId)}/files`;
