/**
 * Site settings › Partner collections (T-216, D-1470): other organizations
 * whose records the site shows, apart from its own, with their written
 * permission. A partner is added off. Turning it on needs its permission on
 * file: who gave it, when, and which document. Its records are then collected
 * a few at a time in the background. Turning it off hides them at once;
 * removing it deletes them. The server decides who may do any of it (the
 * site's managers); names and addresses are shown as text.
 */
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { BackLink, Button, Field, Note } from "../components/ui";
import { t } from "../i18n";
import { ConfirmPanel, TextInput } from "../records/controls";
import { whenText } from "../records/model";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import { AskBeforeLeaving } from "../sitedesign/AskBeforeLeaving";
import { reasonsAt } from "../sitedesign/links";
import styles from "../sitedesign/SiteDesign.module.css";

interface Permission {
  readonly by: string;
  readonly on: string;
  readonly document: string;
  readonly recordId?: string;
}
interface Partner {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly homeUrl: string;
  readonly baseUrl: string;
  readonly set?: string;
  readonly about?: string;
  readonly credit: string;
  readonly permission?: Permission;
  readonly enabled: boolean;
  readonly records: number;
  readonly collecting: boolean;
  readonly collectedAt: string | null;
  readonly nextAt: string | null;
  readonly problem: string | null;
}
interface Partners {
  readonly partners: readonly Partner[];
  readonly history: readonly {
    readonly kind: string;
    readonly name: string;
    readonly by: string;
    readonly at: string;
  }[];
}

interface Draft {
  readonly name: string;
  readonly homeUrl: string;
  readonly baseUrl: string;
  readonly set: string;
  readonly about: string;
  readonly credit: string;
  readonly by: string;
  readonly on: string;
  readonly document: string;
  readonly record: string;
}

const draftOf = (partner?: Partner): Draft => ({
  name: partner?.name ?? "",
  homeUrl: partner?.homeUrl ?? "",
  baseUrl: partner?.baseUrl ?? "",
  set: partner?.set ?? "",
  about: partner?.about ?? "",
  credit: partner?.credit ?? "",
  by: partner?.permission?.by ?? "",
  on: partner?.permission?.on ?? "",
  document: partner?.permission?.document ?? "",
  record: partner?.permission?.recordId ?? "",
});

/** A record's ID, from its address or the ID itself. */
const recordIdIn = (text: string): string =>
  /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec(text)?.[0].toLowerCase() ?? text.trim();

/** What is sent: the permission only when something of it is filled in. */
function bodyOf(draft: Draft) {
  const { by, on, document, record, ...partner } = draft;
  const said = [by, on, document, record].some((x) => x.trim() !== "");
  return {
    ...partner,
    ...(said ? { permission: { by, on, document, recordId: recordIdIn(record) } } : {}),
  };
}

/** Where a partner stands, in a line. */
function stateOf(partner: Partner): string {
  if (!partner.enabled) {
    return t(partner.permission === undefined ? "partners.off_no_permission" : "partners.off");
  }
  const records = t("partners.records", { count: partner.records });
  if (partner.problem !== null) return `${records} ${t(`partners.problem.${partner.problem}`)}`;
  if (partner.collecting) return `${records} ${t("partners.collecting")}`;
  if (partner.collectedAt === null) return t("partners.waiting");
  return `${records} ${t("partners.collected", { when: whenText(partner.collectedAt) })}`;
}

