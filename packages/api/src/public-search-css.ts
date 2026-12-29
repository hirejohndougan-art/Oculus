/**
 * The stylesheet lines for the public search page (S-203) and the item
 * page's facts and tabs (S-204), added to `siteCss`. Like the rest of the
 * site's stylesheet, every value comes from the theme's checked colours and
 * sizes (D-132), never from text a person typed. Pages have no inline style,
 * so the date bars' lengths are ten fixed classes.
 */

/** What `siteCss` hands over: its checked colour and size helpers. */
export interface CssHelpers {
  readonly color: (value: string) => string;
  readonly px: (value: number, min: number, max: number) => string;
  readonly unit: (n: number) => string;
  readonly colors: Readonly<Record<string, string>>;
  /** The theme's corner radius and border width, already checked. */
  readonly corner: string;
  readonly border: string;
}

export function searchAndItemCss(h: CssHelpers): string[] {
  const { color, unit, corner, border } = h;
  const c = (role: string): string => color(h.colors[role] ?? "#000000");
  const box = `background:${c("surface")};border:${border} solid ${c("border")};border-radius:${corner}`;
  const bars = Array.from(
    { length: 10 },
    (_, i) => `.date-bar-${String(i + 1)}{width:${String((i + 1) * 10)}%}`,
  ).join("");
  return [
    ".visually-hidden{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}",
    // "?" help notes (S-203 part 5): a 32px circle, the note below it.
    `.help{display:inline-block;position:relative;vertical-align:middle}.help summary{list-style:none;display:inline-flex;align-items:center;justify-content:center;width:2rem;height:2rem;box-sizing:border-box;border-radius:50%;border:2px solid ${c("link")};color:${c("link")};font-weight:700;cursor:pointer}.help summary::-webkit-details-marker{display:none}`,
    `.help summary:focus-visible{outline:3px solid ${c("text")};outline-offset:2px}`,
    `.help-note{${box};position:absolute;z-index:2;left:0;top:2.4rem;width:min(22rem,80vw);padding:${unit(0.75)};color:${c("text")};font-weight:400;text-align:left}@media (max-width:40rem){.help-note{position:fixed;z-index:20;left:${unit(1)};right:${unit(1)};top:auto;bottom:${unit(1)};width:auto;max-height:60vh;overflow-y:auto}}.help-note p{margin:0 0 ${unit(0.5)}}.help-note p:last-child{margin:0}`,
    // The results' head: the count and the view switch.
    `.results-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:${unit(0.75)};margin:${unit(1.5)} 0 ${unit(0.75)}}.results-head h2{margin:0}`,
    `.view-switch{display:flex;align-items:center;gap:${unit(0.5)}}.view-switch ul{list-style:none;margin:0;padding:0;display:flex;${box};overflow:hidden}.view-switch li a,.view-switch li span{display:inline-block;padding:${unit(0.4)} ${unit(1)};min-height:2rem;box-sizing:border-box}.view-switch a{color:${c("link")};font-weight:600}.view-here{background:${c("accent")};color:${c("onAccent")};font-weight:700}`,
    `.change-line{${box};padding:${unit(0.5)} ${unit(0.75)};margin:${unit(0.5)} 0}`,
    // Fine-tuning after the search (S-203 part 3).
    `.fine-tune{margin:${unit(0.75)} 0;display:grid;gap:${unit(0.5)}}.tune-row{display:flex;flex-wrap:wrap;align-items:center;gap:${unit(0.5)}}.tune-label{font-weight:700}`,
    `.tune-choices,.quick-chips,.explore-links,.facet-values,.chips{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:${unit(0.4)} ${unit(0.75)}}.facet-values{display:block}.facet-values li{margin:${unit(0.2)} 0}`,
    `.tune-here{font-weight:700}.add-condition select,.add-condition input,.date-range input,.sort-form select{font:inherit;padding:${unit(0.3)} ${unit(0.5)};background:${c("inputBackground")};color:${c("text")};border:2px solid ${c("inputBorder")};border-radius:${corner}}.add-condition button,.date-range button,.sort-form button{margin-top:0;padding:${unit(0.3)} ${unit(0.9)}}`,
    // Active limits as chips (S-203 part 4).
    `.active-limits{display:flex;flex-wrap:wrap;align-items:center;gap:${unit(0.5)};margin:${unit(0.5)} 0}.chip{${box};display:inline-flex;align-items:center;gap:${unit(0.4)};padding:${unit(0.2)} ${unit(0.25)} ${unit(0.2)} ${unit(0.75)}}.chip a{display:inline-flex;align-items:center;justify-content:center;min-width:2rem;min-height:2rem;text-decoration:none;font-weight:700}`,
    `.quick{display:flex;flex-wrap:wrap;gap:${unit(0.4)} ${unit(1.25)};margin:${unit(0.75)} 0}.quick .quick-chips{margin:${unit(0.25)} 0}.quick-chips a{${box};display:inline-block;padding:${unit(0.2)} ${unit(0.75)}}.quick-chips a[aria-current]{background:${c("accent")};color:${c("onAccent")}}`,
    // Browse's filters (S-1060): three folds side by side, one under another on a phone.
    `.browse-filters{margin:${unit(1)} 0}.browse-choices{display:grid;align-items:start;gap:${unit(0.5)}}@media (min-width:40rem){.browse-choices{grid-template-columns:repeat(3,minmax(0,1fr))}}.browse-choices details{${box};min-width:0}.browse-choices summary{display:flex;align-items:center;justify-content:space-between;gap:${unit(1)};list-style:none;padding:${unit(0.5)} ${unit(0.75)};min-height:1.5rem;cursor:pointer;font-weight:600}.browse-choices summary::-webkit-details-marker{display:none}.browse-choices summary::after{content:"";flex:none;width:0.5rem;height:0.5rem;margin:0 0.35rem 0.25rem;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg)}.browse-choices [open]>summary::after{margin-bottom:-0.25rem;transform:rotate(225deg)}.browse-choices ul{padding:0 ${unit(0.75)} ${unit(0.5)}}.browse-choices .facet-values li{margin:0;padding:${unit(0.25)} 0;min-height:1.5rem;overflow-wrap:anywhere}.browse-choices a[aria-current]{font-weight:700}.browse-filters .chip span{overflow-wrap:anywhere}`,
    // Each list short (S-2103): its first few, the rest under "Show all"; decades in columns; a subject typed.
    `.browse-choices .facet-decades{display:grid;grid-template-columns:repeat(auto-fill,minmax(6.5rem,1fr));gap:0 ${unit(0.5)}}.browse-choices .facet-more{border:0;background:none}.browse-choices .facet-more>summary{color:${c("link")};justify-content:flex-start;text-decoration:underline;text-underline-offset:0.2em}.browse-choices .facet-more>summary::after{display:none}.browse-choices .facet-more>ul{max-height:18rem;overflow-y:auto}.browse-subject{display:flex;flex-wrap:wrap;gap:${unit(0.5)};padding:0 ${unit(0.75)} ${unit(0.5)}}.browse-subject label{flex-basis:100%;margin:0}.browse-subject input{flex:1 1 8rem;min-width:0;box-sizing:border-box;font:inherit;padding:${unit(0.4)} ${unit(0.5)};background:${c("inputBackground")};color:${c("text")};border:2px solid ${c("inputBorder")};border-radius:${corner}}.browse-subject button{margin:0;padding:${unit(0.4)} ${unit(0.75)}}`,
    // The Research view: the filter sidebar beside the table from 48rem up.
    `.research{display:grid;gap:${unit(1.5)}}@media (min-width:48rem){.research{grid-template-columns:16rem minmax(0,1fr)}.research-after{grid-template-columns:minmax(0,1fr) 16rem}}`,
    `.research-filters h2{font-size:1.2rem;margin:0 0 ${unit(0.5)}}.filter-group{margin:0 0 ${unit(1.25)}}.filter-group h3{font-size:1rem;margin:0 0 ${unit(0.25)}}.filter-head{display:flex;align-items:center;gap:${unit(0.5)}}.filter-head h3{margin:0}`,
    `.date-bars{list-style:none;margin:${unit(0.5)} 0;padding:0}.date-bars a{display:grid;grid-template-columns:5rem 4rem auto;align-items:center;gap:${unit(0.4)};text-decoration:none}.date-bar{display:block;height:0.75rem;background:${c("link")};border-radius:2px}${bars}`,
    `.date-range{display:flex;flex-wrap:wrap;align-items:center;gap:${unit(0.4)}}.date-range label{margin:0}`,
    `.research-tools{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:${unit(0.75)};margin:0 0 ${unit(0.75)}}.sort-form{display:flex;align-items:center;gap:${unit(0.5)}}.sort-form label{margin:0}`,
    // Positioned, so words only a screen reader gets stay inside it and never widen a phone's page.
    `.research-results{overflow-x:auto;position:relative}.research-table{border-collapse:collapse;width:100%}.research-table th,.research-table td{text-align:left;vertical-align:top;padding:${unit(0.5)};border-bottom:1px solid ${c("border")}}.research-table img{display:block;width:4rem;height:3rem;object-fit:cover}.rt-empty{display:block;width:4rem;height:3rem;background:${c("placeholderBackground")}}.rt-sub{display:block;font-size:0.9rem}.rt-links a{margin-right:${unit(0.5)}}`,
    `.keep-exploring,.no-results{margin:${unit(2)} 0}.keep-exploring h3,.no-results h3{font-size:1rem;margin:${unit(1)} 0 ${unit(0.25)}}.suggestion{font-size:1.15rem}`,
    // The item page's first facts (S-204).
    `.item-top{display:grid;grid-template-columns:minmax(0,1fr);gap:${unit(1.5)};margin-bottom:${unit(1.5)}}.item-top>*{min-width:0}.item-head a,.item-head dd{overflow-wrap:anywhere}@media (min-width:48rem){.item-top.has-picture{grid-template-columns:minmax(0,3fr) minmax(0,2fr);align-items:start}.item-top.picture-last{grid-template-columns:minmax(0,2fr) minmax(0,3fr)}.is-unit .item-top.has-picture{grid-template-columns:minmax(0,1fr)}}`,
    // A collection's or series' page (S-432): its picture centred and large
    // above its title.
    `.is-unit .item-images{justify-items:center}.is-unit figure.zoom{margin-inline:auto}.is-unit .zoom-stage>img.zoom-picture{max-height:75vh;width:auto}.item-story{margin-bottom:${unit(1.5)};max-width:none}`,
    `.item-story .description-facts{grid-template-columns:repeat(auto-fill,minmax(14rem,1fr));gap:${unit(0.75)}}.item-story .description-facts>div{padding:${unit(0.75)};border:1px solid ${c("border")};border-radius:4px;background:${c("surface")}}.item-story .description-facts dd{font-size:1rem;font-weight:400}`,
    `.item-kind{font-size:0.9rem;font-weight:600;letter-spacing:0.03em;color:${c("muted")};margin:0}.item-top h1{margin:${unit(0.25)} 0 ${unit(0.75)}}`,
    `.item-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(10rem,1fr));gap:${unit(0.75)} ${unit(1.25)};margin:0 0 ${unit(1)}}.item-facts div{margin:0}.item-facts dt{font-size:0.85rem;color:${c("muted")};text-transform:uppercase;letter-spacing:0.04em}.item-facts dd{margin:0;font-size:1.2rem;font-weight:600}`,
    `.item-description{font-size:1.15rem}.item-actions{display:inline-flex;flex-wrap:wrap;vertical-align:top;gap:${unit(0.75)};margin:0 ${unit(0.75)} ${unit(1)} 0}.item-actions a{${box};display:inline-block;padding:${unit(0.4)} ${unit(1)};font-weight:600;cursor:pointer}.item-actions a.item-download{background:${c("accent")};border-color:${c("accent")};color:${c("onAccent")}}.item-rights dd{font-size:1rem}`,
    // The few others of its collection (S-1020): two across on a phone, four on a wide screen.
    `.item-more-from .home-cards{grid-template-columns:repeat(2,minmax(0,1fr))}.item-more-from .home-card-title{overflow-wrap:anywhere}@media (min-width:48rem){.item-more-from .home-cards{grid-template-columns:repeat(4,minmax(0,1fr))}}`,
    `.item-folds,.item-fold{min-width:0}.item-fold a,.item-fold dd,.item-fold p{overflow-wrap:anywhere}.item-subjects li{margin:${unit(0.25)} 0}`,
    // The longer parts, folded (T-204j): a line each, under one another.
    `.item-folds{margin-bottom:${unit(1)};border-bottom:1px solid ${c("border")}}.item-fold{border-top:1px solid ${c("border")}}.item-fold>summary{padding:${unit(0.75)} 0;min-height:1.5rem;cursor:pointer;font-weight:600}.item-fold>summary{display:flex;align-items:center;justify-content:space-between;gap:${unit(1)};list-style:none}.item-fold>summary::-webkit-details-marker{display:none}.item-fold>summary h2{margin:0;font-size:1.15rem}.item-fold>summary::after{content:"";flex:none;width:0.5rem;height:0.5rem;margin:0 0.35rem 0.25rem;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg)}.item-fold[open]>summary::after{margin-bottom:-0.25rem;transform:rotate(225deg)}.item-fold-body{padding-bottom:${unit(1)}}.page-texts{border-bottom:1px solid ${c("border")};margin-bottom:${unit(1)}}.item-more>summary{cursor:pointer;font-weight:600;min-height:1.5rem;padding:${unit(0.25)} 0}`,
    // The same parts as tabs (S-2101): one row of names, wrapping when narrow, the open one's words
    // under it. A browser that can't draw a fold's words elsewhere keeps the folds, and so does paper.
    `@media screen{@supports selector(::details-content){.item-folds{display:flex;flex-wrap:wrap;gap:0 ${unit(0.25)};border-bottom:0}.item-folds>.item-fold{display:contents}.item-folds>.item-fold>summary{padding:${unit(0.6)} ${unit(1)};border-bottom:3px solid transparent;color:${c("link")}}.item-folds>.item-fold>summary::after{display:none}.item-folds>.item-fold>summary h2{font-size:1.05rem;color:inherit}.item-folds>.item-fold>summary:hover{border-bottom-color:${c("border")}}.item-folds>.item-fold[open]>summary{color:${c("heading")};border-bottom-color:${c("accent")};cursor:default}.item-folds>.item-fold::details-content{order:1;flex:1 0 100%;min-width:0;max-width:100%;border-top:1px solid ${c("border")};padding-top:${unit(1)}}.item-folds>.item-fold:not([open])::details-content{display:none}}}`,
    // A lesson (T-209d), its printable version, and the Lessons list's choices.
    `.alone .site-header,.alone .site-footer,.alone .site-notice,.alone .skip{display:none}.lesson-activities li{margin-bottom:${unit(1)}}.lesson-activities h3{margin:0 0 ${unit(0.25)}}.lesson-filters{display:flex;flex-wrap:wrap;gap:${unit(0.75)};align-items:flex-end;margin:${unit(1)} 0}.lesson-filters label{font-weight:700}.lesson-filters select{display:block;font:inherit;min-height:2.75rem;max-width:100%;margin-top:${unit(0.25)}}.lesson-list .muted{display:block}.partner-search{display:flex;flex-wrap:wrap;gap:${unit(0.75)};align-items:flex-end;margin:${unit(1)} 0}.partner-search label{flex:1 1 16rem;font-weight:700}.partner-search input[type=search]{display:block;box-sizing:border-box;width:100%;font:inherit;font-weight:400;padding:0 ${unit(0.5)};min-height:2.75rem;margin-top:${unit(0.25)}}.partner-search button{min-height:2.75rem}.partner-list li,.partner-record{padding:${unit(1)} 0}.partner-list h2,.partner-record h3{margin:0 0 ${unit(0.25)}}.partner-list p,.partner-record p{margin:${unit(0.25)} 0}.partner-record{overflow-wrap:anywhere}`,
    "@media print{.lesson-print{display:none}}",
    "@media print{.item-fold::details-content,.item-more::details-content{content-visibility:visible;display:block;height:auto}}",
    `.citation{${box};padding:${unit(0.75)};font-family:inherit;margin:${unit(0.5)} 0}.format-links{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:${unit(0.5)} ${unit(1)}}`,
    ...listsCss(h),
  ];
}

