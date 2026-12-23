/**
 * Blueprint's share links, pictures in a device or a frame they move in, and
 * anchors (T-200b3), with no script.
 */
import { text } from "./css.js";
import { entries } from "./draw-content.js";
import {
  attributes,
  escapeText,
  iconSvg,
  linkAttributes,
  newTab,
  oneOf,
  pictureTag,
  spotId,
  spotName,
  yes,
  type Draw,
} from "./draw-parts.js";

/** Each network's icon and the address that shares a page there: opened only when pressed. */
const SHARES: Readonly<
  Record<string, readonly [name: string, icon: string, to: (url: string, title: string) => string]>
> = {
  facebook: [
    "Facebook",
    "facebook",
    (url) => `https://www.facebook.com/sharer/sharer.php?u=${url}`,
  ],
  x: ["X", "x-social", (url, title) => `https://x.com/intent/post?url=${url}&text=${title}`],
  linkedin: [
    "LinkedIn",
    "linkedin",
    (url) => `https://www.linkedin.com/sharing/share-offsite/?url=${url}`,
  ],
  pinterest: [
    "Pinterest",
    "pinterest",
    (url, title) => `https://pinterest.com/pin/create/button/?url=${url}&description=${title}`,
  ],
  reddit: [
    "Reddit",
    "reddit",
    (url, title) => `https://www.reddit.com/submit?url=${url}&title=${title}`,
  ],
  threads: [
    "Threads",
    "threads",
    (url, title) => `https://www.threads.net/intent/post?text=${title}%20${url}`,
  ],
  tumblr: [
    "Tumblr",
    "tumblr",
    (url, title) => `https://www.tumblr.com/widgets/share/tool?canonicalUrl=${url}&title=${title}`,
  ],
  telegram: [
    "Telegram",
    "telegram",
    (url, title) => `https://t.me/share/url?url=${url}&text=${title}`,
  ],
  whatsapp: [
    "WhatsApp",
    "whatsapp",
    (url, title) => `https://api.whatsapp.com/send?text=${title}%20${url}`,
  ],
  email: ["", "mail", (url, title) => `mailto:?subject=${title}&body=${title}%0A%0A${url}`],
};

const withClass = (picture: string, className: string): string =>
  picture.replace("<img", `<img class="${className}"`);