export function PartnerCollections() {
  const { siteId = "" } = useParams();
  const queries = useQueryClient();
  const path = `/api/sites/${encodeURIComponent(siteId)}/partners`;
  const key = ["site", siteId, "partners"];
  const found = useQuery({
    queryKey: key,
    queryFn: () => api<Partners>(path),
    // Collecting goes on by itself: look again while it does.
    refetchInterval: (query) =>
      query.state.data?.partners.some((p) => p.enabled && p.collectedAt === null) === true
        ? 30_000
        : false,
  });
  /** The partner being changed, or a new one. */
  const [open, setOpen] = useState<{ readonly partner?: Partner }>();
  const [removing, setRemoving] = useState<Partner>();
  const [said, setSaid] = useState<string>();
  const act = useMutation({
    mutationFn: (what: {
      readonly partner: Partner;
      readonly step: "on" | "off" | "collect" | "remove";
    }) => {
      const one = `${path}/${encodeURIComponent(what.partner.id)}`;
      switch (what.step) {
        case "remove":
          return api<Partners>(one, { method: "DELETE", body: {} });
        case "collect":
          return api<Partners>(`${one}/collect`, { method: "POST", body: {} });
        default:
          return api<Partners>(`${one}/turn`, {
            method: "POST",
            body: { on: what.step === "on" },
          });
      }
    },
    onSuccess: (data, { partner, step }) => {
      queries.setQueryData(key, data);
      setRemoving(undefined);
      setSaid(t(`partners.done_${step}`, { name: partner.name }));
    },
  });
  const run = (partner: Partner, step: "on" | "off" | "collect" | "remove") => {
    setSaid(undefined);
    act.mutate({ partner, step });
  };

  const heading = (
    <div>
      <BackLink href={`/sites/${siteId}/settings`}>{t("partners.back")}</BackLink>
      <h1 className={records.pageTitle}>{t("partners.title")}</h1>
      <p className={records.lead}>{t("partners.lead")}</p>
    </div>
  );
  if (found.data === undefined) {
    return (
      <>
        {heading}
        {found.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : found.error instanceof ApiError && found.error.status === 404 ? (
          <Note tone="blue">{t("admin.sitesettings.site_settings.only_this_site_s_managers")}</Note>
        ) : (
          <Note tone="amber" alert>
            {problemText(found.error)}
          </Note>
        )}
      </>
    );
  }
  const { partners, history } = found.data;
  if (open !== undefined) {
    return (
      <>
        {heading}
        <PartnerForm
          key={open.partner?.id ?? "new"}
          path={path}
          {...(open.partner === undefined ? {} : { partner: open.partner })}
          onSaved={(data, name) => {
            queries.setQueryData(key, data);
            setOpen(undefined);
            setSaid(t("partners.saved", { name }));
          }}
          onCancel={() => {
            setOpen(undefined);
          }}
        />
      </>
    );
  }
  return (
    <>
      {heading}
      <div role="status">{said === undefined ? null : <Note tone="green">{said}</Note>}</div>
      <Problems error={act.error} />
      <section className={records.panel} aria-labelledby="partners-title">
        <h2 id="partners-title" className={records.sectionTitle}>
          {t("partners.list")}
        </h2>
        {partners.length === 0 ? (
          <p>{t("partners.none")}</p>
        ) : (
          <ul className={styles.menuList}>
            {partners.map((partner) => (
              <li key={partner.id} className={styles.pageRow}>
                <div className={styles.pageName}>
                  <strong>{partner.name}</strong>{" "}
                  <span
                    className={`${records.pill} ${partner.enabled ? records.green : records.gray}`}
                  >
                    {t(partner.enabled ? "partners.is_on" : "partners.is_off")}
                  </span>
                  <div className={`${records.meta} ${styles.pageWhere}`}>{partner.baseUrl}</div>
                  <div>{stateOf(partner)}</div>
                  {partner.permission === undefined ? null : (
                    <div className={records.meta}>
                      {t("partners.permission_line", {
                        by: partner.permission.by,
                        on: partner.permission.on,
                        document: partner.permission.document,
                      })}{" "}
                      {partner.permission.recordId === undefined ? null : (
                        <Link to={`/sites/${siteId}/records/${partner.permission.recordId}`}>
                          {t("partners.permission_open")}
                        </Link>
                      )}
                    </div>
                  )}
                </div>
                <div className={records.actions}>
                  {partner.enabled ? (
                    <>
                      <Button
                        variant="secondary"
                        isDisabled={act.isPending}
                        aria-label={t("partners.collect_named", { name: partner.name })}
                        onPress={() => {
                          run(partner, "collect");
                        }}
                      >
                        {t("partners.collect")}
                      </Button>
                      <Button
                        variant="secondary"
                        isDisabled={act.isPending}
                        aria-label={t("partners.turn_off_named", { name: partner.name })}
                        onPress={() => {
                          run(partner, "off");
                        }}
                      >
                        {t("partners.turn_off")}
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="secondary"
                      isDisabled={act.isPending || partner.permission === undefined}
                      aria-label={t("partners.turn_on_named", { name: partner.name })}
                      onPress={() => {
                        run(partner, "on");
                      }}
                    >
                      {t("partners.turn_on")}
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    aria-label={t("partners.change_named", { name: partner.name })}
                    onPress={() => {
                      setSaid(undefined);
                      setOpen({ partner });
                    }}
                  >
                    {t("partners.change")}
                  </Button>
                  <Button
                    variant="secondary"
                    aria-label={t("partners.remove_named", { name: partner.name })}
                    onPress={() => {
                      setRemoving(partner);
                    }}
                  >
                    {t("partners.remove")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <ConfirmPanel
          isOpen={removing !== undefined}
          title={t("partners.remove_title", { name: removing?.name ?? "" })}
          confirmLabel={t("partners.remove")}
          danger
          busy={act.isPending}
          onConfirm={() => {
            if (removing !== undefined) run(removing, "remove");
          }}
          onCancel={() => {
            setRemoving(undefined);
          }}
        >
          <p>{t("partners.remove_why", { count: removing?.records ?? 0 })}</p>
        </ConfirmPanel>
        {partners.some((p) => p.enabled) ? (
          <p className={records.meta}>{t("partners.where")}</p>
        ) : partners.length > 0 ? (
          <p className={records.meta}>{t("partners.where_none")}</p>
        ) : null}
        <div className={records.actions}>
          <Button
            onPress={() => {
              setSaid(undefined);
              setOpen({});
            }}
          >
            {t("partners.add")}
          </Button>
        </div>
      </section>
      {history.length === 0 ? null : (
        <section className={records.panel} aria-labelledby="partners-history">
          <h2 id="partners-history" className={records.sectionTitle}>
            {t("partners.history")}
          </h2>
          <ul>
            {history.map((event, i) => (
              <li key={i}>
                {t(`partners.event_${event.kind}`, {
                  name: event.name,
                  by: event.by,
                  when: whenText(event.at),
                })}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function PartnerForm(props: {
  readonly path: string;
  readonly partner?: Partner;
  readonly onSaved: (data: Partners, name: string) => void;
  readonly onCancel: () => void;
}) {
  const { path, partner } = props;
  const [draft, setDraft] = useState(() => draftOf(partner));
  const [first] = useState(draft);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  const save = useMutation({
    mutationFn: () =>
      partner === undefined
        ? api<Partners>(path, { method: "POST", body: { partner: bodyOf(draft) } })
        : api<Partners>(`${path}/${encodeURIComponent(partner.id)}`, {
            method: "PUT",
            body: { partner: bodyOf(draft), expectedVersion: partner.version },
          }),
    onSuccess: (data) => {
      props.onSaved(data, draft.name.trim());
    },
  });
  const field = (name: keyof Draft, at: readonly string[] = [name]) => {
    const [error] = reasonsAt(save.error, ["partner", ...at]).concat(reasonsAt(save.error, at));
    return {
      name,
      value: draft[name],
      onChange: (value: string) => {
        setDraft((now) => ({ ...now, [name]: value }));
      },
      ...(error === undefined ? {} : { error }),
    };
  };
  const moving =
    partner !== undefined &&
    partner.enabled &&
    (draft.baseUrl.trim() !== partner.baseUrl || draft.set.trim() !== (partner.set ?? ""));
  const about = field("about");
  return (
    <form
      className={records.panel}
      aria-labelledby="partner-form-title"
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <AskBeforeLeaving unsaved={JSON.stringify(draft) !== JSON.stringify(first)} />
      <h2 id="partner-form-title" ref={title} tabIndex={-1} className={records.sectionTitle}>
        {partner === undefined
          ? t("partners.add")
          : t("partners.change_title", { name: partner.name })}
      </h2>
      <Field {...field("name")} label={t("partners.name")} isRequired maxLength={200} />
      <Field
        {...field("homeUrl")}
        label={t("partners.home")}
        help={t("partners.home_help")}
        isRequired
      />
      <TextInput
        name="about"
        label={t("partners.about")}
        value={about.value}
        onChange={about.onChange}
        multiline
        maxLength={2000}
        help={t("partners.about_help")}
      />
      <Field
        {...field("credit")}
        label={t("partners.credit")}
        help={t("partners.credit_help")}
        isRequired
        maxLength={500}
      />
      <fieldset className={records.fieldset}>
        <legend className={records.legend}>{t("partners.from")}</legend>
        <Field
          {...field("baseUrl")}
          label={t("partners.base")}
          help={t("partners.base_help")}
          isRequired
        />
        <Field {...field("set")} label={t("partners.set")} help={t("partners.set_help")} />
      </fieldset>
      <fieldset className={records.fieldset}>
        <legend className={records.legend}>{t("partners.permission")}</legend>
        <p className={records.meta}>{t("partners.permission_help")}</p>
        <Field
          {...field("by", ["permission", "by"])}
          label={t("partners.permission_by")}
          maxLength={200}
        />
        <Field
          {...field("on", ["permission", "on"])}
          label={t("partners.permission_on")}
          help={t("partners.permission_on_help")}
          maxLength={10}
        />
        <Field
          {...field("document", ["permission", "document"])}
          label={t("partners.permission_document")}
          help={t("partners.permission_document_help")}
          maxLength={500}
        />
        <Field
          {...field("record", ["permission", "recordId"])}
          label={t("partners.permission_record")}
          help={t("partners.permission_record_help")}
        />
      </fieldset>
      {moving ? <Note tone="amber">{t("partners.moving")}</Note> : null}
      <Problems error={save.error} />
      <div className={records.actions}>
        <Button type="submit" isDisabled={save.isPending}>
          {t("partners.save")}
        </Button>
        <Button variant="secondary" onPress={props.onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
