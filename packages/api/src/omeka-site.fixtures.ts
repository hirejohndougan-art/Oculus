/**
 * An invented Omeka S site to rehearse the whole import on (T-100): its API
 * and its files, served from this machine as Omeka S 4 answers them. It
 * holds what a real archive holds after some years of use: item sets, items,
 * several files to an item, properties outside Dublin Core, dates written
 * every way, missing and odd rights, private items and values, links between
 * items, notes on values, files Omeka lost, and media with no file. Without
 * the key it answers public resources only, as Omeka does.
 *
 * Everything in it is invented; nothing comes from the Society's site.
 */
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { deflateSync } from "node:zlib";

export const OMEKA_SITE_KEY = Object.freeze({
  identity: "inventedRehearsalIdentity",
  credential: "inventedRehearsalCredential",
});

/** Items made beside the ones written out below, so the site has pages of them. */
export const OMEKA_SITE_BULK_ITEMS = 60;

type Resource = Readonly<Record<string, unknown>>;

const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

function crc(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** A small real PNG of one gray, different for each `shade`. */
export function inventedScan(shade: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const side = 24;
  const head = Buffer.alloc(13);
  head.writeUInt32BE(side, 0);
  head.writeUInt32BE(side, 4);
  head[8] = 8;
  const rows = Buffer.concat(
    Array.from({ length: side }, (_, y) =>
      Buffer.from([0, ...Array.from({ length: side }, (_x, x) => (shade + x * y) % 256)]),
    ),
  );
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const PROPERTIES: readonly (readonly [number, string, string])[] = [
  [1, "dcterms:title", "Title"],
  [2, "dcterms:creator", "Creator"],
  [3, "dcterms:subject", "Subject"],
  [4, "dcterms:description", "Description"],
  [7, "dcterms:date", "Date"],
  [8, "dcterms:type", "Type"],
  [9, "dcterms:format", "Format"],
  [10, "dcterms:identifier", "Identifier"],
  [13, "dcterms:relation", "Relation"],
  [15, "dcterms:rights", "Rights"],
  [40, "dcterms:spatial", "Spatial Coverage"],
  [98, "bibo:numPages", "number of pages"],
  [139, "foaf:givenName", "Given name"],
  [201, "local:donorPhone", "Donor phone"],
  [202, "local:boxCount", "Number of boxes"],
];

const pid = (term: string): number => PROPERTIES.find(([, t]) => t === term)?.[0] ?? 0;
const label = (term: string): string => PROPERTIES.find(([, t]) => t === term)?.[2] ?? term;

const value = (term: string, more: Resource): Resource => ({
  type: "literal",
  property_id: pid(term),
  property_label: label(term),
  is_public: true,
  ...more,
});
const text = (term: string, words: string, more: Resource = {}): Resource =>
  value(term, { "@value": words, ...more });
const address = (term: string, uri: string, words?: string): Resource =>
  value(term, { type: "uri", "@id": uri, ...(words === undefined ? {} : { "o:label": words }) });
const linkTo = (term: string, id: number, title: string, base: string): Resource =>
  value(term, {
    type: "resource:item",
    "@id": `${base}/api/items/${String(id)}`,
    value_resource_id: id,
    value_resource_name: "items",
    display_title: title,
  });

const ref = (base: string, kind: string, id: number): Resource => ({
  "@id": `${base}/api/${kind}/${String(id)}`,
  "o:id": id,
});
const when = (iso: string): Resource => ({
  "@value": iso,
  "@type": "http://www.w3.org/2001/XMLSchema#dateTime",
});

const NO_COPYRIGHT_US = "http://rightsstatements.org/vocab/NoC-US/1.0/";
const IN_COPYRIGHT = "http://rightsstatements.org/vocab/InC/1.0/";
/** A license Oculus doesn't take: Creative Commons 3.0. */
export const OMEKA_SITE_OLD_LICENSE = "https://creativecommons.org/licenses/by/3.0/";

export interface OmekaSiteData {
  readonly resources: Readonly<Record<string, readonly Resource[]>>;
  readonly files: Readonly<Record<string, Buffer>>;
}

/** The invented site's resources and files, with `base` as its address. */
export function omekaSiteData(base: string): OmekaSiteData {
  const files: Record<string, Buffer> = {};
  const media: Resource[] = [];
  const items: Resource[] = [];

  const medium = (id: number, itemId: number, more: Resource): number => {
    media.push({
      "@type": "o:Media",
      "o:id": id,
      "o:is_public": true,
      "o:created": when("2020-05-01T10:00:00+00:00"),
      "o:item": ref(base, "items", itemId),
      "o:ingester": "upload",
      "o:renderer": "file",
      "o:original_url": null,
      ...more,
    });
    return id;
  };
  const scan = (id: number, itemId: number, source: string, more: Resource = {}): number => {
    const bytes = inventedScan(id);
    const filename = `${sha(Buffer.from(source)).slice(0, 40)}.png`;
    files[`/files/original/${filename}`] = bytes;
    return medium(id, itemId, {
      "o:source": source,
      "o:filename": filename,
      "o:media_type": "image/png",
      "o:size": bytes.length,
      "o:sha256": sha(bytes),
      "o:original_url": `${base}/files/original/${filename}`,
      ...more,
    });
  };
  const item = (id: number, more: Resource, mediaIds: readonly number[] = []): void => {
    items.push({
      "@type": "o:Item",
      "o:id": id,
      "o:is_public": true,
      "o:owner": ref(base, "users", 1),
      "o:resource_class": null,
      "o:resource_template": ref(base, "resource_templates", 2),
      "o:thumbnail": null,
      "o:created": when("2020-05-01T10:00:00+00:00"),
      "o:modified": when("2023-02-03T04:05:06+00:00"),
      "o:primary_media": mediaIds[0] === undefined ? null : ref(base, "media", mediaIds[0]),
      "o:media": mediaIds.map((m) => ref(base, "media", m)),
      "o:item_set": [],
      "o:site": [ref(base, "sites", 1)],
      ...more,
    });
  };
  const sets = (...ids: number[]) => ids.map((id) => ref(base, "item_sets", id));

  // 200: everything in order: two files, its main one second, a linked item.
  item(
    200,
    {
      "o:title": "Invented depot, looking north",
      "o:resource_class": ref(base, "resource_classes", 33),
      "o:item_set": sets(100, 101),
      "o:primary_media": ref(base, "media", 301),
      "dcterms:title": [text("dcterms:title", "Invented depot, looking north")],
      "dcterms:creator": [text("dcterms:creator", "Invented Studio")],
      "dcterms:date": [text("dcterms:date", "1909")],
      "dcterms:rights": [address("dcterms:rights", NO_COPYRIGHT_US, "No copyright (US)")],
      "dcterms:subject": [
        text("dcterms:subject", "Depots"),
        address("dcterms:subject", "http://id.loc.gov/authorities/subjects/sh00000001", "Depots"),
      ],
      "dcterms:relation": [linkTo("dcterms:relation", 201, "Letter about the depot", base)],
    },
    [scan(300, 200, "depot back.png"), scan(301, 200, "depot front.png")],
  );
  // 201: private in Omeka, all of it.
  item(
    201,
    {
      "o:is_public": false,
      "o:title": "Letter about the depot",
      "o:item_set": sets(101),
      "dcterms:title": [text("dcterms:title", "Letter about the depot")],
      "dcterms:rights": [address("dcterms:rights", IN_COPYRIGHT)],
    },
    [scan(302, 201, "letter.png")],
  );
  // 202: dates and numbers written the ways Omeka's modules write them.
  item(202, {
    "o:title": "Invented ledger",
    "o:item_set": sets(100),
    "dcterms:title": [text("dcterms:title", "Invented ledger")],
    "dcterms:date": [text("dcterms:date", "circa 1910")],
    "dcterms:rights": [text("dcterms:rights", "Free Use")],
    "bibo:numPages": [value("bibo:numPages", { type: "numeric:integer", "@value": 212 })],
    "local:boxCount": [value("local:boxCount", { type: "numeric:integer", "@value": 0 })],
    "dcterms:spatial": [
      value("dcterms:spatial", {
        type: "geography:coordinates",
        "@value": { "@latitude": 29.5, "@longitude": -95.1 },
      }),
    ],
  });
  // 203: no title, no rights, a file Omeka lost and one that was changed.
  item(203, { "dcterms:description": [text("dcterms:description", "A box with no label.")] }, [
    medium(303, 203, {
      "o:source": "lost.tif",
      "o:filename": "lost.tif",
      "o:media_type": "image/tiff",
      "o:sha256": sha(Buffer.from("gone")),
      "o:original_url": `${base}/files/original/lost.tif`,
    }),
    scan(304, 203, "changed.png", { "o:sha256": sha(Buffer.from("as it was")) }),
  ]);
  // 204: its title is private, and so is a phone number.
  item(204, {
    "o:title": "Gift of a private person",
    "o:item_set": sets(100),
    "dcterms:title": [text("dcterms:title", "Gift of a private person", { is_public: false })],
    "dcterms:rights": [address("dcterms:rights", NO_COPYRIGHT_US)],
    "local:donorPhone": [text("local:donorPhone", "555-0100", { is_public: false })],
  });
  // 205: a title on two lines and a second one in Spanish; a link by a field
  // with no linked-record place; a note on a value; HTML in a value.
  item(205, {
    "o:title": "Invented parade",
    "dcterms:title": [
      text("dcterms:title", "Invented parade,\nMain Street"),
      text("dcterms:title", "Desfile inventado", { "@language": "es" }),
    ],
    "dcterms:description": [
      value("dcterms:description", {
        type: "html",
        "@value": "<p>Floats &amp; <b>horses</b>.</p><p>Rain.</p>",
      }),
    ],
    "dcterms:creator": [
      text("dcterms:creator", "Ada Invented", {
        "@annotation": {
          "foaf:givenName": [text("foaf:givenName", "Name checked against the city directory")],
        },
      }),
      linkTo("dcterms:creator", 201, "Letter about the depot", base),
    ],
    "dcterms:rights": [address("dcterms:rights", OMEKA_SITE_OLD_LICENSE)],
    "dcterms:identifier": [
      text("dcterms:identifier", "INV-205"),
      value("dcterms:identifier", { type: "uri", "@id": "urn:isbn:0000000000", "o:label": "ISBN" }),
    ],
  });
  // 206: media with no file of their own, one of them private.
  item(
    206,
    {
      "o:title": "Invented interview",
      "dcterms:title": [text("dcterms:title", "Invented interview")],
      "dcterms:rights": [address("dcterms:rights", IN_COPYRIGHT)],
    },
    [
      medium(305, 206, {
        "o:ingester": "youtube",
        "o:renderer": "youtube",
        "o:source": "https://www.youtube.com/watch?v=invented001",
      }),
      medium(306, 206, {
        "o:ingester": "html",
        "o:renderer": "html",
        "o:source": null,
        data: { html: "<p>Transcript.</p><script>alert(1)</script>" },
      }),
      medium(307, 206, {
        "o:is_public": false,
        "o:ingester": "html",
        "o:renderer": "html",
        "o:source": null,
        data: { html: "<p>The speaker asked that this part stay private.</p>" },
      }),
    ],
  );
  // 207: a public item in a private item set, and with a private file.
  item(
    207,
    {
      "o:title": "Invented quilt",
      "o:item_set": sets(101),
      "o:thumbnail": ref(base, "assets", 1),
      "dcterms:title": [text("dcterms:title", "Invented quilt")],
      "dcterms:rights": [address("dcterms:rights", IN_COPYRIGHT)],
    },
    [scan(308, 207, "quilt.png", { "o:is_public": false })],
  );
  // 208: text pasted from a word processor, and a title too long for one.
  item(208, {
    "o:title": "Invented minutes",
    "dcterms:title": [text("dcterms:title", `Invented minutes ${"of the board ".repeat(90)}`)],
    "dcterms:description": [text("dcterms:description", "First line\u000bsecond line\u0007.")],
    "dcterms:rights": [address("dcterms:rights", IN_COPYRIGHT)],
  });
  // The rest: ordinary photographs, most with a rights statement.
  for (let n = 0; n < OMEKA_SITE_BULK_ITEMS; n += 1) {
    const id = 400 + n;
    const title = `Invented photograph ${String(n + 1)}`;
    item(id, {
      "o:title": title,
      "o:item_set": sets(100),
      "dcterms:title": [text("dcterms:title", title)],
      "dcterms:type": [text("dcterms:type", "Still Image")],
      "dcterms:date": [text("dcterms:date", n % 5 === 0 ? "May 4, 1912" : `19${String(10 + n)}`)],
      ...(n % 10 === 0 ? {} : { "dcterms:rights": [address("dcterms:rights", NO_COPYRIGHT_US)] }),
    });
  }
  // A file whose item is gone.
  medium(390, 999, {
    "o:source": "left behind.png",
    "o:original_url": `${base}/files/original/left-behind.png`,
  });

  const itemSet = (
    id: number,
    title: string,
    isPublic: boolean,
    more: Resource = {},
  ): Resource => ({
    "@type": "o:ItemSet",
    "o:id": id,
    "o:is_public": isPublic,
    "o:is_open": false,
    "o:title": title,
    "o:created": when("2019-01-01T00:00:00+00:00"),
    "dcterms:title": [text("dcterms:title", title)],
    ...more,
  });
  return {
    resources: {
      vocabularies: ["dcterms", "bibo", "foaf", "local"].map((prefix, i) => ({
        "o:id": i + 1,
        "o:prefix": prefix,
      })),
      properties: PROPERTIES.map(([id, term, words]) => ({
        "o:id": id,
        "o:term": term,
        "o:label": words,
      })),
      resource_classes: [{ "o:id": 33, "o:term": "dctype:StillImage", "o:label": "Still Image" }],
      resource_templates: [
        { "o:id": 1, "o:label": "Base Resource" },
        { "o:id": 2, "o:label": "Invented photograph form" },
      ],
      sites: [{ "o:id": 1, "o:slug": "archive" }],
      item_sets: [
        itemSet(100, "Invented photographs", true, {
          "dcterms:rights": [address("dcterms:rights", NO_COPYRIGHT_US)],
        }),
        itemSet(101, "Donations being checked", false),
      ],
      items,
      media,
    },
    files,
  };
}

export interface OmekaStandIn {
  /** The site's address, `http://127.0.0.1:<port>/omeka`. */
  readonly address: string;
  readonly data: OmekaSiteData;
  /** Every address asked for, in order. */
  readonly asked: readonly URL[];
  close(): Promise<void>;
}

/** Serves the invented site on this machine. */
export async function startOmekaStandIn(): Promise<OmekaStandIn> {
  const asked: URL[] = [];
  // Its addresses need the port, known only once it listens.
  const site: { data?: OmekaSiteData } = {};
  let origin = "";
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", origin);
    asked.push(url);
    const path = url.pathname.replace(/^\/omeka/u, "");
    const list = site.data?.resources[/^\/api\/([a-z_]+)$/u.exec(path)?.[1] ?? ""];
    if (list !== undefined) {
      const { searchParams: q } = url;
      const known =
        q.get("key_identity") === OMEKA_SITE_KEY.identity &&
        q.get("key_credential") === OMEKA_SITE_KEY.credential;
      const seen = list.filter((r) => known || r["o:is_public"] !== false);
      const per = Number(q.get("per_page") ?? "25");
      const from = (Number(q.get("page") ?? "1") - 1) * per;
      res
        .writeHead(200, {
          "content-type": "application/ld+json",
          "omeka-s-version": "4.1.1",
          "omeka-s-total-results": String(seen.length),
        })
        .end(JSON.stringify(seen.slice(from, from + per)));
      return;
    }
    const file = site.data?.files[path];
    if (file === undefined) res.writeHead(404).end();
    else res.writeHead(200, { "content-length": String(file.length) }).end(file);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  const data = omekaSiteData(`${origin}/omeka`);
  site.data = data;
  return {
    address: `${origin}/omeka`,
    data,
    asked,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