export const SHOWN_DRAWS: Readonly<Record<string, Draw>> = {
  "share-buttons"(s, site) {
    const page =
      site.page ?? (site.editor ? { url: "https://example.org/", title: "" } : undefined);
    if (!page) return "";
    const url = encodeURIComponent(page.url);
    const title = encodeURIComponent(page.title);
    const view = oneOf(s.view, ["icon_text", "icon", "text"], "icon_text");
    const hover = text(s.hover_animation);
    const items = entries(s.networks)
      .map((item) => {
        const network = text(item.network);
        const share = Object.hasOwn(SHARES, network) ? SHARES[network] : undefined;
        if (!share) return "";
        const mail = network === "email";
        const label = text(item.label).trim() || (mail ? site.words.email : share[0]);
        const said = mail ? label : site.words.shareOn(label);
        // What is read out begins with the words shown (WCAG 2.5.3 asks that they be in it).
        const own = {
          class: `bpb-share__btn bpb-share__btn--${network}${hover ? ` bpb-hover-${hover}` : ""}`,
          href: share[2](url, title),
          ...(mail ? {} : { target: "_blank", rel: "noopener noreferrer nofollow" }),
          "aria-label":
            mail && view !== "icon"
              ? undefined
              : `${said}${mail ? "" : ` ${site.words.newTab}`}`.trim(),
        };
        const icon =
          view === "text"
            ? ""
            : `<span class="bpb-share__icon">${iconSvg(share[1]) || iconSvg("link")}</span>`;
        const words =
          view === "icon" ? "" : `<span class="bpb-share__label">${escapeText(label)}</span>`;
        return `<li class="bpb-share__item bpb-item-${text(item._id)}"><a${attributes(own)}>${icon}${words}</a></li>`;
      })
      .join("");
    if (!items) return "";
    return `<div class="bpb-share bpb-share--${oneOf(s.skin, ["gradient", "flat", "minimal", "framed", "boxed"], "gradient")} bpb-share--${oneOf(s.shape, ["square", "rounded", "circle"], "rounded")} bpb-share--view-${view} bpb-share--${s.color_source === "custom" ? "custom" : "official"}"><ul class="bpb-share__list">${items}</ul></div>`;
  },

  "device-mockup"(s, site) {
    const said = text(s.alt).trim();
    const picture = pictureTag(s.image, site, said || undefined);
    if (!picture) return "";
    const device = oneOf(s.device, ["phone", "tablet", "laptop", "desktop"], "phone");
    const turned = (device === "phone" || device === "tablet") && s.orientation === "landscape";
    const scroll = oneOf(s.scroll, ["hover", "manual", "fit"], "");
    const byHand = scroll === "manual";
    const inside = withClass(picture, "bpb-device__media");
    const screen = `<div${attributes({
      class: "bpb-device__screen",
      ...(byHand
        ? { tabindex: "0", role: "region", "aria-label": said || site.words.picture }
        : {}),
    })}>${inside}</div>`;
    const link = byHand ? undefined : linkAttributes(s.link, site);
    const named = !picture.includes(' alt=""');
    const whole = link
      ? `<a${attributes({ class: "bpb-device__link", "aria-label": named ? undefined : `${site.words.link}${link.target ? ` ${site.words.newTab}` : ""}`, ...link })}>${screen}${named ? newTab(link, site) : ""}</a>`
      : screen;
    const under =
      device === "laptop"
        ? '<div class="bpb-device__base" aria-hidden="true"></div>'
        : device === "desktop"
          ? '<div class="bpb-device__stand" aria-hidden="true"></div>'
          : "";
    return (
      `<div class="bpb-device-wrap"><div class="bpb-device bpb-device--${device} ${turned ? "bpb-device--landscape" : "bpb-device--portrait"}${scroll ? ` bpb-device--scroll-${scroll}` : ""}${yes(s, "hover_lift") ? " bpb-device--lift" : ""}"><div class="bpb-device__body">` +
      (device === "phone" && yes(s, "notch")
        ? '<span class="bpb-device__notch" aria-hidden="true"></span>'
        : "") +
      `${whole}</div>${under}</div></div>`
    );
  },

  "scrolling-image"(s, site) {
    const said = text(s.alt).trim();
    const picture = pictureTag(s.image, site, said || undefined);
    if (!picture) return "";
    const way = oneOf(s.direction, ["up", "down", "left", "right"], "up");
    const across = way === "left" || way === "right";
    const trigger = oneOf(s.trigger, ["hover", "scroll", "manual"], "hover");
    const link = trigger === "manual" ? undefined : linkAttributes(s.link, site);
    const named = !picture.includes(' alt=""');
    const tag = link ? "a" : "div";
    const frame = attributes({
      class: "bpb-scrollimg__frame",
      ...(link
        ? {
            ...link,
            "aria-label": named
              ? undefined
              : `${site.words.link}${link.target ? ` ${site.words.newTab}` : ""}`,
          }
        : trigger === "scroll"
          ? {}
          : { tabindex: "0", role: "region", "aria-label": said || site.words.picture }),
    });
    const badge = text(s.badge).trim();
    const caption = text(s.caption).trim();
    return (
      `<figure class="bpb-scrollimg bpb-scrollimg--${trigger} bpb-scrollimg--${way} bpb-scrollimg--axis-${across ? "x" : "y"}"><${tag}${frame}>${withClass(picture, "bpb-scrollimg__img")}` +
      (trigger === "hover" && badge
        ? `<span class="bpb-scrollimg__badge" aria-hidden="true">${iconSvg(across ? "arrows-h" : "arrow-down")}${escapeText(badge)}</span>`
        : "") +
      `${link && named ? newTab(link, site) : ""}</${tag}>${caption ? `<figcaption class="bpb-scrollimg__caption">${escapeText(caption)}</figcaption>` : ""}</figure>`
    );
  },

  "menu-anchor"(s, site) {
    const name = spotName(text(s.anchor));
    if (!name) return "";
    const shown = site.editor ? `<div class="bpb-anchor-placeholder">#${name}</div>` : "";
    return `<div class="bpb-menu-anchor" id="${spotId(name)}"></div>${shown}`;
  },
};
