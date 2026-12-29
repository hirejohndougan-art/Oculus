/** Reproductions (S-630): the requests, one, a record's requests and a file as a copy, each fetched when shown. */
import { Suspense } from "react";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const List = lazyPart(() => import("./RequestList"));
const One = lazyPart(() => import("./RequestScreen"));
const OfRecord = lazyPart(() => import("./RecordRequests"));
const Copy = lazyPart(() => import("./CopyPanel"));

/** `/sites/:siteId/copy-requests` and `/sites/:siteId/copy-requests/:requestId`. */
export function CopyRequestsLazy(props: { readonly one?: boolean }) {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      {props.one === true ? <One /> : <List />}
    </Suspense>
  );
}

/** What a record's page says of copies: the requests naming it, and a digital file's own details. */
export function RecordCopiesLazy(props: {
  readonly recordId: string;
  readonly siteId: string;
  readonly kind: string;
}) {
  return (
    <Suspense fallback={null}>
      {props.kind === "digital_asset" ? (
        <Copy recordId={props.recordId} siteId={props.siteId} />
      ) : null}
      <OfRecord recordId={props.recordId} />
    </Suspense>
  );
}
