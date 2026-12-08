/**
 * A thank-you and receipt letter for one gift (T-142g1, D-338):
 * `/donors/:agentId/gifts/:giftId/letter`, started from the gift (as the
 * server gives it: its amount only to people with Finances) and the donor's
 * saved address, changed freely, then printed or saved as a PDF from the
 * print window, as the accession thank-you letter is (D-165). Oculus doesn't
 * keep the letter, and nothing is sent anywhere.
 *
 * The receipt's wording is a starting point for staff to check against
 * their own tax rules; Oculus gives no tax advice.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOutletContext, useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import type { FrameContext } from "../frame/Frame";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { moneyText } from "./Giving";
import { dayText } from "./model";
import print from "./Printouts.module.css";
import { paragraphs, type LetterDraft } from "./printoutData";
import { readContact, useDonors } from "./queries";

interface GiftRow {
  readonly gift: {
    readonly id: string;
    readonly receivedOn: string;
    readonly amount?: { readonly amount: string; readonly currency: string };
    readonly method: string;
    readonly chequeNumber?: string;
  };
}

const METHOD_WORDS: Readonly<Record<string, string>> = {
  cash: "in cash",
  cheque: "by cheque",
  card: "by card",
  bank_transfer: "by bank transfer",
  online: "online",
  in_kind: "in kind",
  other: "",
};

/** The letter a gift starts with. */
export function giftLetter(input: {
  readonly gift: GiftRow["gift"];
  readonly donor: string;
  readonly organizationName: string;
  readonly signer: string;
  readonly address: string | undefined;
  readonly dateText: string;
}): LetterDraft {
  const { gift } = input;
  const how = METHOD_WORDS[gift.method] ?? "";
  const amount = gift.amount === undefined ? "" : ` of ${moneyText(gift.amount)}`;
  const cheque = gift.chequeNumber === undefined ? "" : ` (cheque ${gift.chequeNumber})`;
  return {
    date: input.dateText,
    address: [input.donor, input.address?.trim() ?? ""].filter((l) => l !== "").join("\n"),
    salutation: `Dear ${input.donor},`,
    body:
      `On behalf of ${input.organizationName}, thank you for your generous gift${amount}, ` +
      `received on ${dayText(gift.receivedOn)}${how === "" ? "" : ` ${how}`}${cheque}.\n\n` +
      "Your support keeps our community's history safe for the people who come after us.\n\n" +
      "Please keep this letter as your receipt. No goods or services were provided in exchange for this gift.",
    closing: "With thanks,",
    signer: input.signer,
    signerTitle: "",
  };
}

export function GiftLetter() {
  const { agentId = "", giftId = "" } = useParams();
  const { me } = useOutletContext<FrameContext>();
  const gifts = useQuery({
    queryKey: ["giving", agentId, "gifts"],
    queryFn: () => api<{ gifts: GiftRow[] }>(`/api/records/${encodeURIComponent(agentId)}/gifts`),
    retry: false,
  });
  const contact = useQuery({
    queryKey: ["gift-letter-address", agentId],
    queryFn: async () => {
      try {
        return (await readContact(agentId)).contact.address ?? null;
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.status === 403))
          return null;
        throw error;
      }
    },
    retry: false,
  });
  const donor = useDonors().data?.donors.find((d) => d.agentId === agentId)?.label ?? "Friend";
  const [draft, setDraft] = useState<LetterDraft>();
  const back = <TextLink href={`/donors/${agentId}`}>← Donor</TextLink>;
  if (gifts.error !== null) {
    return (
      <>
        {back}
        <h1 className={frame.pageTitle}>Gift letter</h1>
        <Note tone="amber">
          {gifts.error instanceof ApiError && gifts.error.status === 404
            ? "This donor doesn't exist, or you can't see them."
            : problemText(gifts.error)}
        </Note>
      </>
    );
  }
  if (gifts.data === undefined || contact.data === undefined) return <p role="status">Loading…</p>;
  const gift = gifts.data.gifts.find((g) => g.gift.id === giftId)?.gift;
  if (gift === undefined) {
    return (
      <>
        {back}
        <h1 className={frame.pageTitle}>No such gift</h1>
        <p>This gift doesn&apos;t exist, or you can&apos;t see it.</p>
      </>
    );
  }
  const start = giftLetter({
    gift,
    donor,
    organizationName: me.organizationName,
    signer: me.displayName,
    address: contact.data ?? undefined,
    dateText: new Date().toLocaleDateString(undefined, { dateStyle: "long" }),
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
          <h1 className={frame.pageTitle}>Gift letter</h1>
          <p className={frame.lead}>
            A thank-you letter and receipt for this gift. Check the receipt&apos;s wording against
            your own tax rules, change any of it, then print it or save it as a PDF from the print
            window. Oculus doesn&apos;t keep the letter.
          </p>
        </div>
      </div>
      {gift.amount === undefined ? (
        <div className={print.screenOnly}>
          <Note tone="amber">
            The amount isn&apos;t shown to you (it needs the Finances permission), so the letter
            leaves it out. Type it in below if it belongs there.
          </Note>
        </div>
      ) : null}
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
