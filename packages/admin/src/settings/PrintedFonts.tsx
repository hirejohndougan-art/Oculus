/**
 * System settings › Fonts for printed forms (S-127d, D-840): the Chinese,
 * Japanese and Korean fonts the printed forms need, an optional download
 * kept out of the repository and releases. A system manager downloads each
 * language's font here, after a recent sign-in; the server fetches it only
 * from the fonts' official source and keeps it only if it matches the
 * pinned hash. Until a language's font is installed, a form in it prints
 * its letters as "?" and says so. Once it is, its bold weight can be
 * downloaded too (S-837); until then headings in it print in the regular.
 */
import { CardTable } from "../components/CardTable";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import { useReauthenticated } from "../people/Reauth";
import records from "../records/Records.module.css";

interface FontState {
  readonly id: "sc" | "tc" | "jp" | "kr";
  readonly bytes: number;
  readonly installed: boolean;
  readonly boldBytes: number;
  readonly boldInstalled: boolean;
}

type Weight = "regular" | "bold";

interface FontsReply {
  readonly source: string;
  readonly filesFolder: boolean;
  readonly fonts: readonly FontState[];
}

const KEY = ["system", "printed-fonts"] as const;

const megabytes = (bytes: number) => (bytes / 1_000_000).toFixed(1);

const LANGUAGE: Record<FontState["id"], string> = {
  sc: "printed_fonts.language.sc",
  tc: "printed_fonts.language.tc",
  jp: "printed_fonts.language.jp",
  kr: "printed_fonts.language.kr",
};

/** What a refused download means, in words. */
function downloadProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "font_mismatch") return t("printed_fonts.mismatch");
    if (error.code === "font_source_unreachable") return t("printed_fonts.unreachable");
    if (error.code === "no_files_folder") return t("printed_fonts.no_folder");
  }
  return problemText(error);
}

export function PrintedFonts() {
  const queries = useQueryClient();
  const list = useQuery({
    queryKey: KEY,
    queryFn: () => api<FontsReply>("/api/system/printed-fonts"),
  });
  const reauth = useReauthenticated(t("printed_fonts.reauth"));
  const [busy, setBusy] = useState<string>();
  const [status, setStatus] = useState<string>();
  const [problem, setProblem] = useState<string>();

  async function download(font: FontState, weight: Weight) {
    setBusy(`${font.id}:${weight}`);
    setProblem(undefined);
    setStatus(undefined);
    try {
      await reauth.run(async () => {
        try {
          const reply = await api<FontsReply>(
            `/api/system/printed-fonts/${encodeURIComponent(font.id)}/download`,
            { method: "POST", body: weight === "bold" ? { weight } : {} },
          );
          queries.setQueryData(KEY, reply);
          setStatus(
            t(weight === "bold" ? "printed_fonts.done_bold" : "printed_fonts.done", {
              language: t(LANGUAGE[font.id]),
            }),
          );
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(downloadProblem(error));
        }
      });
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <>
      <SettingsTitle>{t("printed_fonts.title")}</SettingsTitle>
      <p>{t("printed_fonts.lead")}</p>
      {list.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : list.isError ? (
        <Note tone="amber" alert>
          {problemText(list.error)}
        </Note>
      ) : (
        <>
          {list.data.filesFolder ? null : <Note tone="amber">{t("printed_fonts.no_folder")}</Note>}
          <div className={records.tableWrap}>
            <CardTable className={records.table}>
              <caption>{t("printed_fonts.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("printed_fonts.column.language")}</th>
                  <th scope="col">{t("printed_fonts.column.state")}</th>
                  <th scope="col">{t("printed_fonts.column.action")}</th>
                </tr>
              </thead>
              <tbody>
                {list.data.fonts.map((font) => (
                  <tr key={font.id}>
                    <td>{t(LANGUAGE[font.id])}</td>
                    <td>
                      {font.installed
                        ? font.boldInstalled
                          ? t("printed_fonts.installed_bold")
                          : t("printed_fonts.installed")
                        : t("printed_fonts.not_installed")}
                    </td>
                    <td>
                      {font.installed && font.boldInstalled ? null : (
                        <Button
                          variant="secondary"
                          isDisabled={busy !== undefined || !list.data.filesFolder}
                          onPress={() => void download(font, font.installed ? "bold" : "regular")}
                        >
                          {busy?.startsWith(`${font.id}:`) === true
                            ? t("printed_fonts.downloading")
                            : font.installed
                              ? t("printed_fonts.download_bold", {
                                  language: t(LANGUAGE[font.id]),
                                  size: megabytes(font.boldBytes),
                                })
                              : t("printed_fonts.download", {
                                  language: t(LANGUAGE[font.id]),
                                  size: megabytes(font.bytes),
                                })}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </CardTable>
          </div>
          <p>{t("printed_fonts.source", { source: list.data.source })}</p>
        </>
      )}
      <div role="status">{status === undefined ? null : <Note tone="green">{status}</Note>}</div>
      <div role="alert">{problem === undefined ? null : <Note tone="amber">{problem}</Note>}</div>
      {reauth.form}
    </>
  );
}
