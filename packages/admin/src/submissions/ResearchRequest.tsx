/**
 * A research request from the public site becomes reading-room requests
 * waiting for staff (T-198f, D-521): on a research request submission, the
 * site's reading-room staff choose the researcher (one already in the
 * register whose email or name matches, or the visitor added as a new one
 * from what they sent), then the boxes, folders or items asked for, each
 * entered as an ordinary request (`POST /api/researchers/:id/requests`,
 * status "requested", noting the submission's day), and the submission is
 * archived. Nothing is made from a visitor's form without a person doing
 * it: the server's own checks and permissions (D-344, D-352) apply to every
 * step, and a step refused shows why. Loaded only when opened.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button } from "../components/ui";
import { t } from "../i18n";
import { RecordPicker, type Picked } from "../records/RecordPicker";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";

interface ResearcherRow {
  readonly researcher: {
    readonly id: string;
    readonly name: string;
    readonly email?: string;
  };
}

/** The fields of a visitor's research request this panel uses (core's FORM_FIELDS). */
export interface ResearchAnswers {
  readonly name?: string;
  readonly email?: string;
  readonly phone?: string;
  readonly topic?: string;
}

const enc = encodeURIComponent;

function folded(text: string | undefined): string {
  return (text ?? "").trim().toLowerCase();
}

/**
 * The researcher in the register this request most likely is: the same
 * email, else the same name, but never someone of that name whose email is
 * another one (S-1757): two people can share a name.
 */
export function likelyResearcher(
  rows: readonly ResearcherRow[],
  answers: ResearchAnswers,
): ResearcherRow | undefined {
  const email = folded(answers.email);
  const name = folded(answers.name);
  return (
    (email === "" ? undefined : rows.find((r) => folded(r.researcher.email) === email)) ??
    (name === ""
      ? undefined
      : rows.find((r) => {
          const theirs = folded(r.researcher.email);
          return (
            folded(r.researcher.name) === name &&
            (email === "" || theirs === "" || theirs === email)
          );
        }))
  );
}

export default function ResearchRequest(props: {
  readonly siteId: string;
  readonly submissionId: string;
  readonly receivedAt: string;
  readonly answers: ResearchAnswers;
  readonly onDone: (text: string) => void;
}) {
  const { siteId, answers } = props;
  const queries = useQueryClient();
  const [chosen, setChosen] = useState<string>();
  const [picked, setPicked] = useState<Picked>();
  const [asked, setAsked] = useState<readonly Picked[]>([]);
  const register = useQuery({
    queryKey: ["researchers", siteId],
    queryFn: async () =>
      (await api<{ researchers: ResearcherRow[] }>(`/api/researchers?siteId=${enc(siteId)}`))
        .researchers,
  });
  const match = register.data === undefined ? undefined : likelyResearcher(register.data, answers);
  const researcherId = chosen ?? match?.researcher.id;

  const add = useMutation({
    mutationFn: () =>
      api<{ researcher: { id: string } }>("/api/researchers", {
        body: {
          researcher: {
            siteId,
            name: answers.name ?? "",
            ...(answers.email === undefined ? {} : { email: answers.email }),
            ...(answers.phone === undefined ? {} : { phone: answers.phone }),
            ...(answers.topic === undefined ? {} : { topic: answers.topic }),
          },
        },
      }),
    onSuccess: async (reply) => {
      setChosen(reply.researcher.id);
      await queries.invalidateQueries({ queryKey: ["researchers", siteId] });
    },
  });

  const send = useMutation({
    mutationFn: async () => {
      if (researcherId === undefined) return;
      const day = props.receivedAt.slice(0, 10);
      for (const record of asked) {
        await api(`/api/researchers/${enc(researcherId)}/requests`, {
          body: { request: { recordId: record.id, note: t("research_request.note", { day }) } },
        });
        // Made: off the list, so trying again after a refusal never asks twice.
        setAsked((now) => now.filter((r) => r.id !== record.id));
      }
      await api(`/api/sites/${enc(siteId)}/submissions/${enc(props.submissionId)}/status`, {
        method: "PUT",
        body: { status: "archived" },
      });
    },
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: ["site", siteId, "submissions"] });
      await queries.invalidateQueries({ queryKey: ["checkouts"] });
      props.onDone(t("research_request.done"));
    },
  });

  return (
    <section className={records.panel} aria-label={t("research_request.title")}>
      <h3 className={records.sectionTitle}>{t("research_request.title")}</h3>
      <p className={records.meta}>{t("research_request.lead")}</p>
      {researcherId === undefined ? (
        <div className={settings.row}>
          <Button
            variant="secondary"
            isDisabled={
              // Not before the register is read: they may be in it already (S-1757).
              register.data === undefined || add.isPending || (answers.name ?? "").trim() === ""
            }
            onPress={() => {
              add.mutate();
            }}
          >
            {t("research_request.add_researcher", { name: answers.name ?? "" })}
          </Button>
        </div>
      ) : (
        <p>
          {t("research_request.researcher", {
            name:
              register.data?.find((r) => r.researcher.id === researcherId)?.researcher.name ??
              answers.name ??
              "",
          })}
        </p>
      )}
      <Problems error={add.error ?? register.error} />
      {researcherId === undefined ? null : (
        <>
          <RecordPicker
            label={t("research_request.record")}
            siteId={siteId}
            value={picked}
            onChange={(next) => {
              setPicked(undefined);
              if (next !== undefined && !asked.some((r) => r.id === next.id)) {
                setAsked([...asked, next]);
              }
            }}
          />
          {asked.length === 0 ? (
            <p className={records.meta}>{t("research_request.none_yet")}</p>
          ) : (
            <ul>
              {asked.map((r) => (
                <li key={r.id}>
                  {r.title}{" "}
                  <Button
                    variant="secondary"
                    onPress={() => {
                      setAsked(asked.filter((a) => a.id !== r.id));
                    }}
                  >
                    {t("research_request.remove", { title: r.title })}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className={settings.row}>
            <Button
              isDisabled={send.isPending || asked.length === 0}
              onPress={() => {
                send.mutate();
              }}
            >
              {t("research_request.send", { count: asked.length })}
            </Button>
          </div>
          <Problems error={send.error} />
        </>
      )}
    </section>
  );
}
