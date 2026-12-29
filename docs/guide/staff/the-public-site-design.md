# The public site: Design and Site settings

<!-- Written 2026-12-01 (U-011c) from main, where this is "merged, not reviewed" and may still change. NOT on main when this was written, so described as coming or left out: the popup that stays closed once a visitor closes it, with its small cookie (T-088g2), the logo asking before it is taken off and contrast problems shown on their own fields (T-084a2a), a way out when a site's chosen theme can't be read (T-084a2b2), the Society's approved legal wording as a starting point (T-102), forms and public submissions (T-088h). Update when they merge. -->

Each site has a public face: the pages visitors see. People who manage a site, and system managers, change its look in **Design** and who may see it in **Site settings**. **Design** is a link of its own in the sidebar, straight below the site selector, always in view (on a phone, in the Menu); the search at the top of every page finds it too. Site settings is **This site's settings**, under **Settings**. Anyone else has no link, and a person who types the address is told that only the site's managers and system managers can change it. Read [part 2](publishing-review-and-history.md) for what is public.

## Seeing the site

- **View public site** in the sidebar opens the public home page in a new tab. If the site has no public address yet it is greyed out and says so. Visitors, and you in that tab, see only what is public; a private record shows as "not found".
- On the Design page, **View the site with the edit bar** opens the site with a bar for signed-in managers. On one of the site's own pages, **Edit page** in the bar opens that page's editor. The bar is only a shortcut: the admin still checks who you are.
- **When the bar shows:** for a site at a path on the admin's own address (such as `/archives/`), on every page for as long as you are signed in, however you got there; it goes when you sign out. A site with a web address of its own can't tell that you are signed in, so open it from the admin; there the bar has **Hide this bar**.

## Drafts, then publish

Most of Design works on a **draft**. You change things, save, and visitors still see the old site until you **publish**.

- **Drafted** (published together): the theme, colours, fonts and layouts, Menus, Pages, the header, footer and notice, and Fields shown.
- **Each exhibit by itself**: its pages, header, menus and words are its own draft, published from the exhibit, never with the site.
- **Live at once** (no draft): the logo, Pictures, Redirects, Search and sharing, and Site settings.

While a draft exists a bar says "Not published yet: …" and lists the parts. Press **Publish changes** to publish them all, or **Discard changes** (it asks "Throw these changes away?"). If an accessibility check finds problems when you publish, Oculus lists them and offers **Go back and fix them** or **Publish anyway**: a warning, not a block. If the live site changed since your draft began, publishing is refused rather than overwrite it: reload and redo. If two people edit at once you see "Someone else changed this while you had it open…" with **Load their version**. Who published what, and when, is recorded.

The page opens on **Themes**. The tabs are Menus, Pages, Themes, Theme settings, Page templates, Headers and Footers, Redirects, Search and sharing, Pictures, News, Events and Broken links.

## Menus

