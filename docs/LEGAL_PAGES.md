# Legal pages: starter wording

**Approved as written (John, 2026-11-30 22:15 CT: his attorney approved this draft). Offered in the Pages tab since T-102 (D-213).** This file was the draft T-088d2 asked for. The admin offers sections 2 to 4 word for word (`packages/admin/src/sitedesign/legal-starters.ts`, checked against this file by its test) as a starting point when a site manager adds a legal page; the "Include only if" paragraphs go in only for the features the editor ticks, and publishing refuses a legal page that still holds a starter `[placeholder]`. A change to the wording in sections 2 to 4 needs John's approval (and his attorney's) again, and must change that file in the same commit.

> **Not legal advice.** This wording was written for Oculus from what the software does and from common practice at archives, libraries and museums (section 7 names the sources and says how far they were checked). It was not written by a lawyer. Which laws apply depends on where the organization is, who visits its site and what it collects. Every organization should have its own attorney read its pages before publishing them.

## 1. How the wording is meant to be used

- A site has three legal pages at fixed addresses (D-170): `/privacy` (Privacy notice), `/terms-of-use` (Terms of use) and `/accessibility` (Accessibility statement). Each is an ordinary site page the site's managers edit and publish.
- The Pages tab offers "Add the … from the starter wording" when a manager adds a legal page (T-102, D-213). The page starts in the design's **draft** filled with the text below, and is published only when a person publishes it.
- Words in `[square brackets]` are for the organization to fill in. The page must not be publishable while any remain; the later task should check that.
- Paragraphs marked **Include only if** describe one feature. A site that doesn't use the feature leaves the paragraph out; a site that turns the feature on later must add it. The later task should pick these from the site's settings where it can, and say plainly in the editor which ones it picked.
- The wording describes what Oculus does **today**. A change to what the public sites collect, store or send must update this file in the same change (the list in section 5 says what the wording relies on).

## 2. Privacy notice (draft)

**Privacy notice**

*Last updated: [date]*

This notice explains what [organization name] ("we") collects when you visit [site name] at [site address], and what we do with it. We are a [kind of organization, for example "nonprofit historical society"] in [city, state or country].

**The short version**

- You can read and search this site without an account and without telling us who you are.
- This site does not use advertising, analytics services or tracking cookies, and we don't sell or rent information about visitors.
- We only learn who you are if you tell us, for example by sending us a form.

**What our server records when you visit**

Like every website, our server receives your device's internet address (IP address), the page you asked for, and the time. We use the address for a short time to keep the site working, for example to slow down a visitor or program that sends too many requests. The server's log records the pages requested and when. [Organizations that keep web server or proxy logs with addresses: say so here, and for how long, for example "Our hosting company also keeps access logs that include addresses for [number] days."]

**Cookies**

This site sets no cookies when you simply read it.

- **Include only if the site uses a visitor password:** If a page or the whole site is protected by a password and you enter it, we set one cookie so you don't have to enter it again on every page. It holds a random code, nothing about you, and ends after 7 days or when the password changes.
- **Include only if the site uses popups shown once:** If you close an announcement box on this site, we set one small cookie that remembers it was closed, so it isn't shown to you again. It holds nothing about you and is not used for anything else.

We don't use cookies for advertising or to follow you between websites.

**Include only if a page shows a map:** **Maps.** Some pages show a map. The map's picture tiles are loaded by your browser directly from [map provider, for example "the OpenStreetMap Foundation"], so that provider receives your internet address and the address of our site, as any website you visit would. Its own privacy policy explains what it does with that: [link to the provider's privacy policy]. Pages without a map contact no one but us.

**Include only if the site has a contact, research request or donation offer form, or takes messages about its items ("Do you know more about this item? · Report a problem", T-196, on every public item page; added for T-196c5 without changing the wording):** **Forms you send us.** When you send us a form we receive what you typed: your name, your email address, your phone number if you gave one, and your message. We use it to answer you and to do what you asked. Our staff who handle enquiries can read it. We keep it for [how long, for example "two years after our last contact with you"] and then delete it, unless it becomes part of a donation's records (see below). To limit spam we also check how quickly a form was filled in and how many forms came from one internet address.

