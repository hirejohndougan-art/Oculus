/**
 * Who insures a borrowed loan and what each thing is worth (S-474), kept
 * where T-170 keeps them: a valuation on each record (D-467) and an
 * insurance policy that names the loan (D-468, D-469), not words on the
 * loan. Both take the Finances permission, so someone without it is told and
 * the loan is saved without them; the server decides either way.
 */
import { useQuery } from "@tanstack/react-query";
import { t } from "../i18n";
import { api, serverWords } from "../api";
import { Note } from "../components/ui";
import type { Policy, PolicyView } from "../conservation/Insurance";
import { Choice, TextInput } from "../records/controls";
import { DayInput } from "./AddLoan";

export interface CoverAnswers {
  /** A policy already in Oculus that will name this loan, or "" for a new one (or none). */
  readonly policyId: string;
  readonly policyLabel: string;
  readonly policyInsurer: string;
  readonly policyNumber: string;
  readonly policyBegins: string;
  readonly policyEnds: string;
}

export const EMPTY_COVER: CoverAnswers = Object.freeze({
  policyId: "",
  policyLabel: "",
  policyInsurer: "",
  policyNumber: "",
  policyBegins: "",
  policyEnds: "",
});

export const AMOUNT = /^(0|[1-9][0-9]{0,14})(\.[0-9]{1,2})?$/;

const label = (p: Policy): string =>
  t("admin.wizard.loan_cover.insurer_policy_number_to_ends_on", {
    insurer: p.insurer,
    policyNumber: p.policyNumber,
    endsOn: p.endsOn,
  });

/** "Invented Mutual, policy 77", or "" when no policy was given. */
export function policyText(a: CoverAnswers): string {
  if (a.policyId !== "") return a.policyLabel;
  return [
    a.policyInsurer.trim(),
    a.policyNumber.trim() === ""
      ? ""
      : t("admin.wizard.loan_cover.policy_policy_number", { policyNumber: a.policyNumber.trim() }),
  ]
    .filter((s) => s !== "")
    .join(", ");
}

/** The sum of amounts that are all well written, "" when one isn't or there are none. Exact: in cents. */
export function totalOf(amounts: readonly string[]): string {
  const given = amounts.map((a) => a.trim());
  if (given.length === 0 || !given.every((a) => AMOUNT.test(a))) return "";
  const cents = given.reduce((sum, a) => {
    const [whole = "0", part = ""] = a.split(".");
    return sum + BigInt(whole) * 100n + BigInt(part.padEnd(2, "0"));
  }, 0n);
  const text = `${String(cents / 100n)}.${String(cents % 100n).padStart(2, "0")}`;
  return AMOUNT.test(text) ? text : "";
}

/** The valuation of each thing given a value, as `POST /api/records/:id/valuations` takes it. */
export function loanValuations(
  items: readonly { readonly recordId: string; readonly value: string }[],
  valuer: string,
  currency: string,
  today: string,
  loanNumber: string,
): { readonly recordId: string; readonly valuation: Record<string, unknown> }[] {
  return items
    .filter((i) => AMOUNT.test(i.value.trim()))
    .map((i) => ({
      recordId: i.recordId,
      valuation: {
        valuedOn: today,
        valuer: valuer.trim().slice(0, 200) || t("admin.wizard.loan_cover.the_lender"),
        amount: i.value.trim(),
        currency: currency.trim().toUpperCase(),
        purpose: "loan",
        note: t("admin.wizard.loan_cover.value_given_for_loan_in_loan", { loanNumber }).slice(
          0,
          2000,
        ),
      },
    }));
}

/**
 * Names the saved loan on the policy chosen, or makes the policy given. What
 * went wrong in the server's words, or undefined when it is done or there is
 * nothing to do.
 */
export async function savePolicyFor(a: CoverAnswers, loanId: string): Promise<string | undefined> {
  try {
    if (a.policyId !== "") {
      const { policies } = await api<{ policies: readonly PolicyView[] }>(
        "/api/insurance-policies",
      );
      const found = policies.find((v) => v.policy.id === a.policyId);
      if (found === undefined) return t("wizard.add_borrow.policy_gone");
      const policy = Object.fromEntries(
        Object.entries(found.policy).filter(([k]) => k !== "id" && k !== "organizationId"),
      );
      await api(`/api/insurance-policies/${encodeURIComponent(a.policyId)}`, {
        method: "PUT",
        body: {
          policy: { ...policy, loanIds: [...(found.policy.loanIds ?? []), loanId] },
          expectedVersion: found.version,
        },
      });
      return undefined;
    }
    if (a.policyInsurer.trim() === "" || a.policyNumber.trim() === "") return undefined;
    await api("/api/insurance-policies", {
      method: "POST",
      body: {
        policy: {
          kind: "insurance",
          insurer: a.policyInsurer.trim(),
          policyNumber: a.policyNumber.trim(),
          beginsOn: a.policyBegins,
          endsOn: a.policyEnds,
          recordIds: [],
          loanIds: [loanId],
        },
      },
    });
    return undefined;
  } catch (error) {
    return serverWords(error);
  }
}

/** The policy a loan we insure goes on: one Oculus has, or a new one. */
export function PolicyFields<A extends CoverAnswers>(props: {
  readonly answers: A;
  readonly set: (a: A) => void;
}) {
  const { answers: a, set } = props;
  const read = useQuery({
    queryKey: ["insurance-policies", "for-loan"],
    queryFn: () => api<{ policies: readonly PolicyView[] }>("/api/insurance-policies"),
    retry: false,
  });
  if (read.isPending) return <p role="status">{t("common.loading")}</p>;
  if (read.data === undefined) {
    return <Note tone="blue">{t("wizard.add_borrow.policy_no_rights")}</Note>;
  }
  const policies = read.data.policies.map((v) => v.policy);
  return (
    <>
      {policies.length === 0 ? null : (
        <Choice
          label={t("wizard.add_borrow.policy")}
          value={a.policyId}
          options={[
            { id: "", label: t("admin.wizard.loan_cover.a_policy_not_in_oculus_yet") },
            ...policies.map((p) => ({ id: p.id, label: label(p) })),
          ]}
          onChange={(policyId) => {
            const p = policies.find((x) => x.id === policyId);
            set({ ...a, policyId, policyLabel: p === undefined ? "" : label(p) });
          }}
        />
      )}
      {a.policyId !== "" ? null : (
        <>
          <TextInput
            label={t("wizard.add_borrow.policy_insurer")}
            value={a.policyInsurer}
            maxLength={200}
            onChange={(policyInsurer) => {
              set({ ...a, policyInsurer });
            }}
          />
          <TextInput
            label={t("wizard.add_borrow.policy_number")}
            help={t("wizard.add_borrow.policy_help")}
            value={a.policyNumber}
            maxLength={200}
            onChange={(policyNumber) => {
              set({ ...a, policyNumber });
            }}
          />
          <DayInput
            label={t("wizard.add_borrow.policy_begins")}
            value={a.policyBegins}
            onChange={(policyBegins) => {
              set({ ...a, policyBegins });
            }}
          />
          <DayInput
            label={t("wizard.add_borrow.policy_ends")}
            value={a.policyEnds}
            onChange={(policyEnds) => {
              set({ ...a, policyEnds });
            }}
          />
        </>
      )}
    </>
  );
}
