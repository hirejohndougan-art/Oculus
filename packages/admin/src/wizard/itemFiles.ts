/**
 * A file added to an item the wizard just saved (S-471, D-578), as the
 * record screen's "Add files" adds it (D-224): a scan record that
 * represents the item, then the file uploaded to it, both through the
 * ordinary routes the server checks as always.
 */
import { api, uploadFile } from "../api";
import { scanMediaType, scanTemplateFor } from "../records/ItemFiles";
import { t } from "../i18n";

export { scanTemplateFor };

/** The longest title a new scan is given, as the record screen's. */
const MAX_SCAN_TITLE = 200;

export async function addFileToItem(
  siteId: string,
  itemId: string,
  file: File,
  scanTemplate: string,
): Promise<void> {
  // Said before its scan record is made, so none is left without a file (S-1733).
  if (file.size === 0) throw new Error("empty file");
  const scan = await api<{ record: { id: string }; version: number }>("/api/records", {
    method: "POST",
    body: {
      record: {
        kind: "digital_asset",
        title:
          file.name.trim().slice(0, MAX_SCAN_TITLE) || t("admin.wizard.item_files.untitled_file"),
        templateKey: scanTemplate,
        fields: {},
        mediaType: scanMediaType(file),
        represents: itemId,
      },
    },
    site: siteId,
  });
  await uploadFile(`/api/records/${encodeURIComponent(scan.record.id)}/files`, file, {
    ifMatch: scan.version,
    site: siteId,
  });
}
