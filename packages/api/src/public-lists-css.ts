/**
 * The stylesheet lines of the public "People and places", Subjects and
 * Collections pages and the card of a name (S-2900 to S-2930), added to
 * `siteCss`: like the rest, only the theme's checked colours and sizes
 * (D-132).
 */
import type { CssHelpers } from "./public-search-css.js";

export function listsCss(h: CssHelpers): string[] {
  const { color, unit, corner, border } = h;
  const c = (role: string): string => color(h.colors[role] ?? "#000000");
  const box = `background:${c("surface")};border:${border} solid ${c("border")};border-radius:${corner}`;
  return [
    // One search box and its button, as wide as a name.
    `.name-search{max-width:38rem;margin:${unit(1)} 0 ${unit(1.5)}}.name-search label{display:block;font-weight:700;margin-bottom:${unit(0.25)}}.name-search span{display:flex;gap:${unit(0.5)}}.name-search input{flex:1;min-width:0;max-width:none;min-height:3rem;box-sizing:border-box;margin:0}.name-search button{min-height:3rem;margin:0}`,
    // A few with photographs: four across, two on a phone.
    `.picture-cards{list-style:none;margin:0 0 ${unit(1.5)};padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:${unit(1)}}@media (min-width:48rem){.picture-cards{grid-template-columns:repeat(4,minmax(0,1fr))}}.picture-cards a{${box};display:block;height:100%;box-sizing:border-box;overflow:hidden;text-decoration:none;color:${c("text")}}.picture-cards a:hover{border-color:${c("link")}}.picture-cards img{display:block;width:100%;height:9rem;object-fit:cover;object-position:center 25%}@media (min-width:48rem){.picture-cards img{height:12.5rem}}.picture-cards a>span{display:block;padding:${unit(0.75)};overflow-wrap:anywhere}.picture-cards b{color:${c("link")};text-decoration:underline}`,
    `.picture-cards small,.name-list small,.subject-heads small{display:block;font-size:0.9rem;color:${c("muted")}}`,
    // The tabs: the open one underlined in the theme's accent.
    `.list-tabs{list-style:none;margin:0 0 ${unit(1)};padding:0;display:flex;flex-wrap:wrap;border-bottom:2px solid ${c("border")}}.list-tabs a{display:flex;align-items:center;min-height:3rem;padding:0 ${unit(1)};font-weight:600;text-decoration:none;border-bottom:4px solid transparent;margin-bottom:-2px}.list-tabs a:hover{text-decoration:underline}.list-tabs a[aria-current]{border-bottom-color:${c("accent")};color:${c("text")}}`,
    `.letter-bar{list-style:none;margin:0 0 ${unit(1)};padding:0;display:flex;flex-wrap:wrap;gap:${unit(0.25)}}.letter-bar a{${box};display:flex;align-items:center;justify-content:center;min-width:2.5rem;min-height:2.75rem;box-sizing:border-box;padding:0 ${unit(0.5)};font-weight:600;text-decoration:none}.letter-bar a[aria-current]{background:${c("link")};border-color:${c("link")};color:${c("surface")}}`,
    `.name-list,.subject-heads{list-style:none;margin:${unit(0.5)} 0 ${unit(1)};padding:0;columns:17rem;column-gap:${unit(2)}}.name-list li,.subject-heads>li{break-inside:avoid;padding:${unit(0.6)} ${unit(0.25)};border-bottom:1px solid ${c("border")};overflow-wrap:anywhere}.name-list a,.subject-heads>li>a{font-weight:600;display:inline-block;padding:${unit(0.15)} 0}`,
    `.subject-heads details{margin-top:${unit(0.25)}}.subject-heads summary{cursor:pointer;min-height:2rem;display:flex;align-items:center;gap:${unit(0.25)};color:${c("link")}}.subject-heads summary::before{content:"+";font-weight:700;width:1em}.subject-heads details[open]>summary::before{content:"−"}.subject-heads details ul{list-style:none;margin:0;padding:0 0 ${unit(0.5)} ${unit(1.25)}}.subject-heads details li{padding:${unit(0.25)} 0}`,
    // A subject narrowed by where and when: rows of choices.
    `.narrow-box{${box};padding:${unit(1)} ${unit(1.25)};margin:${unit(1)} 0}.narrow-row{display:flex;gap:${unit(0.75)};margin:${unit(0.5)} 0}.narrow-row b{flex:none;width:4rem;padding-top:${unit(0.6)}}.narrow-row ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:${unit(0.5)}}.narrow-row a{display:flex;align-items:center;min-height:2.75rem;box-sizing:border-box;padding:0 ${unit(0.9)};border:1px solid ${c("muted")};border-radius:1.4rem;font-weight:600;font-size:0.95rem;text-decoration:none}@media (max-width:40rem){.narrow-row{display:block}.narrow-row b{display:block;padding:0 0 ${unit(0.4)}}}.narrow-row a[aria-current]{background:${c("link")};border-color:${c("link")};color:${c("surface")}}`,
    `.beside-lists{display:grid;gap:${unit(2)};margin-top:${unit(2)}}@media (min-width:48rem){.beside-lists{grid-template-columns:repeat(2,minmax(0,1fr))}}.beside-lists .name-list{columns:auto}.back-link{font-weight:600}`,
    // A name's page as a card: a photo print in its frame, or the same frame empty.
    `.name-card{${box};padding:${unit(1.25)};display:grid;gap:${unit(1.5)};margin:0 0 ${unit(1.5)}}@media (min-width:48rem){.name-card{grid-template-columns:17rem minmax(0,1fr);padding:${unit(2)};gap:${unit(2.25)}}}.name-card-words{min-width:0;overflow-wrap:anywhere}.name-card-words h1{margin:0}.name-years{font-size:1.25rem;color:${c("muted")};margin:0 0 ${unit(0.75)}}.name-card .item-facts{border-top:1px solid ${c("border")};padding-top:${unit(1)};margin-top:${unit(1)}}`,
    `.name-frame{width:100%;max-width:17rem;aspect-ratio:4/5;box-sizing:border-box;border:8px solid ${c("surface")};outline:1px solid ${c("border")};background:${c("page")};justify-self:center}.name-frame a{display:block;width:100%;height:100%}.name-frame img,.name-frame svg{display:block;width:100%;height:100%;object-fit:cover;object-position:center 25%}`,
    ...[0, 1, 2, 3, 4].map(
      (n) =>
        `.spot-x${String(n)}{--spot-x:${String(n * 25)}%}.spot-y${String(n)}{--spot-y:${String(n * 25)}%}`,
    ),
    ":is(.name-frame,.picture-cards) img[class^=spot-]{object-position:var(--spot-x) var(--spot-y)}",
    `.picture-pairs{grid-template-columns:repeat(2,minmax(0,1fr))}.picture-pairs img{height:7.5rem}.name-records .home-cards{grid-template-columns:repeat(2,minmax(0,1fr))}@media (min-width:48rem){.name-records .home-cards{grid-template-columns:repeat(4,minmax(0,1fr))}}`,
    `.name-tell{${box};padding:${unit(1.25)} ${unit(1.5)};margin:${unit(2)} 0;display:flex;flex-wrap:wrap;align-items:center;gap:${unit(1)}}.name-tell div{flex:1 1 18rem}.name-tell h2,.name-tell p{margin:0}.name-tell .button{display:inline-flex;align-items:center;min-height:2.75rem;padding:0 ${unit(1.25)};border-radius:${corner};background:${c("accent")};border:1px solid ${c("accent")};color:${c("onAccent")};font-weight:600;text-decoration:none}`,
    `.browse-others{list-style:none;margin:${unit(0.5)} 0 ${unit(1)};padding:0;display:flex;flex-wrap:wrap;gap:${unit(0.5)}}.browse-others a{${box};display:flex;align-items:center;min-height:2.75rem;box-sizing:border-box;padding:0 ${unit(1)};font-weight:600}`,
  ];
}
