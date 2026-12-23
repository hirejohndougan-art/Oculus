/**
 * The page builder's own words in English (T-131g to T-131r): loaded with
 * the builder (its own chunk in the admin, `@oculus/core/builder-words`),
 * not with every screen, so the admin's first download stays small (D-515).
 * The few builder words other screens show stay in en.ts.
 */
import type { MessageCatalog } from "../messages.js";

export const EN_BUILDER: MessageCatalog = Object.freeze({
  "builder.title": "Page builder",
  "builder.back_to_pages": "Back to Pages",
  "builder.not_allowed": "Only this site's managers and system managers can build its pages.",
  "builder.page_gone": "This page isn't there any more: it may have been removed.",
  "builder.richtext.nested_link": "A link can't hold another link.",
  "builder.richtext.link_where":
    "A link is [words](where): its words, then where it goes in brackets.",
  "builder.richtext.link_unknown":
    "“{target}” isn't somewhere a link can go: / , /address of one of the site's pages, https://…, record:<ID> or search:<words>.",
  "builder.richtext.link_words": "A link needs words to read.",
  "builder.richtext.unclosed": "A * or ** isn't closed.",
  "builder.richtext.empty": "Write something to show.",
  "builder.hf.title_header": "The site's header",
  "builder.hf.title_footer": "The site's footer",
  // Blueprint's editor (T-199c): what Oculus answers it with.
  "builder.bp.page": "Page",
  "builder.bp.pages": "pages",
  "builder.bp.cat.layout": "Layout",
  "builder.bp.cat.basic": "Basic",
  "builder.bp.cat.general": "General",
  "builder.bp.cat.content": "Content",
  "builder.bp.cat.site": "Site",
  "builder.bp.cat.marketing": "Promotion",
  "builder.bp.font.heading": "Headings",
  "builder.bp.font.body": "Body text",
  "builder.bp.font.mono": "Fixed width",
  "builder.bp.own_placeholder": "Shows your site's own records here on the public page.",
  "builder.bp.new_tab": "(opens in a new tab)",
  "builder.bp.search": "Search",
  "builder.bp.link": "Link",
  "builder.bp.add_buttons": "Add a button",
  "builder.bp.finished": "Finished:",
  "builder.bp.current_step": "Current step:",
  "builder.bp.rated": "Rated {rating} out of {most}",
  "builder.bp.on_network": "{name} on {network}",
  "builder.bp.email": "Email",
  "builder.bp.phone": "Phone",
  "builder.bp.website": "Website",
  "builder.bp.original_price": "Original price:",
  "builder.bp.sale_price": "Sale price:",
  "builder.bp.not_included": "(not included)",
  "builder.bp.changed_elsewhere": "Someone else saved this page after you opened it.",
  "builder.bp.also_published":
    "Publishing also puts other saved changes on the site, because pages are published together:",
  "builder.bp.not_published": "Not published yet.",
  "builder.bp.bad_link":
    "The link \"{typed}\" doesn't go anywhere. Use a web address, one of this site's pages, or pick a record.",
  "builder.bp.more_problems": "{message} (and {count} more)",
  "builder.bp.template_gone": "That template isn't there any more.",
  "builder.bp.not_here": "Oculus's page builder doesn't have this.",
  "builder.bp.no_public_address": "This site has no public address yet, so it can't be opened.",
  "builder.bp.outside_theme":
    "Uses a color or font that isn't the theme's. With the ADA lock on, choose one of the theme's before publishing.",
  "builder.bp.pick.site": "This site's pictures",
  "builder.bp.pick.none": "None yet. Add one below.",
  "builder.bp.pick.new": "Add a new picture",
  "builder.bp.pick.file": "Picture file (PNG, JPEG or WebP)",
  "builder.bp.pick.shows": "What the picture shows, in a few words",
  "builder.bp.pick.add": "Add and use it",
  "builder.bp.pick.record": "Use a record's picture",
  "builder.bp.pick.record_label": "Record",
  "builder.bp.pick.use_record": "Use this record's picture",
  "builder.bp.pick.no_picture": "That record has no picture to show.",
  "builder.bp.pick.cancel": "Cancel",
});
