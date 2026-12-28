/**
 * Work that goes on after its answer needs a server that stays up (S-1462).
 * In one-request mode the process ends with its answer (cgi.ts), so an import
 * started there was said to have begun and then never ran: it is refused in
 * plain words instead. The always-running app takes the same requests.
 */
import { issue } from "@oculus/core";
import type { OculusReply } from "./routes.js";

export function needsRunningServer(endsWithAnswer: boolean | undefined, reply: OculusReply) {
  if (endsWithAnswer !== true) return undefined;
  reply.status(422);
  return {
    error: "invalid",
    issues: [
      issue(
        [],
        "needs_running_server",
        "This web host stops Oculus after each answer, so an import that takes this long can't run here. Bring in smaller files, or ask whoever runs the server to turn on the always-running app.",
      ),
    ],
  };
}
