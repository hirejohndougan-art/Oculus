/** Vite's list of files read when the admin is built (staffGuides.ts, managerGuides.ts). */
interface ImportMeta {
  glob(
    pattern: string,
    options: { readonly query: "?raw"; readonly import: "default"; readonly eager: true },
  ): Readonly<Record<string, string>>;
}
