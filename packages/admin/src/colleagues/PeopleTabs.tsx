/** Messages and People, side by side (S-3300, John's mockup). */
import { NavLink } from "react-router";
import frame from "../frame/Frame.module.css";
import { t } from "../i18n";

export function PeopleTabs() {
  return (
    <nav className={frame.areaTabs} aria-label={t("messages.tabs")}>
      <ul className={frame.areaTabList}>
        {(["/messages", "/directory"] as const).map((to) => (
          <li key={to}>
            <NavLink className={frame.areaTab} to={to}>
              {t(to === "/messages" ? "messages.title" : "colleagues.title")}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
