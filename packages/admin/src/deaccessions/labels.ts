/**
 * A deaccession's reasons, methods, states and donor notices in words
 * (T-146b), apart from queries.ts: the sidebar's link asks for the list
 * through that file, so these words came with the admin's first load
 * though only the deaccession screens show them (S-553).
 */
import { t } from "../i18n";

export const REASON_LABELS: Readonly<Record<string, string>> = {
  get outside_scope() {
    return t("admin.deaccessions.queries.outside_the_collecting_scope");
  },
  get duplicate() {
    return t("admin.deaccessions.queries.a_duplicate");
  },
  get poor_condition() {
    return t("admin.deaccessions.queries.poor_condition_beyond_repair");
  },
  get hazardous() {
    return t("admin.deaccessions.queries.hazardous");
  },
  get lacks_provenance() {
    return t("admin.deaccessions.queries.lacks_provenance");
  },
  get repatriation() {
    return t("admin.deaccessions.queries.repatriation");
  },
  get returned_to_owner() {
    return t("admin.deaccessions.queries.returned_to_its_owner");
  },
  get lost_or_stolen() {
    return t("admin.deaccessions.queries.lost_or_stolen");
  },
  get better_cared_for_elsewhere() {
    return t("admin.deaccessions.queries.better_cared_for_elsewhere");
  },
  get legal_requirement() {
    return t("admin.deaccessions.queries.a_legal_requirement");
  },
  get other() {
    return t("admin.deaccessions.queries.other");
  },
};

export const METHOD_LABELS: Readonly<Record<string, string>> = {
  get transfer() {
    return t("admin.deaccessions.queries.transfer_to_another_institution");
  },
  get return_to_donor() {
    return t("admin.deaccessions.queries.return_to_the_donor");
  },
  get return_to_owner() {
    return t("admin.deaccessions.queries.return_to_the_owner");
  },
  get repatriation() {
    return t("admin.deaccessions.queries.repatriation");
  },
  get exchange() {
    return t("admin.deaccessions.queries.exchange");
  },
  get sale() {
    return t("admin.deaccessions.queries.sale");
  },
  get destruction() {
    return t("admin.deaccessions.queries.destruction");
  },
  get recycling() {
    return t("admin.deaccessions.queries.recycling");
  },
  get lost() {
    return t("admin.deaccessions.queries.lost");
  },
  get stolen() {
    return t("admin.deaccessions.queries.stolen");
  },
};

export const STATUS_LABELS: Readonly<Record<string, string>> = {
  get proposed() {
    return t("admin.deaccessions.queries.proposed");
  },
  get approved() {
    return t("admin.deaccessions.queries.approved");
  },
  get rejected() {
    return t("admin.deaccessions.queries.rejected");
  },
  get cancelled() {
    return t("admin.deaccessions.queries.cancelled");
  },
  get completed() {
    return t("admin.deaccessions.queries.completed");
  },
};

export const NOTICE_LABELS: Readonly<Record<string, string>> = {
  get not_needed() {
    return t("admin.deaccessions.queries.the_donor_needn_t_be_told");
  },
  get to_notify() {
    return t("admin.deaccessions.queries.the_donor_is_to_be_told");
  },
  get notified() {
    return t("admin.deaccessions.queries.the_donor_was_told");
  },
};
