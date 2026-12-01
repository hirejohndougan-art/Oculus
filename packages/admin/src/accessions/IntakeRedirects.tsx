/**
 * The old Intake addresses (S-076, D-198). Chat AC's first accession screens
 * lived under `/intake/...`; the kept set lives at `/accessions`, `/deeds`,
 * `/donors`, `/donor-links` and `/signed-forms`. A bookmark or a link kept
 * from the older screens lands on the kept one (`replace`, so Back doesn't
 * return to the old address).
 */
import { Navigate, generatePath, useParams, type RouteObject } from "react-router";

function Redirect(props: { readonly to: string }) {
  const params = useParams();
  return <Navigate to={generatePath(props.to, params)} replace />;
}

/** [old path, kept path]: the parameters keep their names. */
export const INTAKE_REDIRECTS: readonly (readonly [string, string])[] = [
  ["intake", "/accessions"],
  ["intake/accessions", "/accessions"],
  ["intake/accessions/new", "/accessions/new"],
  ["intake/accessions/:accessionId", "/accessions/:accessionId"],
  ["intake/deeds", "/deeds"],
  ["intake/donors", "/donors"],
  ["intake/donors/:agentId", "/donors/:agentId"],
  ["intake/donor-links", "/donor-links"],
  ["intake/signed-forms", "/signed-forms"],
  ["intake/signed-forms/:submissionId", "/signed-forms/:submissionId"],
];

export const intakeRedirectRoutes: RouteObject[] = INTAKE_REDIRECTS.map(([path, to]) => ({
  path,
  element: <Redirect to={to} />,
}));