/**
 * The public "People and places", Subjects and Collections pages and the card
 * of a name (S-2900 to S-2930); here, not in a file of its own, for the
 * start-up budget (S-188).
 */
function listsCss(h: CssHelpers): string[] {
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
    // A place with no photo (S-3140): the drawing that fits it, and the words under it.
    `.name-frame-place{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${unit(0.75)};color:${c("muted")}}.name-frame-place img{width:54%;height:auto;object-fit:contain}`,
    ...[0, 1, 2, 3, 4].map(
      (n) =>
        `.spot-x${String(n)}{--spot-x:${String(n * 25)}%}.spot-y${String(n)}{--spot-y:${String(n * 25)}%}`,
    ),
    ":is(.name-frame,.picture-cards) img[class^=spot-]{object-position:var(--spot-x) var(--spot-y)}",
    `.picture-pairs{grid-template-columns:repeat(2,minmax(0,1fr))}.picture-pairs img{height:7.5rem}.name-records .home-cards{grid-template-columns:repeat(2,minmax(0,1fr))}@media (min-width:48rem){.name-records .home-cards{grid-template-columns:repeat(4,minmax(0,1fr))}}`,
    `.name-tell{${box};padding:${unit(1.25)} ${unit(1.5)};margin:${unit(2)} 0;display:flex;flex-wrap:wrap;align-items:center;gap:${unit(1)}}.name-tell div{flex:1 1 18rem}.name-tell h2,.name-tell p{margin:0}.name-tell .button{display:inline-flex;align-items:center;min-height:2.75rem;padding:0 ${unit(1.25)};border-radius:${corner};background:${c("accent")};border:1px solid ${c("accent")};color:${c("onAccent")};font-weight:600;text-decoration:none}`,
    // What a search's words name, by kind (T-218): columns side by side, one under another on a phone.
    `.found-kinds{${box};padding:${unit(1)} ${unit(1.25)};margin:${unit(1)} 0 ${unit(1.5)}}.found-kinds h2{margin:0 0 ${unit(0.5)};font-size:1.25rem}.found-kinds h3{margin:0 0 ${unit(0.25)};font-size:1rem}.found-kinds>div{display:grid;gap:${unit(1.25)} ${unit(2)};grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))}.found-kinds ul{list-style:none;margin:0;padding:0}.found-kinds li{padding:${unit(0.4)} 0;border-bottom:1px solid ${c("border")};overflow-wrap:anywhere}.found-kinds li>a{font-weight:600}.found-kinds small{display:block;font-size:0.9rem;color:${c("muted")}}.found-kinds p{margin:${unit(0.5)} 0 0}.found-kinds .found-decades{display:flex;flex-wrap:wrap;gap:0 ${unit(1.25)}}.found-decades li{border:0}`,
    `.browse-others{list-style:none;margin:${unit(0.5)} 0 ${unit(1)};padding:0;display:flex;flex-wrap:wrap;gap:${unit(0.5)}}.browse-others a{${box};display:flex;align-items:center;min-height:2.75rem;box-sizing:border-box;padding:0 ${unit(1)};font-weight:600}`,
  ];
}
