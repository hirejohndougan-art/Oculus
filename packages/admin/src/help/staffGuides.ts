/** The staff guides' text (docs/guide/staff), part of the build, so help matches the version in use. */
export default import.meta.glob("../../../../docs/guide/staff/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});
