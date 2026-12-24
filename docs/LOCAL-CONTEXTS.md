# Labels from the Local Contexts Hub

A record's "TK and BC Labels" panel can fetch a Local Contexts Hub project's
Labels and Notices for staff to look over and save (T-173c, D-601). It is off
until a server has a Hub API key.

## Try it first, with your own sandbox key (S-612)

1. Make a free account on the Hub's sandbox (sandbox.localcontextshub.org),
   and an API key in that account's settings. Make a project there with a
   Label or two, or use one shared with you.
2. On any computer with Oculus built (`npm run build`), run:

   ```
   npm run hub:check
   ```

   It asks for the key (typing isn't shown), finds one of your projects and
   prints one line for each thing Oculus assumes: `MATCHES`, `DOESN'T MATCH`
   or `NOT CHECKED`. To name the project: `npm run hub:check -- <project ID>`.
   To ask the live Hub: `npm run hub:check -- --live <project ID>`.
3. The key is never printed or kept, so the lines can be sent to whoever
   looks after Oculus.

## Turn it on

| Setting | Meaning |
|---|---|
| `OCULUS_LOCAL_CONTEXTS_API_KEY` | The key from the Hub account. Without it the fetch is off. |
| `OCULUS_LOCAL_CONTEXTS_HUB` | `sandbox` for the Hub's sandbox; leave it out for the live Hub. |
| `OCULUS_LOCAL_CONTEXTS_API_KEYS` | Only when one Oculus serves several organizations: an organization's own key, as `<organization ID>=<key>`, one per line or separated by `;`. The others use `OCULUS_LOCAL_CONTEXTS_API_KEY`. |

Restart Oculus after changing any of them. If `OCULUS_LOCAL_CONTEXTS_API_KEYS`
has an entry that can't be read, the fetch is off for every organization it
doesn't name, rather than quietly using the shared key. To try one
organization's key: `npm run hub:check -- --organization <organization ID>`. A key reads its own account's projects
and every public one; private projects can't be read by anyone.

## What is known about the Hub's API, and what isn't

Checked 2026-12-23 against what could be read of Local Contexts' own pages:

- **Said there:** the hosts; that v2 is the default and needs a key; the
  names `unique_id`, `title`, `notice`, `notice_type`, `tk_labels`,
  `bc_labels`, `label_type`, `name`, `community`, `label_text` and
  `language_tag` (the v1 guide's lists; v2's own list wasn't readable).
- **Said by GBIF's guide:** the address `/api/v2/projects/<ID>/`.
- **Not said anywhere that could be read:** the header the key goes in.
  Oculus sends `x-api-key`. The Hub's own API reference and its source code
  couldn't be opened, so this one is still a guess until `hub:check` is run.
