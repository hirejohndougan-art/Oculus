/**
 * The session waiting for its second step, read once when a screen opens
 * (`GET /api/sign-in/pending`, which also hands this page its CSRF token).
 * Without one (expired, or never signed in) the person goes back to the
 * Login screen.
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { ApiError, api } from "../api";
import type { PendingState } from "../types";
import { t } from "../i18n";

export function usePendingSession(): PendingState | undefined {
  const navigate = useNavigate();
  const [state, setState] = useState<PendingState>();
  useEffect(() => {
    let live = true;
    api<PendingState>("/api/sign-in/pending")
      .then((reply) => {
        if (live) setState(reply);
      })
      .catch((error: unknown) => {
        if (!live) return;
        const notice =
          error instanceof ApiError && error.status === 401
            ? t("admin.screens.pending.sign_in_first_a_sign_in")
            : t("admin.screens.pending.oculus_couldn_t_be_reached_try");
        void navigate("/sign-in", { replace: true, state: { notice } });
      });
    return () => {
      live = false;
    };
  }, [navigate]);
  return state;
}
