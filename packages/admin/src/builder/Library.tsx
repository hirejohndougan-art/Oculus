/**
 * The page builder's library (T-131l, D-511): starter sections in the
 * site's theme, the site's saved sections and pages
 * (`/api/sites/:id/builder-templates`, checked by the server like any
 * builder page), saving the chosen section or the whole page, and export
 * and import as a JSON file (read back with core's layout check; the
 * server checks the widgets' settings when the page is saved). Inserted
 * sections get new IDs and go after the chosen element's section.
 */
import "./words";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, FileTrigger, Heading, Modal, ModalOverlay } from "react-aria-components";
import type { PageLayout, SectionNode } from "@oculus/core/builder";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import styles from "./Builder.module.css";
import {
  STARTERS,
  exportText,
  insertSections,
  readExport,
  MAX_IMPORT_BYTES,
  sectionOf,
  sectionSummary,
  starterSection,
  type Placed,
} from "./model";

interface SavedTemplate {
  readonly id: string;
  readonly name: string;
  readonly kind: "section" | "page";
  readonly layout: PageLayout;
  readonly savedAt: string;
}

function templatesKey(siteId: string) {
  return ["site", siteId, "builder-templates"] as const;
}

/** Hands a file to the browser to save. */
function saveFile(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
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

/** A file name from words: letters, digits and hyphens only. */
function fileName(words: string): string {
  const base = words
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base === "" ? "layout" : base}.json`;
}

export function Library(props: {
  readonly siteId: string;
  readonly layout: PageLayout;
  readonly pageTitle: string;
  readonly selected: string | undefined;
  readonly onInsert: (edit: Placed) => void;
  readonly onClose: () => void;
}) {
  const { siteId, layout, selected } = props;
  const queries = useQueryClient();
  const [name, setName] = useState("");
  const [notice, setNotice] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [deleting, setDeleting] = useState<string>();
  const saved = useQuery({
    queryKey: templatesKey(siteId),
    queryFn: async () => {
      const all = await api<{ templates: (SavedTemplate & { blueprint?: unknown })[] }>(
        `/api/sites/${encodeURIComponent(siteId)}/builder-templates`,
      );
      // One saved from Blueprint's editor (T-199d) can't go in this builder's page.
      return { templates: all.templates.filter((t) => t.blueprint === undefined) };
    },
  });
  const save = useMutation({
    mutationFn: (body: { name: string; kind: "section" | "page"; layout: PageLayout }) =>
      api<{ id: string }>(`/api/sites/${encodeURIComponent(siteId)}/builder-templates`, {
        method: "POST",
        body,
      }),
    onSuccess: async () => {
      setNotice(t("builder.library.saved"));
      setName("");
      await queries.invalidateQueries({ queryKey: templatesKey(siteId) });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      api<{ deleted: true }>(
        `/api/sites/${encodeURIComponent(siteId)}/builder-templates/${encodeURIComponent(id)}`,
        { method: "DELETE" },
      ),
    onSuccess: async () => {
      setDeleting(undefined);
      setNotice(t("builder.library.deleted"));
      await queries.invalidateQueries({ queryKey: templatesKey(siteId) });
    },
  });
  const chosenSection = (): SectionNode | undefined => {
    const id = selected === undefined ? undefined : sectionOf(layout, selected);
    return layout.sections.find((s) => s.id === id);
  };
  const insert = (sections: readonly SectionNode[]) => {
    props.onInsert(insertSections(layout, sections, selected));
    props.onClose();
  };
  const section = chosenSection();
  const named = name.trim();

  return (
    <ModalOverlay
      isOpen
      isDismissable
      className={styles.overlay}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <Modal className={styles.palette}>
        <Dialog className={styles.paletteDialog}>
          <Heading slot="title" className={styles.panelTitle}>
            {t("builder.library.title")}
          </Heading>
          <div aria-live="polite">
            {notice === undefined ? null : <Note tone="green">{notice}</Note>}
            {problem === undefined ? null : <Note tone="amber">{problem}</Note>}
          </div>
          <Problems error={save.error ?? remove.error} />

          <h3 className={styles.libraryHeading}>{t("builder.library.starters")}</h3>
          <ul className={styles.libraryList}>
            {STARTERS.map((starter) => {
              const sample = starterSection(starter, new Set());
              return (
                <li key={starter} className={styles.libraryItem}>
                  <span>
                    <strong>{t(`builder.starter.${starter}.name`)}</strong>
                    <span className={records.meta}> {sectionSummary(sample)}</span>
                  </span>
                  <Button
                    variant="secondary"
                    aria-label={t("builder.library.insert_named", {
                      name: t(`builder.starter.${starter}.name`),
                    })}
                    onPress={() => {
                      insert([starterSection(starter, new Set())]);
                    }}
                  >
                    {t("builder.library.insert")}
                  </Button>
                </li>
              );
            })}
          </ul>

          <h3 className={styles.libraryHeading}>{t("builder.library.saved_title")}</h3>
          {saved.data === undefined ? (
            saved.error === null ? (
              <p role="status">{t("common.loading")}</p>
            ) : (
              <Problems error={saved.error} />
            )
          ) : saved.data.templates.length === 0 ? (
            <p className={records.meta}>{t("builder.library.none_saved")}</p>
          ) : (
            <ul className={styles.libraryList}>
              {saved.data.templates.map((template) => (
                <li key={template.id} className={styles.libraryItem}>
                  <span>
                    <strong>{template.name}</strong>
                    <span className={records.meta}>
                      {" "}
                      {template.kind === "page"
                        ? t("builder.library.page_of", { count: template.layout.sections.length })
                        : template.layout.sections.map(sectionSummary).join("")}
                    </span>
                  </span>
                  {deleting === template.id ? (
                    <span className={styles.elementActions}>
                      <Button
                        variant="primary"
                        isDisabled={remove.isPending}
                        onPress={() => {
                          remove.mutate(template.id);
                        }}
                      >
                        {t("builder.library.delete_yes")}
                      </Button>
                      <Button
                        variant="secondary"
                        onPress={() => {
                          setDeleting(undefined);
                        }}
                      >
                        {t("builder.library.delete_no")}
                      </Button>
                    </span>
                  ) : (
                    <span className={styles.elementActions}>
                      <Button
                        variant="secondary"
                        aria-label={t("builder.library.insert_named", { name: template.name })}
                        onPress={() => {
                          insert(template.layout.sections);
                        }}
                      >
                        {t("builder.library.insert")}
                      </Button>
                      <Button
                        variant="secondary"
                        aria-label={t("builder.library.delete_named", { name: template.name })}
                        onPress={() => {
                          setDeleting(template.id);
                        }}
                      >
                        {t("builder.library.delete")}
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}

          <h3 className={styles.libraryHeading}>{t("builder.library.save_title")}</h3>
          <TextInput
            label={t("builder.library.name")}
            value={name}
            maxLength={80}
            onChange={setName}
          />
          <div className={styles.elementActions}>
            <Button
              variant="secondary"
              isDisabled={section === undefined || named === "" || save.isPending}
              onPress={() => {
                if (section === undefined) return;
                setNotice(undefined);
                save.mutate({ name: named, kind: "section", layout: { sections: [section] } });
              }}
            >
              {t("builder.library.save_section")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={layout.sections.length === 0 || named === "" || save.isPending}
              onPress={() => {
                setNotice(undefined);
                save.mutate({ name: named, kind: "page", layout });
              }}
            >
              {t("builder.library.save_page")}
            </Button>
          </div>
          {section === undefined ? (
            <p className={records.meta}>{t("builder.library.choose_section")}</p>
          ) : null}

          <h3 className={styles.libraryHeading}>{t("builder.library.files_title")}</h3>
          <div className={styles.elementActions}>
            <Button
              variant="secondary"
              isDisabled={section === undefined}
              onPress={() => {
                if (section === undefined) return;
                saveFile(
                  exportText("section", props.pageTitle, { sections: [section] }),
                  fileName(`${props.pageTitle} section`),
                );
              }}
            >
              {t("builder.library.export_section")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={layout.sections.length === 0}
              onPress={() => {
                saveFile(exportText("page", props.pageTitle, layout), fileName(props.pageTitle));
              }}
            >
              {t("builder.library.export_page")}
            </Button>
            <FileTrigger
              acceptedFileTypes={["application/json", ".json"]}
              onSelect={(files) => {
                const file = files?.[0];
                if (file === undefined) return;
                setNotice(undefined);
                // Too big is said before the file is read at all (T-131t review).
                if (file.size > MAX_IMPORT_BYTES) {
                  setProblem(t("builder.library.import_too_big"));
                  return;
                }
                void file.text().then((text) => {
                  const read = readExport(text);
                  if (!read.ok) {
                    setProblem(read.message);
                    return;
                  }
                  setProblem(undefined);
                  insert(read.sections);
                });
              }}
            >
              <Button variant="secondary">{t("builder.library.import")}</Button>
            </FileTrigger>
          </div>
          <p className={records.meta}>{t("builder.library.files_help")}</p>
          <div className={records.actions}>
            <Button variant="secondary" onPress={props.onClose}>
              {t("builder.library.close")}
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
