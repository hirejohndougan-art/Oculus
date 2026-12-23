/**
 * The staff API's exhibition routes (T-154b, D-316) for the admin's
 * screens, through the fetch wrapper (D-073): versions go as `If-Match`,
 * every change with the CSRF token. Exhibitions belong to the organization,
 * not a site. Everything stays in the Query cache, in memory only.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { t } from "../i18n";

export const EXHIBITION_TYPES = ["permanent", "temporary", "travelling"] as const;
export const EXHIBITION_STATUSES = ["planned", "installed", "closed", "cancelled"] as const;

export const TYPE_LABELS: Readonly<Record<string, string>> = {
  get permanent() {
    return t("admin.exhibitions.queries.permanent");
  },
  get temporary() {
    return t("admin.exhibitions.queries.temporary");
  },
  get travelling() {
    return t("admin.exhibitions.queries.travelling");
  },
};
export const STATUS_LABELS: Readonly<Record<string, string>> = {
  get planned() {
    return t("admin.exhibitions.queries.planned");
  },
  get installed() {
    return t("admin.exhibitions.queries.installed");
  },
  get closed() {
    return t("admin.exhibitions.queries.closed");
  },
  get cancelled() {
    return t("admin.exhibitions.queries.cancelled");
  },
};

export interface ExhibitedObject {
  readonly recordId: string;
  readonly section?: string;
  readonly case?: string;
  readonly position?: string;
  readonly onDisplayFrom?: string;
  readonly onDisplayUntil?: string;
  readonly note?: string;
}

export interface Exhibition {
  readonly id: string;
  readonly organizationId: string;
  readonly number: string;
  readonly title: string;
  readonly type: string;
  readonly status: string;
  readonly venue?: string;
  readonly gallery?: string;
  readonly opensOn?: string;
  readonly closesOn?: string;
  readonly curatorIds: readonly string[];
  readonly locationId?: string;
  readonly onlineExhibit?: string;
  readonly notes?: string;
  readonly objects: readonly ExhibitedObject[];
}

export interface ExhibitionView {
  readonly exhibition: Exhibition;
  readonly version: number;
  readonly updatedAt: string;
  readonly overlaps: readonly {
    readonly recordId: string;
    readonly exhibitionId: string;
    readonly number: string;
    readonly title: string;
  }[];
  /** The titles of the records it names, by ID (one exhibition's read and save only). */
  readonly titles?: Readonly<Record<string, string>>;
}

export const EXHIBITIONS_KEY = ["exhibitions"] as const;
export const exhibitionKey = (id: string) => ["exhibition", id] as const;
export const recordExhibitionsKey = (id: string) => ["record", id, "exhibitions"] as const;

const enc = encodeURIComponent;

export function useExhibitions() {
  return useQuery({
    queryKey: EXHIBITIONS_KEY,
    queryFn: () => api<{ exhibitions: ExhibitionView[] }>("/api/exhibitions"),
  });
}

export function useExhibition(id: string, enabled = true) {
  return useQuery({
    queryKey: exhibitionKey(id),
    queryFn: () => api<ExhibitionView>(`/api/exhibitions/${enc(id)}`),
    enabled,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useRecordExhibitions(recordId: string) {
  return useQuery({
    queryKey: recordExhibitionsKey(recordId),
    queryFn: () =>
      api<{ exhibitions: ExhibitionView[] }>(`/api/records/${enc(recordId)}/exhibitions`),
  });
}

/** Saves the whole exhibition: a new one without `id`, otherwise at `version`. */
export function saveExhibition(
  exhibition: Omit<Exhibition, "id" | "organizationId">,
  id: string | undefined,
  version: number,
): Promise<ExhibitionView> {
  return id === undefined
    ? api<ExhibitionView>("/api/exhibitions", { method: "POST", body: { exhibition } })
    : api<ExhibitionView>(`/api/exhibitions/${enc(id)}`, {
        method: "PUT",
        body: { exhibition },
        ifMatch: version,
      });
}

/** What installing or closing did (T-154c). */
export interface ExhibitionMoves {
  readonly view: ExhibitionView;
  readonly moved: readonly { readonly recordId: string }[];
  readonly left: readonly { readonly recordId: string; readonly why: string }[];
}

/** Installs or closes the exhibition at `version` (T-154c). */
export function moveExhibition(
  id: string,
  action: "install" | "close",
  version: number,
): Promise<ExhibitionMoves> {
  return api<ExhibitionMoves>(`/api/exhibitions/${enc(id)}/${action}`, {
    method: "POST",
    body: {},
    ifMatch: version,
  });
}
