# Collections: fonds, series, files and items

<!-- Written 2026-12-07 (S-310) from the branch that adds the Collections screen. Update when it changes. -->

An archive arranges its holdings as a tree: a **fonds** or **collection** at the top, then **series**, **files** and **items** inside. In Oculus each of these is an **archival unit** record. The **Collections** screen shows the tree, lets you add to it and lets you rearrange it.

You see **Collections** in the sidebar when you may read every record of the site you are working in. You can add and move units when your role lets you make archival units there.

## The list

**Collections** lists the site's units that are filed in nothing: its fonds and collections, and any unit not filed anywhere yet (so it can be filed). Each shows:

- its **level** (fonds, series, collection, file or item) and its **identifier**, if it has one;
- **Below it**: how many units and items are filed inside it at every depth (past 2,000, it says "More than 2,000");
- its **status** (draft, ready for review, published or withdrawn).

Search by words of the title, in any order. The list shows 25 at a time; use **Next page** for more. Your search stays while you work in this tab and is forgotten when you sign out.

## A collection's tree

Choose a title to open it. The page shows where the unit sits (the units above it), what is below it, and its **Parts**: the units filed directly in it.

- Open a part to see its own parts. Parts are read when you open them, 25 at a time; **Show more parts** reads the next 25.
- Choose a part's title to open it in the record editor. **Open in the editor** does the same for the unit itself.

With the keyboard: **Up** and **Down** move between parts, **Right** opens one (and on an open part, or one with nothing in it, moves to its buttons), **Left** closes it or goes back, **Home** and **End** go to the first and last, typing the first letters of a title finds it, and **Enter** opens it in the editor. **Tab** leaves the tree.

## Making a collection, and adding parts

- **New collection** (on the list): give it a title and choose its level (collection, or fonds for everything from one source). If your organization has more than one template for archival descriptions, choose one.
- **Add a part** (on a unit's page, or on any part in its tree): the new part starts at the level below (a series in a fonds, a file in a collection, an item in a file). You can choose any level that may sit there: a series can hold sub-series and a file sub-files; items hold nothing.

Either way the new unit is saved as a **draft** and opens in the record editor, where you describe it. Nothing is published until you publish it.

## Moving a unit

**Move** (on a unit's page, or on any part in its tree) files a unit inside another one, or at the top level. Find the unit it goes in by words of its title, choose it, and press **Move it**. Everything filed inside the unit moves with it.

Oculus checks a move as it checks any save in the record editor, and says why when it refuses:

- the level must fit (a file can't hold a series; items hold nothing), and a unit can't go inside itself or anything below it;
- you need permission to change the unit where it is now **and** where it goes;
- someone else may have changed it a moment ago: try again;
- when your organization reviews changes to published records, moving a published unit is sent for review instead: it moves when someone who may publish approves it (see **Waiting for review**).

A unit's own history records each move.

## What it costs a shared host

Each page reads one page of units, and the counts stop at 2,000 units below each unit, so even a large archive doesn't slow the server down. Big finding aids are still best imported as EAD files: see [Finding aids](finding-aids-ead.md).
