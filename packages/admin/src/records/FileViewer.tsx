/**
 * Where a record's files are asked for, and what to say when an image can't
 * be shown, by the reply's status (M-003, D-097). The images themselves are
 * shown in the one photo viewer (photoviewer/PhotoViewer.tsx; S-3620).
 */
import { t } from "../i18n";

/** The URL of one of the asset's files: its bytes (`content`), inline view or thumbnail. */
export function fileUrl(
  recordId: string,
  fileId: string,
  what: "content" | "view" | "thumbnail",
): string {
  return `/api/records/${encodeURIComponent(recordId)}/files/${encodeURIComponent(fileId)}/${what}`;
}

/** What to say when an image can't be shown, by the reply's status. */
export function viewErrorText(status: number): string {
  switch (status) {
    case 422:
      return t("admin.records.file_viewer.this_image_can_t_be_shown");
    case 404:
      return t("admin.records.file_viewer.this_file_is_no_longer_on");
    case 409:
      return t("admin.records.file_viewer.this_image_hasn_t_passed_its");
    case 423:
      return t("admin.records.file_viewer.a_virus_was_found_in_this");
    case 401:
      return t("admin.records.file_viewer.you_have_been_signed_out_sign");
    case 429:
      return t("admin.records.file_viewer.too_many_files_are_open_at");
    default:
      return t("admin.records.file_viewer.the_image_couldn_t_be_loaded");
  }
}
