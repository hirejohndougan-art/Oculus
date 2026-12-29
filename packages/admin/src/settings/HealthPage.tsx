/**
 * System settings › Health (S-3150, John, 2026-12-29): "Check my setup", what
 * the server lets Oculus do and the Problems list on one page, in that order.
 * They were three tabs; each one's old address opens this page at its part.
 */
import { useIsFetching } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { SavedPages } from "./SavedPages";
import { SystemHealth } from "./SystemHealth";
import { SystemProblems } from "./SystemProblems";
import { SystemSetup } from "./SystemSetup";

export function HealthPage() {
  const { pathname } = useLocation();
  const problems = useRef<HTMLDivElement>(null);
  const toProblems = pathname === "/settings/problems";
  // Once what is above it has come, so the list isn't pushed away again.
  const settled = useIsFetching() === 0;
  const went = useRef(false);
  useEffect(() => {
    if (!toProblems) went.current = false;
    if (!toProblems || !settled || went.current) return;
    // A moment's quiet: on the first draw nothing has been asked for yet.
    const quiet = setTimeout(() => {
      went.current = true;
      problems.current?.focus({ preventScroll: true });
      // Not in every test DOM.
      if (typeof problems.current?.scrollIntoView === "function")
        problems.current.scrollIntoView({ block: "start" });
    }, 150);
    return () => {
      clearTimeout(quiet);
    };
  }, [toProblems, settled]);
  return (
    <>
      <SystemSetup />
      <SystemHealth />
      <div ref={problems} tabIndex={-1} role="group" aria-labelledby="problems-title">
        <SystemProblems />
      </div>
      <SavedPages />
    </>
  );
}
