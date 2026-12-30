/**
 * The drawing that stands for a place with no photo (S-3140, John,
 * 2026-12-29), chosen from the words of its public title. The first rule that
 * fits wins, so "Dickinson Cemetery Road" is a road. A town, a road, a bayou
 * and anything no rule knows get the map, which is never wrong of a place.
 */
const RULES: readonly (readonly [string, RegExp])[] = [
  [
    "map",
    /\b(roads?|streets?|avenues?|highways?|freeways?|boulevards?|lanes?|fm \d+|quadrangle)\b/,
  ],
  ["gravestone", /\b(graves?|tombs?|mausoleums?)\b/],
  ["cemetery-gate", /\b(cemetery|cemeteries|graveyards?|burial grounds?)\b/],
  ["bank-building", /\bbanks?\b/],
  ["school", /\b(schools?|academy|college|university|kindergarten)\b/],
  [
    "church",
    /\b(church(es)?|chapels?|cathedrals?|parish|synagogues?|mosques?|temples?|missions?)\b/,
  ],
  ["train-depot", /\b(depots?|railroads?|railways?|train stations?|station|interurban)\b/],
  ["fire-station", /\bfire (stations?|house|hall|department)\b/],
  ["gas-pump", /\b(garages?|motors?|(gas|filling|service) stations?)\b/],
  ["post-office", /\bpost offices?\b/],
  ["courthouse", /\b(courthouses?|city halls?|town halls?|capitol)\b/],
  ["jail", /\b(jails?|prisons?)\b/],
  ["water-tower", /\bwater towers?\b/],
  ["oil-derrick", /\b(oil ?fields?|oil wells?|derricks?)\b/],
  ["lighthouse", /\blighthouses?\b/],
  ["windmill", /\bwindmills?\b/],
  ["covered-bridge", /\bcovered bridges?\b/],
  ["bridge", /\bbridges?\b/],
  ["obelisk", /\b(monuments?|memorials?|obelisks?|statues?)\b/],
  ["historical-marker", /\bmarkers?\b/],
  ["park-bench", /\b(parks?|playgrounds?|picnic grounds?)\b/],
  ["barn", /\b(farms?|ranch(es)?|barns?|dairy|dairies|creamery|plantations?|orchards?)\b/],
  ["log-cabin", /\b(cabins?|camps?)\b/],
  ["gazebo", /\b(gazebos?|bandstands?|pavilions?)\b/],
  [
    "general-store",
    /\b(stores?|shops?|grocery|groceries|markets?|cafes?|restaurants?|bakery|pharmacy|drugstore|company|co|warehouses?|packery|packing|factory|plants?|mills?|theat(er|re)s?|picture show|saloons?|clubs?|museums?|librar(y|ies)|offices?)\b/,
  ],
  [
    "house",
    /\b(houses?|homes?|homesteads?|residences?|cottages?|mansions?|villas?|hotels?|inns?|buildings?|halls?)\b/,
  ],
];

/** Stations that aren't a railroad's. */
const STATIONS = /\b(fire|gas|filling|service|police|pump(ing)?|power|radio) stations?\b/;

export function placeIconFor(title: string): string {
  const words = title
    .slice(0, 300)
    .toLowerCase()
    .normalize("NFKD")
    .replaceAll(/[\u0300-\u036f]/g, "");
  for (const [icon, rule] of RULES) {
    if (icon === "train-depot" && STATIONS.test(words)) continue;
    if (rule.test(words)) return icon;
  }
  return "map";
}
