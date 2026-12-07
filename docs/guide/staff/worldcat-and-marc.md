# Library catalogues: MARC records and WorldCat

Libraries describe collections in MARC 21, the format WorldCat and most library catalogues read. Oculus can give a collection's description to them in two ways: one record at a time, as a MARC file, or every published record at once, harvested into WorldCat through OCLC's Digital Collection Gateway.

## A MARC record for one collection

Open an archival unit (a fonds, collection or series) and find **Finding aid (EAD)** on its page. Under it:

- **Download MARCXML** gives the unit as MARC 21 in XML, which most catalogues and OCLC's Connexion import.
- **Download MARC (.mrc)** gives the same record in MARC's own binary form.

The record describes **this unit alone**, as one collection-level record: its title and dates, extent, creators, scope and content, arrangement, access and use, subjects, languages and links. The units below it are the finding aid's job, so give the catalogue a link to your public finding aid as well (the public file below does that for you).

**Staff-only values are in the staff download**, each as a local note (590) starting "Staff only". Delete those notes, or use the public download, before you send the record outside the organization.

The public site offers the same record with only what the public may see, at the unit's public address followed by `/marc` (for example `https://archive.example.org/records/<id>/marc`, or `/marc?format=mrc`). It never holds a staff-only value, a storage location or a container, and it links back to the public finding aid.

## Importing a MARC record

A collection already described in a library catalogue can come into Oculus as a draft. In **Import a finding aid**, tick **The file is a MARC record**, choose the file (MARCXML or `.mrc`, one record, UTF-8) and check it as you would an EAD file. The check shows what the record becomes; anything Oculus has no field for is kept as a note headed with its MARC tag, never dropped. Private and nonpublic notes in the record (a purchase price, a donor's name marked private) come in as staff-only values.

## WorldCat through the Digital Collection Gateway

OCLC's Digital Collection Gateway harvests a repository's records over OAI-PMH, turns their Dublin Core into MARC and adds them to WorldCat, so people searching WorldCat find your published collections. OCLC offers it at no charge to institutions that want to contribute their metadata to WorldCat. You do this once; after that OCLC keeps WorldCat in step on a schedule you choose.

**Before you start, check:**

1. **OAI-PMH is on.** Whoever looks after your install sets `OCULUS_OAI_ADMIN_EMAIL` (see the administrator guide's settings page, `docs/guide/admin/settings.md`). The feed's address, its **base URL**, is your public site's address followed by `/oai`, for example `https://archive.example.org/oai`. Open that address followed by `?verb=Identify` in a browser: it should show your repository's name and the contact address.
2. **Your records are published, and open.** The Gateway takes only material anyone can see without signing in. Oculus's feed holds only published records and only their public fields, and each record carries its public page's address (the link WorldCat shows), so this holds as long as your public site isn't behind a password (**Site settings**, **Who sees it**).
3. **Your Dublin Core mapping says what you want WorldCat to show.** The feed sends each record's Dublin Core, as your templates map it (each template's **Dublin Core mapping**). Title, creator, date, description, subject, type and rights matter most.

**Then, at OCLC:**

1. **Register** your institution on the Digital Collection Gateway's registration page (from OCLC's Digital Collection Gateway pages). A few days later OCLC emails you the sign-in for the Gateway.
2. **Sign in and add your repository** with the base URL above.
3. **Choose what to harvest.** Oculus's feed has no sets yet, so the Gateway sees each public site as one collection: every published record of that site. A site that shouldn't go to WorldCat needs no action; just don't add its address.
4. **Check the mapping.** The Gateway suggests how your Dublin Core becomes MARC and shows sample records. Correct anything that reads wrongly, then approve the mapping for the collection.
5. **Run the first sync**, then **schedule** the next ones: either new records only, or new records and changes to ones sent before. OCLC sends back an OCLC number for each record it adds.

Harvesting is light for your server: Oculus answers a harvester a page of 25 records at a time and at most 12 requests a minute from one address, so a large first harvest takes a while but never slows the public site.

**If something goes wrong:** a record missing from WorldCat is usually one that isn't published, or whose public page can't be opened without signing in. OCLC's Gateway help pages list the harvest's errors. Changes you make in Oculus reach WorldCat at the next scheduled sync that includes updates.
