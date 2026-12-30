/** Whether a photo's or file's own record is hidden from the public (T-132b), as the server says it. */
export interface AssetHidden {
  readonly recordId: string;
  readonly hidden: boolean;
  readonly hiddenAt: string | null;
  readonly canHide: boolean;
  readonly canShow: boolean;
}

export const assetHiddenKey = (recordId: string) => ["record", recordId, "hidden"] as const;