**Include only if the site offers the online deed of gift form:** **Donations and deeds of gift.** If you offer or give materials to us and fill in our deed of gift form, we keep the form you signed: your name and contact details, what you gave, the choices you made about rights and access, your signature, and the date, time and internet address it was signed from. A deed of gift is a legal record of who gave us what, so we keep it permanently as part of our collection's records. Only staff who work with donors can read it. We never publish a donor's contact details. We publish a donor's name as a credit line only as the deed says.

**What is in the collections**

The records, photographs and documents on this site are historical materials. Some name or show people, including people who may still be living. If something here about you or your family concerns you, please write to us at [contact email]. We will look at each request, and we can restrict or take down material where that is the right thing to do. [Organizations with a written takedown policy: link to it here.]

**Who we share information with**

We don't sell information about visitors. We share it only with companies that run services for us, such as [hosting company] which hosts this site [and email provider, which delivers our email], and only so they can provide that service; or when the law requires us to.

**Your choices and rights**

You can ask us what information we hold about you, ask us to correct it, or ask us to delete it. We will do so unless we need to keep it, for example a signed deed of gift. Depending on where you live, the law may give you further rights. [Attorney: add the rights that apply, for example under state privacy laws or the GDPR, and how to complain to a regulator where one exists.] To make a request, write to us at the address below.

**Children**

This site is for general audiences. We don't knowingly collect personal information from children under 13 through this site. [Attorney: confirm against how the organization works with schools and families.]

**Changes to this notice**

If we change this notice we will post the new version here and change the date at the top.

**Contact**

[Organization name], [postal address]. Email: [contact email]. Phone: [phone].

## 3. Terms of use (draft)

**Terms of use**

*Last updated: [date]*

[Site name] is published by [organization name] to share its collections with researchers, students and the public. By using this site you agree to these terms.

**Using the site**

You are welcome to read, search and link to this site for research, teaching, private study and enjoyment. Please don't try to break into the site, get around a password, overload it with automated requests, or use it to harm anyone. We may limit or block access that does.

**Copyright and reuse**

- **The collection materials.** Each item's page says what we know about its rights, usually with a rights statement or license. That statement, not this page, tells you what you may do with the item. Where it says the item is in the public domain or under an open license, you may reuse it as that statement allows. Where it says the item is in copyright or its status isn't known, you need the rights holder's permission to do more than the law's exceptions (such as fair use in the United States) allow. We often don't own the copyright in the materials we care for and can't give that permission ourselves.
- **Our descriptions.** [Choose one and delete the other:] The catalog descriptions on this site are released under [license, for example "CC0 1.0"]. / The catalog descriptions on this site are © [organization name]; you may quote them with credit.
- **Finding out more.** If you want to publish or reuse something and aren't sure what is allowed, write to us at [contact email]. We will tell you what we know. Deciding whether a use is lawful, and getting any permission needed, is your responsibility.

**How to credit us**

Please credit items as: "[Item title], [identifier], [organization name]."

**If you think something shouldn't be here**

We publish materials in good faith after checking what we know about rights and privacy. If you own rights in something on this site and believe we shouldn't have published it, or if material here is inaccurate or harmful to you, write to [contact email] with the address of the page, who you are and what the concern is. We will reply, and we may take the material down while we look into it. [Attorney: if the organization has a registered agent for copyright notices under 17 U.S.C. § 512, name the agent and the required contents of a notice here.]

**Historical materials and language**

Our collections record the past. Some materials show or describe people in ways that are offensive or harmful, or use words we would not use today. We keep and share them as evidence of history; that is not agreement with what they say. Descriptions written long ago may also use outdated words, and we correct them as we find them. Tell us if you see one.

**Accuracy**

