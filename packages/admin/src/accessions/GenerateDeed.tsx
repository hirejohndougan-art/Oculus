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
 *   contact details), with a warning first when its font leaves letters
 *   out (S-123, `/pdf/check`). The form is fetched first and then saved
 *   (S-153), so a refusal (a template retired since the screen loaded, an
 *   ended sign-in, donor access taken away) is said in words instead of
 *   being saved as the file. Nothing here makes a template public: only an
 *   approved template is offered, and a link opens only on a site that
 *   offers it.
 * - **Mark the deed** (`MarkThisDeed`): sent, or signed on a day (today
 *   unless changed). It saves the whole accession again from the version
 *   read, with only the deed's status and signing day changed, as the Deeds
 *   list's marks do (MarkDeed.tsx); the service logs who marked it signed
 *   (T-066c). A save that holds published records back offers to withdraw
 *   them (HeldBack.tsx).
 */
import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, apiFile, problemText } from "../api";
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

/** Where the screen asks whether that paper form is faithful (S-123). */
export function paperCheckUrl(templateId: string, accessionId: string): string {
  return `/api/deed-templates/${encodeURIComponent(templateId)}/pdf/check?accessionId=${encodeURIComponent(accessionId)}`;
}

/** `GET /api/deed-templates/:id/pdf/check`'s answer. */
export interface PaperCheck {
  readonly pages: number;
  readonly replaced: number;
  readonly unprintable: readonly string[];
  readonly font: string;
}

/** A character for people: itself in quotes and its code point (some are invisible). */
export function characterText(char: string): string {
  const code = char.codePointAt(0) ?? 0;
  return `“${char}” (U+${code.toString(16).toUpperCase().padStart(4, "0")})`;
}

/** The warning when the paper form leaves letters out (S-123), else nothing. */
export function PaperWarning(props: { readonly check: PaperCheck }) {
  const { replaced, unprintable, font } = props.check;
  if (replaced <= 0) return null;
  const fontName = font === "standard" ? "Helvetica" : font;
  const listed = unprintable.map(characterText).join(", ");
  // The server lists at most 20: at 20 there may be more it didn't name.
  const more = unprintable.length >= 20 ? " (the first 20 found)" : "";
  return (
    <Note tone="amber">
      This paper form isn&apos;t faithful: its font ({fontName}) can&apos;t print{" "}
      {replaced === 1 ? "1 character" : `${String(replaced)} characters`}, which show as “?”:{" "}
      {listed}
      {more}. Write them in by hand before it is signed, or send a donor link instead.
    </Note>
  );
}

/** Why the paper form couldn't be downloaded, in words (S-153). */
export function paperProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return problemText(error);
  if (error.code === "not_approved") {
    return "This template is no longer approved, so its paper form can't be printed. Reload the page and choose another.";
  }
  if (error.status === 404) {
    return "This template or accession isn't here any more. Reload the page and try again.";
  }
  if (error.status === 403 && error.code !== "csrf_failed" && error.code !== "cross_origin") {
    return "You no longer have donor access, so the paper form can't be downloaded. Ask your administrator.";
  }
  return `The paper form couldn't be downloaded. ${problemText(error)}`;
}

/** Hands a file to the browser to save. */
function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}

/** The file name the paper form is saved as (the server cleans its own the same way). */
export function paperFileName(accessionNumber: string): string {
  const part = accessionNumber
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9.-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 60);
  return part === "" ? "deed-of-gift.pdf" : `deed-of-gift-${part}.pdf`;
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
  const [downloading, setDownloading] = useState(false);
  const [paperRefused, setPaperRefused] = useState<string>();

  const chosenTemplate = approved.some((t) => t.id === templateId)
    ? templateId
    : (approved[0]?.id ?? "");
  const chosenSite = sites.some((s) => s.siteId === siteId) ? siteId : (sites[0]?.siteId ?? "");
  // Whether the paper form prints every letter (S-123): asked before the download.
  const check = useQuery({
    queryKey: ["deed-templates", chosenTemplate, "paper-check", a.id],
    queryFn: () => api<PaperCheck>(paperCheckUrl(chosenTemplate, a.id)),
    enabled: chosenTemplate !== "",
  });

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

  async function downloadPaper() {
    if (downloading || chosenTemplate === "") return;
    setDownloading(true);
    setPaperRefused(undefined);
    try {
      const blob = await apiFile(paperFormUrl(chosenTemplate, a.id), { type: "application/pdf" });
      saveFile(blob, paperFileName(a.number.value));
    } catch (error) {
      setPaperRefused(paperProblem(error));
    } finally {
      setDownloading(false);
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
                  setPaperRefused(undefined);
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
          {check.data === undefined ? null : <PaperWarning check={check.data} />}
          {check.isError ? (
            <Note tone="blue">
              Oculus couldn&apos;t check whether this paper form prints every letter. Look over the
              downloaded form before it is signed.
            </Note>
          ) : null}
          <div className={styles.actions}>
            <Button
              variant="secondary"
              isDisabled={downloading}
              onPress={() => {
                void downloadPaper();
              }}
            >
              Download the paper form (PDF)
            </Button>
            <span role="status" className={styles.help}>
              {downloading ? "Preparing the paper form…" : ""}
            </span>
          </div>
          {paperRefused === undefined ? null : (
            <Note tone="amber" alert>
              {paperRefused}
            </Note>
          )}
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
  const helpId = useId();
  const errorId = useId();
  const a = props.view.accession;
  // Said after a save, outside the panel that a save can take away (with the focused button).
  const [done, setDone] = useState<string>();
  const doneRef = useRef<HTMLParagraphElement>(null);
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
    setDone(undefined);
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
      setDone(
        status === "signed"
          ? `Marked as signed${signedOn === "" ? "" : ` on ${signedOn}`}.`
          : "Marked as sent.",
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

  // The button pressed may be gone after the save: focus goes to what was said.
  useEffect(() => {
    if (done !== undefined) doneRef.current?.focus();
  }, [done]);

  const today = localToday();
  const badDay = signedOn !== "" && (!/^\d{4}-\d{2}-\d{2}$/.test(signedOn) || signedOn > today);
  return (
    <>
      <p ref={doneRef} tabIndex={-1} role="status" className={styles.help}>
        {done ?? ""}
      </p>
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
                aria-describedby={badDay ? `${errorId} ${helpId}` : helpId}
                onChange={(event) => {
                  setSignedOn(event.target.value);
                }}
              />
            </label>
            <span className={styles.help} id={helpId}>
              The day the donor signed. Leave it empty if you don&apos;t know.
            </span>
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
          {badDay ? (
            <div id={errorId}>
              <Note tone="amber" alert>
                The signing day can&apos;t be after today.
              </Note>
            </div>
          ) : null}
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
