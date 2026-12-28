/**
 * "Use on the sign-in screens" (T-124k2, D-409), on a digital asset's
 * screen for system managers: the organization's chosen pictures (up to
 * 12, each with its credit line), and this asset added with a credit line,
 * its credit changed, or taken away. A picture shows on the sign-in screens
 * only while the asset is published on a site open to everyone and not
 * hidden from the public. The server decides who may: anyone else sees no
 * panel (403).
 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Field, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { issuesIn } from "./model";
import { RecordPanel } from "./RecordPanel";
import styles from "./Records.module.css";

interface Chosen {
  readonly recordId: string;
  readonly credit: string;
  readonly chosenAt: string;
  readonly title: string;
  /** The site the asset is on, which may not be this one (S-1532). */
  readonly siteId: string | null;
}

interface ChosenList {
  readonly pictures: readonly Chosen[];
  readonly max: number;
}

export const signInPicturesKey = ["organization", "sign-in-pictures"] as const;

const PROBLEMS: Readonly<Record<string, string>> = {
  invalid_credit: "sign_in_pictures.problem.credit",
  too_many_pictures: "sign_in_pictures.problem.too_many",
  not_an_asset: "sign_in_pictures.problem.not_an_asset",
};

export function SignInPicturePanel(props: { readonly siteId: string; readonly recordId: string }) {
  const queries = useQueryClient();
  const list = useQuery({
    queryKey: signInPicturesKey,
    queryFn: () => api<ChosenList>("/api/organization/sign-in-pictures"),
    retry: false,
  });
  const mine = list.data?.pictures.find((p) => p.recordId === props.recordId);
  const [credit, setCredit] = useState<string>();
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status !== undefined) statusRef.current?.focus();
  }, [status]);

  async function send(remove: boolean) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    let result: { tone: "green" | "amber"; text: string };
    try {
      const path = `/api/records/${encodeURIComponent(props.recordId)}/sign-in-picture`;
      if (remove) {
        await api(path, { method: "DELETE", site: props.siteId });
      } else {
        await api(path, {
          method: "PUT",
          body: { credit: credit ?? mine?.credit ?? "" },
          site: props.siteId,
        });
      }
      result = {
        tone: "green",
        text: t(
          remove
            ? "sign_in_pictures.done.removed"
            : mine === undefined
              ? "sign_in_pictures.done.chosen"
              : "sign_in_pictures.done.saved",
        ),
      };
      setCredit(undefined);
    } catch (error) {
      const code =
        error instanceof ApiError && error.status === 422
          ? issuesIn(error.body)[0]?.code
          : undefined;
      const key = code !== undefined && Object.hasOwn(PROBLEMS, code) ? PROBLEMS[code] : undefined;
      result = { tone: "amber", text: key === undefined ? problemText(error) : t(key) };
    }
    await queries.invalidateQueries({ queryKey: signInPicturesKey });
    setStatus(result);
    setBusy(false);
    sending.current = false;
  }

  // Only system managers choose the sign-in pictures.
  if (list.isError && list.error instanceof ApiError && [401, 403].includes(list.error.status)) {
    return null;
  }

  return (
    <RecordPanel titleId="sign-in-pictures-title" title={t("sign_in_pictures.title")}>
      <p className={styles.meta}>{t("sign_in_pictures.help")}</p>
      <div ref={statusRef} tabIndex={-1} aria-live="polite" aria-atomic="true">
        {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
      </div>
      {list.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : list.isError ? (
        <Note tone="amber" alert>
          {t("sign_in_pictures.unreadable", { problem: problemText(list.error) })}
        </Note>
      ) : (
        <>
          <Field
            label={t("sign_in_pictures.credit")}
            name="sign-in-credit"
            value={credit ?? mine?.credit ?? ""}
            onChange={setCredit}
            maxLength={200}
            help={t("sign_in_pictures.credit_help")}
          />
          <p>
            <Button
              variant="primary"
              isDisabled={busy || (credit ?? mine?.credit ?? "").trim() === ""}
              onPress={() => void send(false)}
            >
              {t(mine === undefined ? "sign_in_pictures.choose" : "sign_in_pictures.save")}
            </Button>{" "}
            {mine === undefined ? null : (
              <Button variant="secondary" isDisabled={busy} onPress={() => void send(true)}>
                {t("sign_in_pictures.remove")}
              </Button>
            )}
          </p>
          <p className={styles.meta}>
            {t("sign_in_pictures.count", { count: list.data.pictures.length, max: list.data.max })}
          </p>
          {list.data.pictures.length === 0 ? null : (
            <ul aria-label={t("sign_in_pictures.list")}>
              {list.data.pictures.map((p) => (
                <li key={p.recordId}>
                  {p.siteId === null ? (
                    p.title
                  ) : (
                    <TextLink href={`/sites/${p.siteId}/records/${p.recordId}`}>{p.title}</TextLink>
                  )}
                  {" · "}
                  {p.credit}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </RecordPanel>
  );
}