We describe our collections as carefully as we can, but descriptions can be wrong or incomplete, and the site may be unavailable from time to time. The site and its content are provided as they are, without warranties of any kind, as far as the law allows. [Attorney: add or adjust the disclaimer and limit of liability for the organization's state.]

**Things you send us**

If you send us a correction, a comment or an offer of materials through a form, you agree that we may use what you wrote to improve our records and to reply to you. Sending an offer doesn't make a donation: nothing is given until we both sign a deed of gift.

**Links to other sites**

This site links to other websites we think are useful. We don't control them and aren't responsible for what they say or do.

**Changes and governing law**

We may change these terms; the date at the top shows when. These terms are governed by the law of [state or country]. [Attorney: confirm, and add a venue clause if wanted.]

**Contact**

[Organization name], [postal address]. Email: [contact email].

## 4. Accessibility statement (draft)

**Accessibility statement**

*Last updated: [date]*

[Organization name] wants everyone to be able to use [site name], including people who use screen readers, keyboards, voice control, magnification or their own colours and text sizes.

**What we aim for**

We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at level AA. [Choose one:] We believe this site meets that level except as listed below. / This site partly meets that level; the parts that don't are listed below.

**How this site is built to help**

- Every page can be used with a keyboard alone, with a visible focus marker and a "Skip to the main content" link.
- Pages are readable without scripts.
- The site's colours are checked for contrast before a design is published.
- Pages use headings, landmarks and labels that screen readers announce.
- Images that carry meaning have a text description. [Remove this line if the list below says otherwise.]

**What we know doesn't work well yet**

[List honestly what applies. Common ones for archives:]

- **Scanned documents and photographs.** Many items are images of handwritten or printed pages. Where we have a transcription or description it is on the item's page, but many items don't have one yet, so their content isn't available to screen readers. We add transcriptions as we can; tell us which items you need and we will put them first.
- **Older PDF files** may not be tagged for screen readers.
- **Maps** show places as pins on a picture; the same places are listed as text links under each map.
- **Audio and video** [may not all have captions or transcripts yet].
- [Anything else found in testing.]

**How we tested**

We last checked this site on [date] by [how, for example "running automated checks on each kind of page and trying the main tasks with a keyboard and a screen reader"]. [If an outside person or firm tested it, say who.]

**Tell us about a problem, or ask for another format**

If you can't use part of this site, or need something from our collections in another format (for example a transcription, larger print, or a description read to you), write to [contact name or role] at [contact email] or call [phone]. Tell us the address of the page and what went wrong. We aim to reply within [number] working days.

**If you aren't satisfied with our reply**

[Attorney: say here what applies to the organization, for example a complaint to the organization's director, and any enforcement body where the law names one (in the United States, the Department of Justice for bodies covered by the ADA's Title II rule, or the funding agency for Section 504; in the EU and UK, the national enforcement body).]

## 5. What the wording relies on

The privacy notice above is true only while these stay true. A change to any of them must change the wording (and this list).

