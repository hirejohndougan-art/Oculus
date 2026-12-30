/** Staff, Visitors and Junk above the list (S-3360): only for someone who reads a site's visitors. */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../api";
import frame from "../frame/Frame.module.css";
import { t } from "../i18n";
import { VISITORS_KEY, VISITOR_MESSAGES, type VisitorInbox } from "./model";

export type Box = "staff" | "visitors" | "junk";
const PATHS: Readonly<Record<Box, string>> = {
  staff: "/messages",
  visitors: "/messages/visitors",
  junk: "/messages/junk",
};

export function Boxes(props: { readonly box: Box }) {
  const counts = useQuery({
    queryKey: [...VISITORS_KEY, "counts"],
    queryFn: () => api<VisitorInbox>(`${VISITOR_MESSAGES}?limit=1`, { background: true }),
  }).data;
  if (counts === undefined || counts.sites.length === 0) return null;
  const waiting = { staff: 0, visitors: counts.unread, junk: counts.junk };
  return (
    <nav className={frame.areaTabs} aria-label={t("visitorbox.boxes")}>
      <ul className={frame.areaTabList}>
        {(["staff", "visitors", "junk"] as const).map((box) => (
          <li key={box}>
            <Link
              className={frame.areaTab}
              to={PATHS[box]}
              {...(box === props.box ? { "aria-current": "page" as const } : {})}
            >
              {waiting[box] === 0
                ? t(`visitorbox.box.${box}`)
                : t("visitorbox.box_count", {
                    box: t(`visitorbox.box.${box}`),
                    count: waiting[box],
                  })}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
