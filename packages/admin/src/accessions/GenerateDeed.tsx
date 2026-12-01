/**
 * Starting and closing a deed from its accession (T-073c3b, D-214), on the
 * accession's deed screen (`/accessions/:id/deed`, the set S-076 kept):
 *
 * - **Generate a deed** (`GenerateDeed`): choose one of the organization's
 *   approved templates, then either make a donor link for it (T-067d's
 *   one-time link, `POST /api/deed-form-links`, its staff note the
 *   accession's number; emailed when an address is given; its address shown
 *   once, to copy or open on a tablet) or download the paper form
 *   (`GET /api/deed-templates/:id/pdf?accessionId=`: the approved version,
 *   with the donor's name, the day received and the materials; never
 *   contact details). Nothing here makes a template public: only an
 *   approved template is offered, and a link opens only on a site that
 *   offers it.
 * - **Mark the deed** (`MarkThisDeed`): sent, or signed on a day (today
 *   unless changed). It saves the whole accession again from the version
 *   read, with only the deed's status and signing day changed, as the Deeds
 *   list's marks do (MarkDeed.tsx); the service logs who marked it signed
 *   (T-066c). A save that holds published records back offers to withdraw
 *   them (HeldBack.tsx).
 */
import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import records from "../records/Records.module.css";
import {
  LINKS_KEY,
  TEMPLATES_KEY,
  linkProblem,
  type Made,
  type TemplateSummary,
} from "./DonorLinks";
import { HeldBack } from "./HeldBack";
import styles from "./Links.module.css";
import { markProblem, markedInput } from "./MarkDeed";
import { deedHolds, type AccessionLink, type AccessionView } from "./model";
import {
  ACCESSIONS_KEY,
  DONORS_KEY,
  accessionKey,
  deedHistoryKey,
  updateAccession,
} from "./queries";

/** Where the paper form of `templateId`, filled from `accessionId`, downloads from. */
export function paperFormUrl(templateId: string, accessionId: string): string {
  return `/api/deed-templates/${encodeURIComponent(templateId)}/pdf?accessionId=${encodeURIComponent(accessionId)}`;
}

