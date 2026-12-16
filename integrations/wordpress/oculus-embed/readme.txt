=== Oculus Collection Embed ===
Contributors: oculus
Tags: museum, archive, collection, embed
Requires at least: 6.1
Requires PHP: 7.4
Stable tag: 0.1.0
License: MIT
License URI: https://opensource.org/license/mit

Shows an Oculus collection's search, newest records, one collection or one item on a WordPress site.

== Description ==

Oculus is an open-source collections system for museums, archives and historical societies. This plugin shows what an Oculus public site already shows the public, inside your WordPress pages, in a frame from that site. WordPress fetches nothing; your visitors' browsers load the frame after the page.

1. On the Oculus site, open Design, then Search and sharing, and list this WordPress site's address under "Show on other websites". Oculus shows its embed pages only to the websites listed there.
2. In WordPress, open Settings, then Oculus Collection, and give the Oculus site's https address.
3. Add the "Oculus collection" block, or a shortcode:

* `[oculus_embed show="search"]` a search box and results
* `[oculus_embed show="browse"]` the newest records
* `[oculus_embed show="set" collection="Harbour papers"]` one collection
* `[oculus_embed show="item" item="<the record's ID>"]` one item

Optional: `height="800"` (200 to 2000 pixels), `title="…"` (what screen readers announce for the frame), `site="https://…"` (another Oculus site than the one in Settings).

Every record opens on the Oculus site in a new tab. The frame runs no script and uses the Oculus site's own colours and fonts.

Page builders: put the shortcode in the builder's shortcode or HTML widget.
