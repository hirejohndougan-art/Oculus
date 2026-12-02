/**
 * The accession printouts (T-073c3a, D-165), for people with Donor
 * relations:
 *
 * - `/accessions/register`: the accession register (mockup Accessions'
 *   "Print accession register", Reports' "Accession register"): every
 *   accession in the order received, with its deed of gift, optionally
 *   between two days; printed from the browser or downloaded as CSV.
 * - `/accessions/:accessionId/thank-you`: a thank-you letter to the donor
 *   (mockup Donors' "Thank-you letters"), started from the accession and
 *   the donor's saved address, changed freely, then printed.
 *
 * Nothing is stored: both are drawn from the staff API's accession and
 * contact routes (T-073a), and the letter's changes live only in this
 * screen. The print layout drops the admin's frame and these controls.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOutletContext, useParams } from "react-router";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import type { FrameContext } from "../frame/Frame";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { DONOR_ONLY } from "./AccessionList";
import { dayText, type AccessionView } from "./model";
import print from "./Printouts.module.css";
import {
  REGISTER_COLUMNS,
  defaultLetter,
  localDay,
  paragraphs,
  receivedBetween,
  registerCsv,
  registerFileName,
  registerOrder,
  registerRow,
  type LetterDraft,
} from "./printoutData";
import { ACCESSIONS_KEY, contactKey, listAccessions, readContact, useAccession } from "./queries";

/** At most this many pages of 100 are gathered for one register. */
export const REGISTER_MAX_PAGES = 100;

export interface WholeRegister {
  readonly accessions: readonly AccessionView[];
  /** False when the register stopped at REGISTER_MAX_PAGES. */
  readonly complete: boolean;
}

/** Every accession the person may see, page after page. */
export async function readWholeRegister(): Promise<WholeRegister> {
  const out: AccessionView[] = [];
  const seen = new Set<string>();
  let before: string | null = null;
  for (let page = 0; page < REGISTER_MAX_PAGES; page++) {
    const reply = await listAccessions(before);
    out.push(...reply.accessions);
    if (reply.next === null) return { accessions: out, complete: true };
    // A cursor seen before would loop for ever: stop and say it's partial.
    if (seen.has(reply.next)) break;
    seen.add(reply.next);
    before = reply.next;
  }
  return { accessions: out, complete: false };
}

function refusal(error: unknown) {
  return (
    <Note tone="amber" alert>
      {error instanceof ApiError && error.status === 403 ? DONOR_ONLY : problemText(error)}
    </Note>
  );
}