/** Today in the browser's own calendar, `YYYY-MM-DD`. */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function GenerateDeed(props: { readonly view: AccessionView }) {
  const queries = useQueryClient();
  const me = useMe();
  const titleId = useId();
  const a = props.view.accession;
  const templates = useQuery({
    queryKey: TEMPLATES_KEY,
    queryFn: () => api<{ templates: TemplateSummary[] }>("/api/deed-templates"),
  });
  const approved = (templates.data?.templates ?? []).filter((t) => t.status === "approved");
  const sites = me.data?.sites ?? [];
  const [templateId, setTemplateId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [days, setDays] = useState("14");
  const [emailTo, setEmailTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [made, setMade] = useState<Made>();
  const [copied, setCopied] = useState(false);

  const chosenTemplate = approved.some((t) => t.id === templateId)
    ? templateId
    : (approved[0]?.id ?? "");
  const chosenSite = sites.some((s) => s.siteId === siteId) ? siteId : (sites[0]?.siteId ?? "");

  async function makeLink() {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    setMade(undefined);
    setCopied(false);
    try {
      const body: Record<string, unknown> = {
        siteId: chosenSite,
        templateId: chosenTemplate,
        days: Number(days),
        // For staff only: which accession the link is for (donors never see it).
        note: a.number.value,
        ...(emailTo.trim() === "" ? {} : { emailTo: emailTo.trim() }),
      };
      setMade(await api<Made>("/api/deed-form-links", { method: "POST", body }));
      setEmailTo("");
      await queries.invalidateQueries({ queryKey: LINKS_KEY });
    } catch (error) {
      setProblem(linkProblem(error));
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const address = made === undefined ? undefined : (made.url ?? made.path);
  return (
    <section className={styles.panel} aria-labelledby={titleId}>
      <h2 className={styles.panelTitle} id={titleId}>
        Generate a deed
      </h2>
      {templates.isPending ? (
        <p role="status">Loading the deed templates…</p>
      ) : templates.isError ? (
        <Note tone="amber">
          The deed templates couldn&apos;t be loaded. {linkProblem(templates.error)}
        </Note>
      ) : approved.length === 0 ? (
        <Note tone="blue">
          There is no approved deed of gift template yet. Approve one under Deed templates first.
        </Note>
      ) : (
        <>
          <p className={styles.help}>
            Send {a.sourceAgent.label} a link to sign online, open it on a tablet here, or print the
            paper form. The donor&apos;s name, the day the materials arrived and what arrived are
            filled in from this accession; contact details never are.
          </p>
          <div className={styles.grid}>
            <label className={styles.label}>
              Deed template
              <select
                className={styles.select}
                name="templateId"
                value={chosenTemplate}
                onChange={(event) => {
                  setTemplateId(event.target.value);
                }}
              >
                {approved.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.language})
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className={styles.actions}>
            <a className={records.downloadLink} href={paperFormUrl(chosenTemplate, a.id)} download>
              Download the paper form (PDF)
            </a>
          </div>
          <h3 className={records.sectionTitle}>Or a link to sign online</h3>
          <div className={styles.grid}>
            <label className={styles.label}>
              Site the form opens on
              <select
                className={styles.select}
                name="siteId"
                value={chosenSite}
                onChange={(event) => {
                  setSiteId(event.target.value);
                }}
              >
                {sites.map((s) => (
                  <option key={s.siteId} value={s.siteId}>
                    {s.siteName}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.label}>
              Days it stays open
              <input
                className={styles.input}
                name="days"
                type="number"
                min={1}
                max={60}
                value={days}
                onChange={(event) => {
                  setDays(event.target.value);
                }}
              />
            </label>
            <label className={styles.label}>
              Email it to the donor (optional)
              <input
                className={styles.input}
                name="emailTo"
                type="email"
                autoComplete="off"
                value={emailTo}
                onChange={(event) => {
                  setEmailTo(event.target.value);
                }}
              />
              <span className={styles.help}>
                Leave empty to copy the link or use it on a tablet. Its note for staff is{" "}
                {a.number.value}.
              </span>
            </label>
          </div>
          <div className={styles.actions}>
            <Button
              variant="primary"
              isDisabled={busy || chosenSite === "" || chosenTemplate === ""}
              onPress={() => {
                void makeLink();
              }}
            >
              Make a donor link
            </Button>
          </div>
        </>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {made === undefined || address === undefined ? null : (
        <div role="status">
          <Note tone="green">
            {made.emailed
              ? "The link was made and emailed to the donor. Mark the deed as sent below."
              : "The link was made. This is the only time its address is shown: copy it now."}
          </Note>
          <p className={styles.muted}>
            <code>{address}</code>
          </p>
          <div className={styles.actions}>
            <Button
              variant="secondary"
              onPress={() => {
                void copy(address);
              }}
            >
              {copied ? "Copied" : "Copy the link"}
            </Button>
            {made.url === undefined ? null : (
              <a
                className={styles.chip}
                href={`${made.url}&tablet=1`}
                target="_blank"
                rel="noreferrer noopener"
              >
                Open on this tablet
              </a>
            )}
          </div>
          {made.url === undefined ? (
            <p className={styles.help}>
              This site has no public address set here yet, so only the path is shown. Ask your
              administrator to add the site&apos;s public address.
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}

/** Marking this accession's deed sent, or signed on a day. */
export function MarkThisDeed(props: { readonly view: AccessionView }) {
  const queries = useQueryClient();
  const titleId = useId();
  const dayId = useId();
  const a = props.view.accession;
  const [signedOn, setSignedOn] = useState(() => localToday());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [held, setHeld] = useState<{
    key: number;
    ids: readonly string[];
    links: readonly AccessionLink[];
  }>();

  async function mark(status: "sent" | "signed") {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const saved = await updateAccession(
        a.id,
        markedInput(props.view, status, status === "signed" ? signedOn : undefined),
        props.view.version,
      );
      setHeld((now) =>
        saved.nowHeld.length > 0
          ? { key: (now?.key ?? 0) + 1, ids: saved.nowHeld, links: saved.accession.records }
          : undefined,
      );
      await queries.invalidateQueries({ queryKey: accessionKey(a.id) });
      await queries.invalidateQueries({ queryKey: deedHistoryKey(a.id) });
      await queries.invalidateQueries({ queryKey: ACCESSIONS_KEY });
      await queries.invalidateQueries({ queryKey: DONORS_KEY });
    } catch (error) {
      setProblem(markProblem(error));
    } finally {
      setBusy(false);
    }
  }

  const today = localToday();
  const badDay = signedOn !== "" && (!/^\d{4}-\d{2}-\d{2}$/.test(signedOn) || signedOn > today);
  return (
    <>
      {held === undefined ? null : (
        <HeldBack key={held.key} recordIds={held.ids} links={held.links} />
      )}
      {deedHolds(a.deedStatus) ? (
        <section className={styles.panel} aria-labelledby={titleId}>
          <h2 className={styles.panelTitle} id={titleId}>
            Mark the deed
          </h2>
          {a.deedStatus === "missing" ? (
            <div className={styles.actions}>
              <Button variant="secondary" isDisabled={busy} onPress={() => void mark("sent")}>
                Mark as sent
              </Button>
              <span className={styles.help}>Once the donor has the link or the paper form.</span>
            </div>
          ) : null}
          <div className={styles.grid}>
            <label className={styles.label} htmlFor={dayId}>
              Signed on
              <input
                id={dayId}
                className={styles.input}
                name="deedSignedOn"
                type="date"
                max={today}
                value={signedOn}
                aria-invalid={badDay}
                onChange={(event) => {
                  setSignedOn(event.target.value);
                }}
              />
              <span className={styles.help}>
                The day the donor signed. Leave it empty if you don&apos;t know.
              </span>
            </label>
          </div>
          <div className={styles.actions}>
            <Button
              variant="primary"
              isDisabled={busy || badDay}
              onPress={() => void mark("signed")}
            >
              Mark as signed
            </Button>
          </div>
          {badDay ? <Note tone="amber">The signing day can&apos;t be after today.</Note> : null}
          {problem === undefined ? null : (
            <Note tone="amber" alert>
              {problem}
            </Note>
          )}
        </section>
      ) : null}
    </>
  );
}
