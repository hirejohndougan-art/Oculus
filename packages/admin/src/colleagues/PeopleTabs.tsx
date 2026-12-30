/** Messages and People, side by side (S-3300, John's mockup), and People's own two views (S-3330). */
import { Link, useLocation } from "react-router";
import frame from "../frame/Frame.module.css";
import { t } from "../i18n";
import { usePeople } from "../people/shared";

const under = (path: string, top: string) => path === top || path.startsWith(`${top}/`);
const current = (here: boolean) => (here ? { "aria-current": "page" as const } : {});

export function PeopleTabs() {
  const { pathname } = useLocation();
  // Managing people is a view of the People page, at the address it always had.
  const people = under(pathname, "/directory") || under(pathname, "/people");
  return (
    <nav className={frame.areaTabs} aria-label={t("messages.tabs")}>
      <ul className={frame.areaTabList}>
        <li>
          <Link className={frame.areaTab} to="/messages" {...current(under(pathname, "/messages"))}>
            {t("messages.title")}
          </Link>
        </li>
        <li>
          <Link className={frame.areaTab} to="/directory" {...current(people)}>
            {t("colleagues.title")}
          </Link>
        </li>
      </ul>
    </nav>
  );
}

/** Directory and Manage, for someone the server lets manage people. */
export function PeopleViews(props: { readonly view: "directory" | "manage" }) {
  if (usePeople().data === undefined) return null;
  return (
    <nav className={frame.areaTabs} aria-label={t("people.views")}>
      <ul className={frame.areaTabList}>
        <li>
          <Link className={frame.areaTab} to="/directory" {...current(props.view === "directory")}>
            {t("people.view_directory")}
          </Link>
        </li>
        <li>
          <Link className={frame.areaTab} to="/people" {...current(props.view === "manage")}>
            {t("people.view_manage")}
          </Link>
        </li>
      </ul>
    </nav>
  );
}
