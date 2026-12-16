/**
 * Import an EAC-CPF file as a draft person, family or organization (T-136b,
 * D-302): choose the file and the template, see what it will become (its
 * name, what isn't imported, relationships to link by hand, and authorities
 * here with the same name), then import it as a new draft and open it.
 * Nothing is written before "Import as a draft"; an existing record is never
 * changed. Everything from the file is shown as text.
 */
import { useState } from "react";
import { useNavigate } from "react-router";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { Choice } from "../records/controls";
import { recordPath } from "../records/model";
import { useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";
import { t } from "../i18n";

interface Plan {
  readonly title: string;
  readonly agentType: string;
  readonly notices: readonly { readonly code: string; readonly message: string }[];
  readonly duplicates: readonly { readonly recordId: string; readonly title: string }[];
}

export function EacCpfImport(props: { readonly siteId: string }) {
  const templates = useTemplates(props.siteId);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File>();
  const [templateKey, setTemplateKey] = useState("");
  const [plan, setPlan] = useState<Plan>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const agentTemplates = (templates.data ?? []).filter((t) =>
    t.template.appliesTo.includes("agent"),
  );
  const chosen = templateKey !== "" ? templateKey : (agentTemplates[0]?.key ?? "");
  const query = `template=${encodeURIComponent(chosen)}`;

  async function send(path: string) {
    if (file === undefined || chosen === "" || busy) return undefined;
    setBusy(true);
    setProblem(undefined);
    try {
      return await api<Plan & { recordId?: string }>(`${path}?${query}`, {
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
          onChange={(v) => {
            setTemplateKey(v);
            setPlan(undefined);
          }}
          options={agentTemplates.map((t) => ({ id: t.key, label: t.template.label }))}
        />
      )}
      <p>
        <label>
          File{" "}
          <input
            type="file"
            accept=".xml,application/xml,text/xml"
            onChange={(event) => {
              setFile(event.currentTarget.files?.[0]);
              setPlan(undefined);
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
              if (p !== undefined) setPlan(p);
            });
          }}
        >
          {t("admin.authorities.eac_cpf_import.check_the_file")}
        </Button>{" "}
        <Button
          variant="link"
          onPress={() => {
            setOpen(false);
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
      {plan === undefined ? null : (
        <div role="status">
          <p>
            It becomes a draft {plan.agentType}: <strong>{plan.title}</strong>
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
              . Import it only if it is someone else.
            </Note>
          )}
          {plan.notices.length === 0 ? null : (
            <ul aria-label={t("admin.authorities.eac_cpf_import.what_the_import_says")}>
              {plan.notices.map((n, i) => (
                <li key={i}>{n.message}</li>
              ))}
            </ul>
          )}
          <Button
            variant="primary"
            isDisabled={busy}
            onPress={() => {
              void send("/api/eac-cpf").then(async (saved) => {
                const path =
                  saved?.recordId === undefined
                    ? undefined
                    : recordPath(props.siteId, saved.recordId);
                if (path !== undefined) await navigate(path);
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