/** Hands the text to the browser as a file to save. */
function download(text: string, name: string) {
  // The byte order mark lets spreadsheet programs read the file as UTF-8.
  const blob = new Blob(["\uFEFF", text], { type: "text/csv;charset=utf-8" });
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

/** `/accessions/register`. */
export function AccessionRegister() {
  const { me } = useOutletContext<FrameContext>();
  const whole = useQuery({
    queryKey: [...ACCESSIONS_KEY, "register"],
    queryFn: readWholeRegister,
  });
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const today = localDay();
  const rows = receivedBetween(registerOrder(whole.data?.accessions ?? []), from, to);
  const range =
    from.trim() === "" && to.trim() === ""
      ? "All accessions"
      : `Received ${from.trim() === "" ? "" : `from ${from.trim()} `}${
          to.trim() === "" ? "" : `to ${to.trim()}`
        }`.trim();

  return (
    <>
      <div className={`${styles.header} ${print.screenOnly}`}>
        <div>
          <TextLink href="/accessions">← Accessions</TextLink>
          <h1 className={frame.pageTitle}>Accession register</h1>
          <p className={frame.lead}>
            Every accession in the order it arrived, with its deed of gift: the record of what came
            in, from whom and when. Print it for the files or download it as a spreadsheet.
          </p>
        </div>
      </div>
      {whole.error !== null ? (
        refusal(whole.error)
      ) : whole.data === undefined ? (
        <p role="status">Loading the whole register…</p>
      ) : (
        <>
          <div className={`${print.controls} ${print.screenOnly}`}>
            <TextInput
              label="Received from"
              value={from}
              onChange={setFrom}
              help="A day such as 2026-01-31. Leave empty to start at the first accession."
            />
            <TextInput
              label="Received to"
              value={to}
              onChange={setTo}
              help="A day such as 2026-12-31. Leave empty to go to the latest."
            />
            <div className={`${styles.actions} ${print.wide}`}>
              <Button
                variant="primary"
                onPress={() => {
                  window.print();
                }}
              >
                Print the register
              </Button>
              <Button
                variant="secondary"
                isDisabled={rows.length === 0}
                onPress={() => {
                  download(registerCsv(rows), registerFileName(me.organizationName, today));
                }}
              >
                Download as CSV
              </Button>
            </div>
          </div>
          {whole.data.complete ? null : (
            <div className={print.screenOnly}>
              <Note tone="amber">
                {`This register stops at the first ${String(whole.data.accessions.length)} accessions Oculus could gather at once; the oldest may be missing.`}
              </Note>
            </div>
          )}
          <section className={print.sheet} aria-labelledby="register-title">
            <h2 id="register-title" className={print.sheetTitle}>
              {me.organizationName}: accession register
            </h2>
            <p className={print.sheetMeta}>
              {range} · {rows.length === 1 ? "1 accession" : `${String(rows.length)} accessions`} ·
              Printed {dayText(today)} by {me.displayName}
            </p>
            {rows.length === 0 ? (
              <p>No accessions received in these days.</p>
            ) : (
              <table className={print.register}>
                <caption className="visually-hidden">Accessions in the order received</caption>
                <thead>
                  <tr>
                    {REGISTER_COLUMNS.map((c) => (
                      <th key={c} scope="col">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((accession) => {
                    const cells = registerRow(accession);
                    return (
                      <tr key={accession.id}>
                        {cells.map((text, i) =>
                          i === 0 ? (
                            <th key={REGISTER_COLUMNS[i]} scope="row">
                              {text}
                            </th>
                          ) : (
                            <td key={REGISTER_COLUMNS[i]}>{i === 1 ? dayText(text) : text}</td>
                          ),
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            <p className={print.staffOnly}>
              Staff only: this register names donors. Keep printed copies with the accession files.
            </p>
          </section>
        </>
      )}
    </>
  );
}

/** The donor's saved address: null when none is saved (404). */
async function readAddress(agentId: string) {
  try {
    return await readContact(agentId);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** `/accessions/:accessionId/thank-you`. */
export function ThankYouLetter() {
  const { accessionId = "" } = useParams();
  const { me } = useOutletContext<FrameContext>();
  const reply = useAccession(accessionId);
  const agentId = reply.data?.accession.sourceAgent.recordId;
  // The same query (and answer) as the donor's page: null when none saved.
  const contact = useQuery({
    queryKey: contactKey(agentId ?? ""),
    queryFn: () => readAddress(agentId ?? ""),
    enabled: agentId !== undefined,
    retry: false,
  });
  const [draft, setDraft] = useState<LetterDraft>();

  const back = <TextLink href={`/accessions/${accessionId}`}>← Accession</TextLink>;
  if (reply.error !== null) {
    const missing = reply.error instanceof ApiError && reply.error.status === 404;
    return (
      <>
        {back}
        <h1 className={frame.pageTitle}>{missing ? "No such accession" : "Thank-you letter"}</h1>
        {missing ? <p>This accession doesn't exist, or you can't see it.</p> : refusal(reply.error)}
      </>
    );
  }
  if (reply.data === undefined || (contact.data === undefined && contact.error === null)) {
    return <p role="status">Loading…</p>;
  }
  const accession = reply.data.accession;
  const start = defaultLetter({
    accession,
    organizationName: me.organizationName,
    signer: me.displayName,
    address: contact.data?.contact.address,
    dateText: new Date().toLocaleDateString(undefined, { dateStyle: "long" }),
    receivedText: dayText(accession.receivedOn),
  });
  const letter = draft ?? start;
  const set = (change: Partial<LetterDraft>) => {
    setDraft({ ...letter, ...change });
  };

  return (
    <>
      <div className={`${styles.header} ${print.screenOnly}`}>
        <div>
          {back}
          <h1 className={frame.pageTitle}>Thank-you letter</h1>
          <p className={frame.lead}>
            A letter thanking {accession.sourceAgent.label} for accession {accession.number.value}.
            Change any of it, then print it on your letterhead or save it as a PDF from the print
            window. Oculus doesn't keep the letter.
          </p>
        </div>
      </div>
      {contact.error === null ? null : (
        <div className={print.screenOnly}>
          <Note tone="amber">
            {contact.error instanceof ApiError && contact.error.status === 403
              ? "The donor's saved address isn't shown to you, so the letter starts without it. Type it in below."
              : `The donor's saved address couldn't be read, so the letter starts without it. ${problemText(contact.error)}`}
          </Note>
        </div>
      )}
      <div className={`${print.controls} ${print.screenOnly}`}>
        <TextInput
          label="Date"
          value={letter.date}
          onChange={(v) => {
            set({ date: v });
          }}
        />
        <TextInput
          label="Name and address"
          multiline
          value={letter.address}
          onChange={(v) => {
            set({ address: v });
          }}
          help="One line each, as it goes on the envelope."
        />
        <TextInput
          className={print.wide}
          label="Greeting"
          value={letter.salutation}
          onChange={(v) => {
            set({ salutation: v });
          }}
        />
        <TextInput
          className={print.wide}
          label="Letter"
          multiline
          value={letter.body}
          onChange={(v) => {
            set({ body: v });
          }}
          help="Leave an empty line between paragraphs."
        />
        <TextInput
          label="Closing"
          value={letter.closing}
          onChange={(v) => {
            set({ closing: v });
          }}
        />
        <TextInput
          label="Signed by"
          value={letter.signer}
          onChange={(v) => {
            set({ signer: v });
          }}
        />
        <TextInput
          label="Their title"
          value={letter.signerTitle}
          onChange={(v) => {
            set({ signerTitle: v });
          }}
          help="Such as Collections manager. Optional."
        />
        <div className={`${styles.actions} ${print.wide}`}>
          <Button
            variant="primary"
            onPress={() => {
              window.print();
            }}
          >
            Print the letter
          </Button>
          <Button
            variant="secondary"
            isDisabled={draft === undefined}
            onPress={() => {
              setDraft(undefined);
            }}
          >
            Start again
          </Button>
        </div>
      </div>
      <section className={`${print.sheet} ${print.letter}`} aria-label="The letter as it prints">
        <p className={print.letterhead}>{me.organizationName}</p>
        <p>{letter.date}</p>
        <p className={print.lines}>{letter.address}</p>
        <p>{letter.salutation}</p>
        {paragraphs(letter.body).map((p, i) => (
          <p key={i} className={print.lines}>
            {p}
          </p>
        ))}
        <p className={print.signature}>{letter.closing}</p>
        <p className={print.lines}>
          {[letter.signer, letter.signerTitle].filter((l) => l.trim() !== "").join("\n")}
        </p>
      </section>
    </>
  );
}
