/**
 * System settings › Fonts for printed forms (S-127d, D-840): which of the
 * optional Chinese, Japanese and Korean fonts are installed, and a download
 * of one, started by a system manager. Each file comes only from the pinned
 * official source and is checked against its pinned SHA-256 before it is
 * kept in the files folder (`@oculus/service/cjk-fonts`). This module, and
 * that one, load on first use: never at start-up.
 */
import type { CjkFontId, Fetcher } from "@oculus/service/cjk-fonts";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  recentSignIn,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

interface Shared {
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  /** The files folder (`OCULUS_FILES_DIR`), if this server has one. */
  readonly filesDir?: string | undefined;
  /** How files are fetched (tests); the platform's `fetch` otherwise. */
  readonly fetcher?: Fetcher;
}

const IDS: readonly CjkFontId[] = ["sc", "tc", "jp", "kr"];

export function printedFontsApiRoutes(shared: Shared): OculusRoute[] {
  const { signedIn, filesDir } = shared;
  return [
    {
      method: "GET",
      path: "/api/system/printed-fonts",
      handler: signedIn("read", false, async (_request, _reply, { session }) => {
        if (!session.systemAdmin) throw new Refusal(403, "not_permitted");
        const cjk = await import("@oculus/service/cjk-fonts");
        return {
          source: cjk.CJK_FONT_SOURCE,
          filesFolder: filesDir !== undefined,
          fonts: await cjk.cjkFontStates(filesDir),
        };
      }),
    },
    {
      method: "POST",
      path: "/api/system/printed-fonts/:id/download",
      handler: signedIn("write", true, async (request, reply, { session }) => {
        if (!session.systemAdmin) throw new Refusal(403, "not_permitted");
        const extra = onlyKeys(objectBody(request), [], reply);
        if (extra) return extra;
        const id = IDS.find((x) => x === request.params.id);
        if (id === undefined) throw new Refusal(404, "not_found");
        recentSignIn(session);
        const cjk = await import("@oculus/service/cjk-fonts");
        try {
          const fonts = await cjk.downloadCjkFont(filesDir, id, {
            ...(shared.fetcher === undefined ? {} : { fetcher: shared.fetcher }),
          });
          return { source: cjk.CJK_FONT_SOURCE, filesFolder: filesDir !== undefined, fonts };
        } catch (error) {
          if (!(error instanceof cjk.CjkDownloadError)) throw error;
          if (error.reason === "no_files_folder") throw new Refusal(409, "no_files_folder");
          if (error.reason === "unreachable") throw new Refusal(502, "font_source_unreachable");
          // Not the pinned file: nothing was kept.
          throw new Refusal(502, "font_mismatch");
        }
      }),
    },
  ];
}
