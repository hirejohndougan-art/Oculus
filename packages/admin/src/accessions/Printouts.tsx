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
import { CardTable } from "../components/CardTable";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOutletContext, useParams } from "react-router";
import { ApiError, problemText } from "../api";
import { BackLink, Button, Note } from "../components/ui";
import frame from "../frame/Frame.module.css";
import type { FrameContext } from "../frame/Frame";
import { useDeaccessions } from "../deaccessions/queries";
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
  rangeEnd,
  receivedBetween,
  registerCsv,
  registerFileName,
  registerOrder,
  registerRow,
  type LetterDraft,
} from "./printoutData";
import { ACCESSIONS_KEY, contactKey, listAccessions, readContact, useAccession } from "./queries";
import { t } from "../i18n";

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
      {error instanceof ApiError && error.status === 403 ? DONOR_ONLY() : problemText(error)}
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
  // What left again (S-634); people who may not read deaccessions are told so.
  const left = useDeaccessions();
  const deaccessions = left.data?.deaccessions.map((v) => v.deaccession) ?? [];
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const today = localDay();
  const rows = receivedBetween(registerOrder(whole.data?.accessions ?? []), from, to);
  // Only an end that narrows the rows is said (S-1799): "from 2026" printed over every one of them.
  const lo = rangeEnd(from);
  const hi = rangeEnd(to);
  const range =
    lo === "" && hi === ""
      ? t("admin.accessions.printouts.all_accessions")
      : t("admin.accessions.printouts.received_what_what2", {
          what: lo === "" ? "" : `${t("admin.accessions.printouts.from_from", { from: lo })} `,
          what2: hi === "" ? "" : t("admin.accessions.printouts.to_to", { to: hi }),
        }).trim();

  return (
    <>
      <BackLink href="/accessions">
        {t("common.back_to", { place: t("admin.accessions.printouts.accessions") })}
      </BackLink>
      <div className={`${styles.header} ${print.screenOnly}`}>
        <div>
          <h1 className={frame.pageTitle}>{t("admin.accessions.printouts.accession_register")}</h1>
          <p className={frame.lead}>
            {t("admin.accessions.printouts.every_accession_in_the_order")}
          </p>
        </div>
      </div>
      {whole.error !== null ? (
        refusal(whole.error)
      ) : whole.data === undefined ? (
        <p role="status">{t("admin.accessions.printouts.loading_the_whole_register")}</p>
      ) : (
        <>
          <div className={`${print.controls} ${print.screenOnly}`}>
            <TextInput
              day
              label={t("admin.accessions.printouts.received_from")}
              value={from}
              onChange={setFrom}
              help={t("admin.accessions.printouts.a_day_such_as_2026")}
            />
            <TextInput
              day
              label={t("admin.accessions.printouts.received_to")}
              value={to}
              onChange={setTo}
              help={t("admin.accessions.printouts.a_day_such_as_2026_2")}
            />
            <div className={`${styles.actions} ${print.wide}`}>
              <Button
                variant="primary"
                onPress={() => {
                  window.print();
                }}
              >
                {t("admin.accessions.printouts.print_the_register")}
              </Button>
              <Button
                variant="secondary"
                isDisabled={rows.length === 0 || left.isPending}
                onPress={() => {
                  download(
                    registerCsv(rows, deaccessions),
                    registerFileName(me.organizationName, today),
                  );
                }}
              >
                {t("admin.accessions.printouts.download_as_csv")}
              </Button>
            </div>
          </div>
          {whole.data.complete ? null : (
            <div className={print.screenOnly}>
              <Note tone="amber">
                {t("admin.accessions.printouts.this_register_stops_at_the_first", {
                  accessions: whole.data.accessions.length,
                })}
              </Note>
            </div>
          )}
          {left.error === null ? null : (
            <Note tone="amber">{t("admin.accessions.printouts.no_deaccessions")}</Note>
          )}
          <section className={print.sheet} aria-labelledby="register-title">
            <h2 id="register-title" className={print.sheetTitle}>
              {t("admin.accessions.printouts.organization_name_accession_register", {
                organizationName: me.organizationName,
              })}
            </h2>
            <p className={print.sheetMeta}>
              {t("admin.accessions.printouts.range_n_accessions_printed_today_by", {
                range,
                count: rows.length,
                today: dayText(today),
                displayName: me.displayName,
              })}
            </p>
            {rows.length === 0 ? (
              <p>{t("admin.accessions.printouts.no_accessions_received_in_these")}</p>
            ) : (
              <CardTable className={print.register}>
                <caption className="visually-hidden">
                  {t("admin.accessions.printouts.accessions_in_the_order_received")}
                </caption>
                <thead>
                  <tr>
                    {REGISTER_COLUMNS().map((c) => (
                      <th key={c} scope="col">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((accession) => {
                    const cells = registerRow(accession, deaccessions);
                    return (
                      <tr key={accession.id}>
                        {cells.map((text, i) =>
                          i === 0 ? (
                            <th key={REGISTER_COLUMNS()[i]} scope="row">
                              {text}
                            </th>
                          ) : (
                            <td key={REGISTER_COLUMNS()[i]}>{i === 1 ? dayText(text) : text}</td>
                          ),
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </CardTable>
            )}
            <p className={print.staffOnly}>
              {t("admin.accessions.printouts.staff_only_this_register_names")}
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

  const back = (
    <BackLink href={`/accessions/${accessionId}`}>
      {t("common.back_to", { place: t("admin.accessions.printouts.accession") })}
    </BackLink>
  );
  if (reply.error !== null) {
    const missing = reply.error instanceof ApiError && reply.error.status === 404;
    return (
      <>
        {back}
        <h1 className={frame.pageTitle}>
          {missing
            ? t("admin.accessions.printouts.no_such_accession")
            : t("admin.accessions.printouts.thank_you_letter")}
        </h1>
        {missing ? (
          <p>{t("admin.accessions.printouts.this_accession_doesn_t_exist")}</p>
        ) : (
          refusal(reply.error)
        )}
      </>
    );
  }
  if (reply.data === undefined || (contact.data === undefined && contact.error === null)) {
    return <p role="status">{t("admin.accessions.printouts.loading")}</p>;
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
      {back}
      <div className={`${styles.header} ${print.screenOnly}`}>
        <div>
          <h1 className={frame.pageTitle}>{t("admin.accessions.printouts.thank_you_letter")}</h1>
          <p className={frame.lead}>
            {t("admin.accessions.printouts.a_letter_thanking_source_agent_for", {
              sourceAgent: accession.sourceAgent.label,
              number: accession.number.value,
            })}
          </p>
        </div>
      </div>
      {contact.error === null ? null : (
        <div className={print.screenOnly}>
          <Note tone="amber">
            {contact.error instanceof ApiError && contact.error.status === 403
              ? t("admin.accessions.printouts.the_donor_s_saved_address")
              : t("admin.accessions.printouts.the_donor_s_saved_address_couldn", {
                  problem: problemText(contact.error),
                })}
          </Note>
        </div>
      )}
      <div className={`${print.controls} ${print.screenOnly}`}>
        <TextInput
          label={t("admin.accessions.printouts.date")}
          value={letter.date}
          onChange={(v) => {
            set({ date: v });
          }}
        />
        <TextInput
          label={t("admin.accessions.printouts.name_and_address")}
          multiline
          value={letter.address}
          onChange={(v) => {
            set({ address: v });
          }}
          help={t("admin.accessions.printouts.one_line_each_as_it")}
        />
        <TextInput
          className={print.wide}
          label={t("admin.accessions.printouts.greeting")}
          value={letter.salutation}
          onChange={(v) => {
            set({ salutation: v });
          }}
        />
        <TextInput
          className={print.wide}
          label={t("admin.accessions.printouts.letter")}
          multiline
          value={letter.body}
          onChange={(v) => {
            set({ body: v });
          }}
          help={t("admin.accessions.printouts.leave_an_empty_line_between")}
        />
        <TextInput
          label={t("admin.accessions.printouts.closing")}
          value={letter.closing}
          onChange={(v) => {
            set({ closing: v });
          }}
        />
        <TextInput
          label={t("admin.accessions.printouts.signed_by")}
          value={letter.signer}
          onChange={(v) => {
            set({ signer: v });
          }}
        />
        <TextInput
          label={t("admin.accessions.printouts.their_title")}
          value={letter.signerTitle}
          onChange={(v) => {
            set({ signerTitle: v });
          }}
          help={t("admin.accessions.printouts.such_as_collections_manager_optional")}
        />
        <div className={`${styles.actions} ${print.wide}`}>
          <Button
            variant="primary"
            onPress={() => {
              window.print();
            }}
          >
            {t("admin.accessions.printouts.print_the_letter")}
          </Button>
          <Button
            variant="secondary"
            isDisabled={draft === undefined}
            onPress={() => {
              setDraft(undefined);
            }}
          >
            {t("admin.accessions.printouts.start_again")}
          </Button>
        </div>
      </div>
      <section
        className={`${print.sheet} ${print.letter}`}
        aria-label={t("admin.accessions.printouts.the_letter_as_it_prints")}
      >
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
