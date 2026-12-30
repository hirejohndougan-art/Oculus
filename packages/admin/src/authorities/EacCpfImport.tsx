/**
 * Import an EAC-CPF file as a draft person, family or organization (T-136b,
 * D-302): choose the file and the template, see what it will become (its
 * name, what isn't imported, relationships to link by hand, and authorities
 * here with the same name), then import it as a new draft and open it.
 * Nothing is written before "Import as a draft"; an existing record is never
 * changed. Everything from the file is shown as text.
 *
 * Functions the file tells with dates or a description (S-635) can become
 * drafts of their own, carried out by the new record: a box, ticked by the
 * person, when a template for them is here.
 */
import { useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { useNavigate } from "react-router";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { Choice } from "../records/controls";
import { recordPath } from "../records/model";
import { useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";
import { t } from "../i18n";
import { tx } from "../tx";

interface Plan {
  readonly title: string;
  readonly agentType: string;
  readonly notices: readonly { readonly code: string; readonly message: string }[];
  readonly duplicates: readonly { readonly recordId: string; readonly title: string }[];
  /** Functions told with dates or a description, and the record here with the same name (S-635). */
  readonly functions?: readonly { readonly title: string; readonly recordId: string | null }[];
  readonly functionTemplate?: { readonly key: string; readonly label: string } | null;
}
interface Imported {
  readonly recordId?: string;
  readonly functionProblems?: readonly string[];
}

export function EacCpfImport(props: { readonly siteId: string }) {
  const templates = useTemplates(props.siteId);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File>();
  const [templateKey, setTemplateKey] = useState("");
  const [plan, setPlan] = useState<Plan>();
  const [functionRecords, setFunctionRecords] = useState(false);
  const [done, setDone] = useState<{ path: string; problems: readonly string[] }>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const agentTemplates = (templates.data ?? []).filter((t) =>
    t.template.appliesTo.includes("agent"),
  );
  const chosen = templateKey !== "" ? templateKey : (agentTemplates[0]?.key ?? "");
  const query = `template=${encodeURIComponent(chosen)}`;

  const functions = plan?.functions ?? [];
  const functionTemplate = plan?.functionTemplate ?? undefined;
  const asRecords = functionRecords && functionTemplate !== undefined;

  async function send(path: string, more = "") {
    if (file === undefined || chosen === "" || busy) return undefined;
    setBusy(true);
    setProblem(undefined);
    try {
      return await api<Plan & Imported>(`${path}?${query}${more}`, {
        method: "POST",
        file: { content: file, name: file.name },
        site: props.siteId,
      });
    } catch (error) {
      setProblem(problemText(error));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button
        variant="link"
        onPress={() => {
          setOpen(true);
        }}
      >
        {t("admin.authorities.eac_cpf_import.import_an_eac_cpf_file")}
      </Button>
    );
  }
  return (
    <section className={styles.panel} aria-labelledby="eac-import-title">
      <h2 id="eac-import-title" className={styles.sectionTitle}>
        {t("admin.authorities.eac_cpf_import.import_an_eac_cpf_file")}
      </h2>
      <p className={styles.meta}>
        {t("admin.authorities.eac_cpf_import.an_authority_record_from_another")}
      </p>
      {agentTemplates.length === 0 ? (
        <Note tone="amber">{t("admin.authorities.eac_cpf_import.there_is_no_template_for")}</Note>
      ) : (
        <Choice
          label={t("admin.authorities.eac_cpf_import.template")}
          value={chosen}
          // What is shown must be of this file and template, so neither changes meanwhile.
          isDisabled={busy}
          onChange={(v) => {
            setTemplateKey(v);
            setPlan(undefined);
          }}
          options={agentTemplates.map((t) => ({ id: t.key, label: t.template.label }))}
        />
      )}
      <p>
        <label>
          {t("admin.authorities.eac_cpf_import.file")}{" "}
          <input
            type="file"
            disabled={busy}
            accept=".xml,application/xml,text/xml"
            onChange={(event) => {
              setFile(event.currentTarget.files?.[0]);
              setPlan(undefined);
              setDone(undefined);
            }}
          />
        </label>
      </p>
      <div>
        <Button
          variant="secondary"
          isDisabled={busy || file === undefined || chosen === ""}
          onPress={() => {
            void send("/api/eac-cpf/plan").then((p) => {
              if (p === undefined) return;
              setPlan(p);
              setDone(undefined);
            });
          }}
        >
          {t("admin.authorities.eac_cpf_import.check_the_file")}
        </Button>{" "}
        <Button
          variant="link"
          onPress={() => {
            // The file box is empty when opened again: so is what it held.
            setOpen(false);
            setFile(undefined);
            setPlan(undefined);
            setDone(undefined);
            setProblem(undefined);
          }}
        >
          {t("admin.authorities.eac_cpf_import.close")}
        </Button>
      </div>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {done === undefined ? null : (
        <div role="status">
          <Note tone="amber">{t("admin.authorities.eac_cpf_import.functions_left")}</Note>
          <ul aria-label={t("admin.authorities.eac_cpf_import.functions_left")}>
            {done.problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
          <TextLink href={done.path}>
            {t("admin.authorities.eac_cpf_import.open_the_draft")}
          </TextLink>
        </div>
      )}
      {plan === undefined || done !== undefined ? null : (
        <div role="status">
          <p>
            {tx("admin.authorities.eac_cpf_import.it_becomes_a_draft_agent_type", {
              agentType: plan.agentType,
              name: <strong>{plan.title}</strong>,
            })}
          </p>
          {plan.duplicates.length === 0 ? null : (
            <Note tone="amber">
              {t("admin.authorities.eac_cpf_import.likely_the_same_as")}{" "}
              {plan.duplicates.map((d, i) => (
                <span key={d.recordId}>
                  {i > 0 ? ", " : null}
                  {recordPath(props.siteId, d.recordId) === undefined ? (
                    d.title
                  ) : (
                    <TextLink href={recordPath(props.siteId, d.recordId) ?? ""}>{d.title}</TextLink>
                  )}
                </span>
              ))}
              {". "}
              {t("admin.authorities.eac_cpf_import.import_it_only_if_it_is")}
            </Note>
          )}
          {plan.notices.length === 0 ? null : (
            <ul aria-label={t("admin.authorities.eac_cpf_import.what_the_import_says")}>
              {plan.notices
                .filter((n) => !asRecords || n.code !== "function_details")
                .map((n, i) => (
                  <li key={i}>{n.message}</li>
                ))}
            </ul>
          )}
          {functions.length === 0 ? null : (
            <>
              <h3>{t("admin.authorities.eac_cpf_import.functions")}</h3>
              <ul aria-label={t("admin.authorities.eac_cpf_import.functions")}>
                {functions.map((f, i) => (
                  <li key={i}>
                    {f.title}
                    {f.recordId === null
                      ? null
                      : ` (${t("admin.authorities.eac_cpf_import.function_here")})`}
                  </li>
                ))}
              </ul>
              {functionTemplate === undefined ? (
                <p>{t("admin.authorities.eac_cpf_import.no_function_template")}</p>
              ) : (
                <CheckboxField isSelected={functionRecords} onChange={setFunctionRecords}>
                  <CheckboxButton>
                    <span aria-hidden="true">{functionRecords ? "☑ " : "☐ "}</span>
                    {t("admin.authorities.eac_cpf_import.make_functions", {
                      template: functionTemplate.label,
                    })}
                  </CheckboxButton>
                </CheckboxField>
              )}
            </>
          )}
          <Button
            variant="primary"
            isDisabled={busy}
            onPress={() => {
              void send(
                "/api/eac-cpf",
                asRecords ? `&functions=${encodeURIComponent(functionTemplate.key)}` : "",
              ).then(async (saved) => {
                const path =
                  saved?.recordId === undefined
                    ? undefined
                    : recordPath(props.siteId, saved.recordId);
                if (path === undefined) return;
                const problems = saved?.functionProblems ?? [];
                if (problems.length > 0) setDone({ path, problems });
                else await navigate(path);
              });
            }}
          >
            {t("admin.authorities.eac_cpf_import.import_as_a_draft")}
          </Button>
        </div>
      )}
    </section>
  );
}
