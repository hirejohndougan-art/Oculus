/** The system managers' guides' text (docs/guide/admin), fetched only for them. */
export default import.meta.glob("../../../../docs/guide/admin/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});
