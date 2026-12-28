/**
 * What the old map viewer (T-215) carries instead of zod: every schema lets
 * its value through as it is. Allmaps' packages check what they are given with
 * zod, half a megabyte of it; the viewer gives them only what this page's
 * server read and checked (core's old-maps.ts), and one address of its own.
 * It also keeps zod from trying `new Function`, which the page's policy
 * refuses. Used by scripts/bundle-old-map.mjs only.
 */
const schema = new Proxy(function anything() {}, {
  get(_target, name) {
    if (name === "parse") return (value) => value;
    if (name === "safeParse") return (value) => ({ success: true, data: value });
    return schema;
  },
  apply: () => schema,
});
export const z = schema;
export default schema;