A **Main menu** (header) and a **Footer menu**, up to 30 links each. Each link has a **Label** (up to 60 characters, plain text) and **Goes to**: the site's home page, one of the site's pages, **a standard page** (such as Browse, News or Contact), a record, a search, or a web address (https only). A link to a record shows only while that record is public on this site, and one to a standard page only while that page is public: a hidden page, or one still a draft, leaves the menu, and so does a heading with nothing left under it. A new site starts with a main menu that holds every standard page. Use Move up, Move down and Remove, then **Save menus**. A main-menu item can also open a drop-down of links: see [the page builder](the-page-builder.md#drop-down-menus).

**Add a secondary menu** makes another menu with a name of its own, by the main menu's rules (drop-downs, and pages that leave it while they are hidden). It shows where you put it: in the header, with **Menu:** and its name under **Headers and Footers**, or on a page, with the page builder's **Menu** element. On a phone, one in the header is inside the Menu button under its own name. **Remove this menu** takes it out everywhere.

## Pages

The site's own pages, such as About us or Visit: as many as you want. The list shows 50 at a time, with **Show more** under it; type in **Find a page** to find one by its title or address, and narrow or sort the list beside it. Only what you change is saved, so two people can work on two pages at once; if someone else saved the same page first, you are told and can load their version. Each has a **Title** and an **Address** (starts with /, then lower-case letters, digits and hyphens, such as /about or /visit/hours; one already used is refused; **/** alone makes the page the site's home page), set here. What a page shows (headings, text, images, links, the catalog blocks such as the search box, item grid and **Collections**, theme blocks, forms and the builder's own widgets) is built in the **page builder**, with columns and a preview for phones and tablets: choose **Open in the page builder** on a saved page, and see [part 10](the-page-builder.md). A new page is a builder page; save the pages once, then open it. **Every image needs a description in words.** A record's image shows only while that record is public. Text is always plain text: markup is refused. One page can hold up to about 500,000 characters; past that you are asked to move some of it to another page.

**Standard pages.** Every site has the same standard pages, listed first. They can be changed but not removed, and in the page builder the elements a page needs show a lock: move them and change their words, but they can't be deleted or hidden.

- **Those Oculus draws** (Browse, Search, Subjects, People, Places, record pages and the like) are listed so you can see them. Eight can be hidden: Exhibits, News, Events, Books, Newspapers, Dictionary, Lessons and Deed of gift. Hiding Exhibits hides only the list; each published exhibit stays at its own address. Choose **Hide**, then **Save pages** and publish. A hidden page answers "Page not found". A link you gave one donor to a deed form still works.
- **Arrange** beside one of them opens its elements: drag the dots or use the arrows, change the wording of those that have some, add a heading, text or links, and take off any without a lock. **Put it back as it was** undoes all of it. Nothing shows until you publish.
- **Your own** (Collections, About, Contact, How to read our records and the three legal pages): one the site doesn't have yet shows as **Draft** with **Start**, which makes it with starter wording.
- **A draft** is left out when you publish and stays here until you untick **This page is still a draft**, or choose **Publish** in the page builder.

A site made before the page builder is moved to it by itself, in the background, looking the same. **Move the whole site to the page builder**, above the list while any page is still to move, does it at once, with the header, footer and saved templates; what each page was is kept under its revisions.

- **Lessons**: tick **This page is a lesson for a class** on any page you added, and give the grades, the subject, the time needed, the goals, the activities in order and up to 12 records. What you build in the page builder shows between the goals and the activities. Once published it is on the site's Lessons page (/lessons), where visitors choose a grade and a subject, and it has a printable version. A record shows only while it is public. A lesson can be one of an exhibit's pages.
- **Global blocks** are a named set of blocks you edit here once and place on any page with the builder's **Global block** widget. One still in use can't be removed.
- **Popup**: choose a global block and a **Popup title**. It appears at the foot of the page with a Close button. For now **it appears every time the page is opened**, so keep it short. A setting that lets it stay closed, with a small cookie and a notice to visitors, is coming.
- **Legal pages**: Privacy notice, Terms of use and Accessibility statement have fixed addresses (/privacy, /terms-of-use, /accessibility). **Add the privacy notice** (and the others) makes the page, as a builder page; **…from the starter wording** fills it with that wording as builder widgets, to finish in the builder; once it is published, every page's footer links it. **Oculus supplies no legal wording yet: write your own, and have your attorney review it.** Don't publish wording nobody has checked.

## Exhibits

An exhibit is a small site within the site: a opening page, other pages in order, and its own header and menu. The footer is always the main site's.

**Exhibits**, in the left menu below Design, has them in four places:

- **On the site**: visitors see these on the Exhibits page. **Move to past** or **Delete** takes one off the site at once, after asking.
- **Drafts**: not on the site, and only your team sees them.
- **Past exhibits**: off the site and kept whole. An exhibit moves here by itself the day after its last day on view (in your organization's time zone), or when you choose **Move to past**. **Look through it** opens it in a new tab as visitors saw it, by a link that works for a day. **Put back on the site** publishes it again; a last day that is over is taken off. An old link to a past exhibit says "This exhibit has closed" and nothing else.
- **Trash**: what you delete waits here for 30 days, with the day it is erased for good, then goes by itself. **Put back** takes it out: to Past exhibits if it had been on the site, else to Drafts. **Delete forever now** asks first and can't be undone. Its photos and records stay in the archive. An exhibit the site's menus or another page still link to isn't erased until you take the link out. To anyone with a link, one in the Trash is a page that isn't there.

- **Several at once**: tick the exhibits, or **Select all**, and the choices for that list appear above it: move to past, delete, put back, or delete forever now. Oculus names them and asks before anything changes for visitors or is erased. One that can't be done stays ticked, with why. **Empty the Trash** erases everything in the Trash after asking, two exhibits that only link to each other included; one that something else on the site still links to stays.
- **Create exhibit**, at the top right, asks for five things, one step at a time, with an example beside each: its **name** (and a sentence and a picture for its card), its **opening page** at `/exhibits/<its name>`, how the **first story page** starts, the **header**, and the **dates** it is on view. Once it has a name it is saved as you go; **Save and finish later** puts it in Drafts, and **Keep building** there opens the step you left. The opening page has an introduction and a list of the exhibit's pages that fills itself in; both always stay on it, and can be moved and reworded. The first story page starts as **plain words**, a **photo story**, a **timeline**, a **map tour** or **one thing up close**, each with places to fill in. They are ordinary elements: reword, move or take off any of them. What is still in [square brackets] is for you to write, and would show to visitors; a picture or map with nothing chosen doesn't. The header starts as a plain color, with no picture until you choose one: the archive's own pictures show there only while their record is public. What you have already written in the page builder is never replaced by a step you go back to. To use a page you already have as its opening page, open the opening page in the page builder and choose **Swap in a page you already made**.
- **Saving by itself**: the steps, the **Overview**, and the page builder on an exhibit's pages and header save a moment after your last change and say when, such as "Saved by itself, 8:02 PM". Only the draft is saved so: visitors see nothing of it until you **Publish**. The other tabs have a **Save** button.
- **Overview**: its name, its description, and the days it is on view, chosen on a calendar; with no days it is always on view. Oculus never puts an exhibit in the site's main menu: visitors find each one on the Exhibits page. To give one its own link there, use **Go to the main menu editor**.
- **Pages**: add a new page or put in one the site has, and put them in order. Each page's address is under the opening page's; old addresses keep working. Every page you add gets a link in the exhibit's menu. A page taken out stays on the site unless you tick **Delete the page too**.
- **Header** and **Menus**: work as the site's do. The exhibit's menu and the link back to the main site can be moved, and the link's words changed, but neither can be taken out. An older exhibit is shown with the site's header until you choose **Give it its own header and menu**.
- **Colours and fonts**: an exhibit has the site's until you change one here. Only what you change is the exhibit's own; the rest follows the site. Saving refuses colours that can't be read, as the site's theme does, and marks them. If a later theme of the site makes them unreadable, the exhibit has the site's look until you change them. The footer keeps the site's look.
- **Card**: what people click to open the exhibit. Choose a photo, or up to six that fade from one to the next, a name, a brief text, the link's words, and a style: photo on top or side by side, with a dark or light ground for the words, or a museum label. The words are never over the photo. Anything left empty follows the exhibit: its title, its summary and the first picture on its opening page. To show it, add the **Exhibit Card** element to a page in the page builder: every exhibit on view, new ones too, or only those you choose. Several fade from one to the next, and visitors can pause them.
- **Touch screen in the museum** (on Overview): the exhibit's address with `/touch` on the end, such as `/exhibits/railroads/touch`, shows the same published pages for a tablet beside the objects: large buttons, no links that leave the exhibit, no forms, and an item opens there too. When nobody has touched it for the time you choose (2 minutes unless you change it) it asks "Are you still there?", then goes back to the start. Videos from YouTube or Vimeo and maps are left out, because they load from other websites. Both the end of the address and the whole link have a **Copy** button. **Lock the tablet yourself**, since a website can't: on an iPad, Settings › Accessibility › Guided Access; on Android, Settings › Security › App pinning (or Screen pinning), or a kiosk app set to allow only addresses that start with the exhibit's touch address. Everything the exhibit needs is under that address. Turn off the tablet's sleep, and keep it plugged in.
- **Signs and display cases** (on Overview): a QR code for the exhibit and each of its pages. Print one, or all on one sheet with lines to cut along, or save one as a picture for a sign maker. A code opens the regular page, keeps working when the page's address changes, and opens nothing until the exhibit is published. **Statistics** counts its scans under the most scanned labels.
- **Publish**: publishes only this exhibit. Until then visitors see "page not found" at its addresses, and no link to it anywhere. **Take it down** hides it again and keeps it here as a draft. **Move to the Trash**, on one that isn't on the site, deletes it.
- **Publish on a set date** (under Publish, for an exhibit and for the site's own changes): choose the day and time on your organization's clocks and **Set the date**. Every check runs then, as if you published, so anything wrong is said while you are there. When the time comes Oculus publishes by itself, within a few minutes (on shared hosting, at the background job's next run), and the bell says so. If the draft was changed after you set the date, by you or anyone else, it isn't published unseen: the bell says so at once, and **Keep the date with the changes** sets it again. If it can't be published when the time comes, the bell and this screen say why. Publishing by hand, taking down or discarding the changes takes the date away.
- **Private preview link** (on Publish): lets the board or a colleague see the exhibit before it is public, without signing in. Choose how long it works (7, 14 or 30 days) and **Make the link**, then copy it at once, since Oculus doesn't keep it. Whoever has the link sees the exhibit as its draft is at that moment. Items that aren't public, pages still marked as drafts, and the site's other drafts never show in it. Its forms can't be sent, search engines are told to keep out, and visits aren't counted in Statistics. An exhibit has one link at a time: making another, or **Turn it off**, ends the one before. On a site with a password, the password is asked for first.
- **The Exhibits page**, at `/exhibits`, lists every exhibit on view by itself. It can be hidden in **Design**, then **Pages**. A new site has it in the menu under Explore; an older site can add it as a standard page in **Menus**. It shows the exhibits as cards, or as an A to Z list, and visitors can search them.
- **What readers get on an exhibit's pages, by itself**: a picture and the words beside it stand together in a light box, unless you gave that section a background of its own. A picture opens full screen, with zoom. A link to a record shows a small card first (its picture, title and an **Open the page** button), and opens in a new tab.
- **Names in the text**: the first time a page names a person, group or place that has a public record, the name becomes a link to it. The name must be written as in the record, given name first, and belong to only one record. **Link names to their records**, on **Overview**, turns this off for an exhibit; you can also link any words yourself in the page builder.
- **Letting someone edit one exhibit and nothing else**: on its **Who can edit** tab, choose a person and **Let them edit it**. They need an account (a system manager invites them under People; no role is needed). They see that exhibit's pages, header and menus, and nothing else of the site: no records, settings, people or other drafts. They can use records visitors can already see, on this site or on your other open sites. They can **Copy** the exhibit's pages, but not the exhibit: a copy is marked as a draft until they send it for review from the page builder. The exhibit's **Overview** and their bell tell them of items that went; one they have no right to open is listed as "An item", without its title.
- **Its review**: that person chooses **Send it for review**, with a note if they like, and it shows in your notifications. On its **Publish** tab, publish it, or **Send it back** saying what to change.
- **Items that go**: unpublishing or deleting a record that is on a page or in an exhibit first says where. If you go on, the public page leaves it out by itself, and everyone who edits the exhibit has a notice in the bell. The exhibit's **Overview** lists each item and the page it was on, until it is taken out, replaced or published again.
- **Items from your other sites**: a page of an exhibit can also show an item that is public on another of your organization's sites. The picture picker and the link box in the page builder offer them, with the site's name. The page says which site each is from and links to it there. If the item stops being public on its own site, or that site is closed to visitors, it leaves the exhibit by itself. Lists of a collection's contents, maps and files only work with this site's own records.
- **Places through the years**: a place's page shows its dates, a map, its photos with the oldest first, the people and exhibits they lead to, and what is nearby. The Places page has **Map by year**: visitors choose a year and see which places stood then. Both come from the place's own record: **Opened**, **Closed**, **Moved**, **What became of it** and how sure its position is. A place with no closing date counts as there only when it is marked as still standing; one with no dates is listed apart.
- **Old maps over today's**: a scanned old map can be laid over today's map, with a control to fade between the two. On the scan's page in Oculus, under **Files**, open **Old map over today's** and follow its steps: match spots on both maps in the Allmaps Editor (a free website, no account), then paste or upload the Georeference Annotation it gives. Oculus says how large an area the map covers and how well the points fit. Visitors see nothing until you press **Show to visitors**; then the item's page links to it and the Places page has **Old maps**. The scan must be published, and no larger than 50 million dots (about 8,000 by 6,000). Turning or cropping the scan afterwards takes the old map away until it is lined up again.
- **Seen in**: an item's public page lists by itself, on a **Seen in** tab beside its other details, the published exhibits that use it or one of its scans, on this site and your other open ones. Under **Design**, **Pages**, the item page's **Arrange** can move it, reword it or leave it out.
- **Copy** in the list makes a whole new exhibit from one: its header, menus and pages, at new addresses ending in `-copy`, with the links between its pages pointing at the copies. It opens for you to change, and visitors see nothing of it until you publish it. **Copy** beside one page, here or in **Design**, **Pages**, copies just that page and marks it as a draft, which publishing leaves out: under **Design**, **Pages**, choose **Edit** beside it and clear the draft mark when it is ready. Global blocks are shared with the copy, not copied.
- **Delete, but keep its pages**: clear the tick by **Its pages go too** as you delete one, and its pages become pages of the site. The exhibit itself doesn't go to the Trash then; one that visitors can see stays up until you publish that, under **Coming off the site**.

## Themes and Theme settings

**Themes** shows the installed themes as cards. **Use <name>** saves it to the draft; your own colours and fonts are kept. All twenty designed themes come installed, Reading Room first. Reading Room is the default: a site that hasn't chosen a theme is drawn with it.

**Theme settings** (choose a theme first) changes the colours and fonts. Leave a colour empty to use the theme's; write one as # and six digits, such as #1d4f73. **Save colours and fonts** checks contrast. Text must stay readable (WCAG 2.2 AA): **a pair that is too low is refused and nothing is saved**, with a message like `"text" (#aaaaaa) on "page" (#ffffff) has a contrast of 2.32:1; it needs at least 4.5:1…` (the names are the colour roles, such as Body text on Page background). A pair that only just passes is saved and listed as a warning.

**Logo** (live at once): a PNG, JPEG or WebP, up to 2 MB, with a description in words (required). **Save logo**; later **Change description** or **Take the logo off** (it acts immediately; the site's name shows instead). A new logo is virus-scanned and isn't shown until it passes.

## Page templates

**Page templates** chooses the layout for each kind of page (an item's page, a collection's, a finding aid, search results, a person's or place's page), from the choices the theme allows. **Fields shown** lets you turn off a public field on this site's public pages. It can only hide: it never reveals a staff-only field, and the rights statement is always shown.

An item's page has its picture with the title, description, main facts and the **Cite this** button beside it, and **Tell us more about it** when the site takes messages about its items. Everything longer (its other details, subjects, rights, citations, technical details with the files to download, and the text of its pages) is a line that opens when pressed. A theme changes how the page looks, not what is on it.

## Headers and Footers

One header and one footer for the whole site, each with up to 10 blocks of headings, text and links. The **Notice** is a dated bar above the header on every page: **Notice text** (up to 300 characters, plain text), **Starts** and **Ends** (in your computer's time zone; the end must be after the start). Leave them empty for no notice.

**Header picture** is the band at the top of every page: the **falling icons** (what a site has until you change it), one of the site's **pictures** from Pictures or a picture from the archive (seen only while its record is public), a **plain color** of the theme, or **nothing**. Set its height for a computer and for a phone, how wide it is, and whether it is above, behind or below the menu.

**The home page has its own header** (an exhibit's says "the opening page"): tick it to choose another header picture for that page alone, such as a tall one there and none elsewhere. The menu and the header's other parts are the same on every page.

**The menu stays in view**: the part of the header with the menu stays at the top of the screen as visitors scroll; on a phone, that is the Menu button. It never covers what someone is reaching with the keyboard, and on a very low window it scrolls away to leave room to read. New sites start with it on; on a site from before, tick it yourself.

**Move, add or take out what is in the header** lists the header's elements. Drag the dots, press the arrow keys on them, or use the up and down buttons. The main menu has a lock: it can go anywhere in the header, but it always stays. The logo, site name, search box, text, buttons and secondary menus can be added and taken out.

**More for a header, in the page builder**: a header can also hold pictures, slides, a picture carousel, logos, icons, picture and icon boxes, a call to action, opening hours, a notice bar, a two-tone heading and words on a curve. Forms, galleries and lists from the collections go on pages. For **Slides**, **Turn the slides by themselves** moves them on every few seconds, with a Pause button; they stay still for visitors who asked their device for less motion. In a header, words over a slide's picture stand on that slide's background color, so they can be read.

**Earlier versions of this header and its menus**, at the bottom, has every version visitors have seen, with who published it and when. None is ever thrown away. **Bring back as a draft** puts one in the draft in place of the header and menus there now; the footer stays, and nothing changes for visitors until you publish. If a page, record or picture it used is gone from the site, that link or picture is left out and Oculus says how many were. An exhibit's Header has its own.

The header and footer can also be built in the page builder, with the logo, menus and a search box: see [part 10](the-page-builder.md#opening-it).

## Redirects

When someone follows an old link, such as one from your old archive, and no page is there, Oculus can send them on. Give the **Old link** (a path, or paste the whole old address) and the **New address** (a path on this site, never another website). Live at once. Remove one and old links show "Page not found" again.

## Search and sharing

Live at once. **Search engines**: let them list the site, or ask them not to. **Asking is not hiding**: anyone with the address can still open the site (change public access to hide it). **Description**: one plain line (up to 300 characters) shown when the site is listed or shared.

## Broken links

Once a week Oculus tries every link on the published pages, menus, header and footer, a few at a time in the background, and lists those that don't work: the link, where it is, what is wrong, and a way to fix it. A web address is listed only after it fails twice, a day or more apart. A link to a record or page visitors can't open is listed too; they aren't shown it. A site that answers but turns programs away counts as working. **Check again** asks for a check at the next background run.

## Pictures

Every picture the site has, in one place: its own (PNG, JPEG or WebP, up to 5 MB each and 1,000 a site, virus-scanned like other files) and those of the archive that its pages show. **Find a picture** looks through their names, sources and the pages they are on. On the left are **From the archive**, **Not used anywhere**, **Needs a source** when there are some, and your **folders**. A folder is only for finding: it changes no address and hides nothing.

**Add pictures** takes as many as you like at once, dropped in or chosen, from the archive, or from a web address. Each one asks where it came from. You can answer later; until someone says it may be shown, it is on no live page.

Choose a picture to see where it is used and where it came from, and to rename it, move it to a folder, **Turn, crop**, **Replace** (everywhere it is used, at the same address), **Copy link** or **Delete**, which says first where it is used. A picture of the archive is turned and replaced on its own record; here it can only be filed, or taken out of the list. All of it is live at once.

## Site settings: who can see the public site

**Public access** has three choices, live at once:

- **Open**: anyone.
- **Password**: visitors enter the site's password first. A system manager sets it in System settings under Sites. Without one, visitors find the site closed.
- **Restricted**: closed to the public; every page says so and names nothing.

Changing it asks for your password again if you signed in more than ten minutes ago, and is kept in the audit trail.

**Footer: "Powered by Oculus".** Every public page's footer ends with a small line, "Powered by Oculus", linking to the Oculus project on GitHub. It is on for every site until you untick **Show 'Powered by Oculus' in the footer** and choose **Save footer**. It is live at once, needs no password again, and is kept in the audit trail. Visitors' browsers fetch nothing from GitHub unless they follow the link. The wording is fixed; the online deed form shows it in the form's language.

## Site settings: rights choices

**Rights choices** lists every rights statement and license Oculus accepts, with what each means. Untick the ones your site never uses (for example the EU-only *Orphan Work* statement) and save: from then on the record editor offers only the ticked ones. At least one must stay ticked. Hiding one changes no record: a record that already has it keeps it, and its editor still shows it. The change is live at once and appears in the audit trail.

## What never goes public

Drafts never reach visitors. Public pages are plain HTML with no scripts. Staff-only fields, deed and donor details, loans and unpublished records never appear. A record in a menu or on a page shows only while it is public on this site.
