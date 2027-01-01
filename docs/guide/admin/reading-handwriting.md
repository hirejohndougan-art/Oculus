# Reading handwriting

A program called Kraken can read handwritten letters, ledgers and diaries. It needs more memory than shared hosting gives, so it runs on another computer, never on the web server. Oculus sends pages out, takes back what was read, and keeps it as a draft. **Nothing the machine reads is public, or found by any search, until a person has compared it with the picture and approved it.** Oculus holds no part of Kraken and no model.

## What you need

- A computer with Linux or a Mac, or Windows with the Windows Subsystem for Linux. 16 GB of memory is comfortable. A graphics card helps but isn't needed.
- Python 3.10 or newer.
- About 10 GB of free disk space for Kraken and what it uses.
- A **model**: the file that teaches Kraken one kind of handwriting. The Kraken community shares many, each with its own license. One made from English letters of about the same years as yours will do best.

## Setting up the computer, once

```
python3 -m venv kraken-env
source kraken-env/bin/activate
pip install kraken
kraken list --recognition -s Latn
kraken get DOI-OF-THE-MODEL
```

`kraken list` shows the shared models for our alphabet, each with an address that starts with `10.5281/zenodo`. Put the one you choose after `kraken get`, which says what the model is called on your computer. Then copy `tools/handwriting/read_handwriting.py` from the Oculus repository to that computer. It needs nothing else.

## Reading some pages

1. In Oculus, open **Transcriptions › Handwriting read by a machine**. Anyone who may edit the site's whole catalog can. Choose a record and press **Add its pictures**. Start with 3 to 5 pages.
2. Press **Download pages 1 to 10**. You get one ZIP file. The pictures are copies of about 4 million pixels, turned and adjusted as staff see them.
3. On the other computer:

   ```
   source kraken-env/bin/activate
   python3 read_handwriting.py --model NAME-OF-THE-MODEL handwriting-pages-1.zip
   ```

   A page can take a minute or more. Nothing is sent anywhere. It writes `handwriting-results.json`.

4. Back in Oculus, choose that file under **Results file**.
5. Under **To check**, open a page. Each line of the picture is shown with what the machine read. Put right what is wrong, add a line it missed, and empty one that isn't writing. **Keep for later** saves your place.
6. Press **I compared it: approve**. The text is now the page's text, marked as checked by a person, and staff can find it by searching. Check **Show this text to visitors** if the public may read it. That needs the permission to publish. Visitors see it only where the picture itself is public.

**Reject** throws a reading out. The page can be added again and read with another model.

## Is it good enough?

The screen counts, from the pages you approve, how many of every 100 letters and words you had to put right, for each model. With fewer than 5 letters in 100 wrong, correcting is much quicker than typing. Above about 20, typing is usually quicker: try another model, or ask volunteers to transcribe.

## If something is wrong

- **"Only people who can edit this site's whole catalog…"**: ask a site manager for a wider role.
- **"None of these pages can be sent yet"**: new pictures wait for the virus scan. Try again later.
- **A set has fewer pages than it says**: the server stops after 40 seconds and leaves the rest waiting. Give back the results, then download again.
- **"Kraken couldn't read it"**: the script says why and goes on. The page stays on the list.
- **A line came back in pieces, or in the wrong place**: put the whole line in its first piece and empty the others. Emptied lines are left out.
- **"Someone has begun checking this page"**: a second reading never replaces a person's corrections.
