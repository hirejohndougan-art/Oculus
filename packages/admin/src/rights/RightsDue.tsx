/**
 * What rights and licenses end soon, on a site's first page (S-629): left
 * out when none do, or the server doesn't give the list.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { RIGHTS_KEY, type RightsList } from "./rights-words";

export default function RightsDue(props: { readonly siteId: string }) {
  const list = useQuery({
    queryKey: [...RIGHTS_KEY, props.siteId, "due"],
    queryFn: () =>
      api<RightsList>(`/api/rights-records?siteId=${encodeURIComponent(props.siteId)}&due=true`),
    retry: false,
  });
  const due = list.data?.rights ?? [];
  if (due.length === 0) return null;
  return (
    <Note tone={due.some((r) => r.state === "expired") ? "amber" : "blue"}>
      {t("rights.due.title", { count: due.length })}{" "}
      <TextLink href={`/sites/${props.siteId}/rights`}>{t("rights.due.link")}</TextLink>
    </Note>
  );
}