| The notice says | Because | Decision |
|---|---|---|
| Reading needs no account; no script, analytics or advertising | The public pages run no script and load nothing from another host | D-147 |
| No cookies when simply reading | The public hosts set none; the admin's cookie never reaches them | D-051, D-147 |
| One cookie after entering a site password; 7 days; a random code | Visitor unlocks: a random token in a host-only cookie, ended after 7 days or a password change | D-152 |
| One cookie remembering a closed popup | John allowed a small functional cookie, with a notice (T-088g2; not built when this was written: check the cookie's lifetime and add it) | D-177, T-088g2 |
| The map provider sees the visitor's address and our site's address on pages with a map | Tiles are fetched by the visitor's browser from the provider; only those pages allow it, with the site's origin as Referer | D-179 |
| Forms collect name, email, optional phone and the message; staff-only; spam checks use timing and address | Fixed fields per form kind; kept as Public submissions for the site's managers; per-address limits | D-173 |
| The deed keeps signature, date, time and address; permanent; donor staff only | What a signed submission keeps as proof; the donor register's access rule | D-150, D-148 |
| Addresses are used briefly to slow heavy use; the log records pages and times | Per-address rate limits held in memory (`rate-limit.ts`); the request logger records the method and path only (`server.ts`, rule 8) | D-051 |
| (Not said, because it isn't a visitor's cookie) | A signed-in editor who opens the site from the admin gets a session-long cookie that only shows the edit bar; at a path on the admin's host the sign-in cookie itself decides | D-166, D-981 |

Not covered, on purpose: **how long form submissions are kept** (Oculus has no automatic deletion of Public submissions yet; the notice asks the organization to state a period, so either a retention setting is built or the organization deletes by hand: a question for John); **the staff side** (staff accounts, sessions and audit trails belong in an internal notice for staff and volunteers, not on the public site); **hosting and email providers** (the organization names its own).

## 6. Points for John and the attorney

1. **Is starter wording wanted at all for the privacy notice and terms?** An accessibility statement is low risk to supply. A privacy notice that doesn't match what an organization really does is worse than none, and the starter can't know about a host's access logs, a newsletter service or a donation processor. One choice is to ship only the accessibility statement and a checklist (section 5) for the other two.
2. **Children.** The notice says the site doesn't knowingly collect information from children under 13. Organizations that run school programs with forms need more than this line.
3. **Takedown and the DMCA.** The terms describe an informal takedown route. Safe-harbor protection under 17 U.S.C. § 512 needs a registered agent and specific notice wording; whether to register is the organization's choice.
4. **Rights in descriptions.** The terms offer two choices (an open license or © with quoting allowed). Which is the default?
5. **State privacy laws and the GDPR.** Most small nonprofits fall outside the US state privacy laws' thresholds, but not all, and visitors from the EU or UK may bring the GDPR into play. The "Your choices and rights" paragraph is a placeholder for what applies.
6. **Retention of form submissions** (section 5): build a retention setting, or leave deletion to staff?
7. **Accessibility conformance claim.** "Meets WCAG 2.2 AA" is a claim the organization makes about its own content (its images, PDFs and transcriptions), not only about Oculus's pages. The starter should default to "partly meets" until the organization has tested.
8. **The "How this site is built to help" list** states what Oculus's pages are designed to do. Before it ships, check each line against the end-to-end accessibility run on the public pages (S-113 notes one open point: the focus marker's contrast on some headers).
9. **Spanish.** Galveston County sites will want these pages in Spanish as well; a translation needs the same approval as the deed form's (T-089).

## 7. Sources

These are named from the writer's general knowledge of them. They were **not opened and re-read** while this draft was written (apart from Oculus's own decisions), so the attorney's review should check each point against the source. No wording was copied from any of them.

- W3C Web Accessibility Initiative, "Developing an Accessibility Statement" (w3.org/WAI/planning/statements): what a statement should contain (commitment, standard, known limits, contact, date, how it was assessed).
- W3C, Web Content Accessibility Guidelines 2.2 (w3.org/TR/WCAG22).
- U.S. Department of Justice, the 2024 rule on web and mobile accessibility under Title II of the ADA (ada.gov), for which bodies have a legal standard to name; it applies to state and local governments, not to private nonprofits.
- Federal Trade Commission, Children's Online Privacy Protection Rule (16 C.F.R. part 312), for the age of 13.
- 17 U.S.C. § 512 (uscode.house.gov), for the notice-and-takedown agent.
- Society of American Archivists, "Core Values Statement and Code of Ethics" and its guidance on privacy and on culturally sensitive materials, for the takedown and historical-language paragraphs.
- RightsStatements.org and Creative Commons, for how item-level rights statements and licenses are meant to be read.
- OpenStreetMap Foundation, Tile Usage Policy and Privacy Policy (osmfoundation.org), for the map paragraph.
- Oculus's own decisions named in section 5 (docs/DECISIONS.md, and the sprint branches that carry D-147 to D-179).
