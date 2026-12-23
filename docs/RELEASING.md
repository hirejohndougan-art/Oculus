# Publishing an Oculus release

How a new version of Oculus reaches the servers that run it (T-106, D-092, D-207 to D-209). Servers look at this project's GitHub Releases, but they trust **only your signature**: a release that isn't signed with a key listed in a server's `OCULUS_UPDATE_KEYS` is never offered, downloaded or installed, whatever GitHub says.

## Once: your signing keys

On your own computer (never on a server, never in this repository, never in a GitHub Actions secret):

1. `npm ci && npm run build`
2. `npm run release -- keygen --out ~/oculus-keys/main.pem` and `npm run release -- keygen --out <a USB drive>/oculus-backup.pem`. Each prints a public key (`ed25519:…`) and its ID.
3. Keep the two `.pem` files somewhere only you can reach, the backup apart from the main one. Losing both means servers must be given a new key by hand.
4. **Paste both public keys into `packages/api/update-keys.txt`** in this repository, one per line, exactly as keygen printed them (`ed25519:` and 43 letters), below the `#` lines. Commit and push it ("Publisher's update keys"). Public keys aren't secret; the `.pem` files are, and never go in this file or anywhere in the repository (the gate and `pack` refuse a file with a PEM or PKCS#8 private key in it, but a pushed one is already public: if that ever happens, treat that key as stolen, below).
   From the next release on, every server and desktop copy trusts these keys without any setting (S-150). A server whose administrator sets `OCULUS_UPDATE_KEYS` uses that instead (`none` trusts nothing). Copies installed before the file had your keys still need `OCULUS_UPDATE_KEYS` set once, or the next release installed by hand.

## Each release

1. On `main`, with the gate passing, choose the version `X.Y.Z` (newer than the last one; servers never go to an older or equal version).
2. Set `"version": "X.Y.Z"` in the root `package.json`, commit it ("Release X.Y.Z") and push it to `main`. A copy run from the repository, such as the desktop version, uses this to know whether a newer release exists (D-209); commits after it still say X.Y.Z until the next release.
3. `npm ci && npm run build`, then:
   `npm run release -- pack --key ~/oculus-keys/main.pem --version X.Y.Z --notes "What changed, in plain words." --out ~/oculus-releases/oculus-X.Y.Z.zip`
   (with `--out` outside the repository folder, so the files are never committed by mistake)
   `pack` refuses unless `packages/api/update-keys.txt` lists the public key of the key you sign with, because servers that install this release trust that file from then on (S-150). A fork whose servers all set `OCULUS_UPDATE_KEYS` themselves may pass `--shipped-keys none` while the file is empty.
   This writes three files beside each other:
   - `oculus-X.Y.Z.zip`: the signed package
   - `oculus-X.Y.Z.update.json`: a copy of its manifest
   - `oculus-X.Y.Z.update.sig`: the manifest's signature
   The notes are shown to system managers exactly as written, as plain text (at most 4000 characters; HTML or Markdown is shown as typed, not formatted).
4. Check it: `npm run release -- verify oculus-X.Y.Z.zip` (it uses `packages/api/update-keys.txt`, or `OCULUS_UPDATE_KEYS=<your public keys>` if you set it).
5. On GitHub, **Releases → Draft a new release**: tag `vX.Y.Z` on the release commit you pushed, a title, and attach **all three files** with those exact names. Publish it (not as a draft; tick "pre-release" only for a test release, which servers skip unless `OCULUS_UPDATE_PRERELEASES=on`; **sign a test release with a separate test key**, never your main or backup key. GitHub's pre-release tick isn't signed, so the key is what keeps a test build off ordinary servers even if someone changes that tick (S-143, Q-28). Because `pack` needs the shipped file to list the key it signs with, pack a test release on a **separate branch** whose `packages/api/update-keys.txt` lists the main, backup and test keys, and **never merge that change into `main`**: a stable release that ships the test key would make every server trust test builds. Test servers set `OCULUS_UPDATE_KEYS` to all three keys (the variable replaces the file, so listing the test key alone would stop them trusting your stable releases). Test releases use ordinary version numbers too: a test server on test 1.4.0 isn't offered a stable 1.3.x). GitHub's own release text is never shown to anyone by Oculus; write what matters in `--notes`.

6. **If anything in `directory/` changed since you last signed it** (or it was never signed): `npm run release -- sign-directory --key ~/oculus-keys/main.pem`. It checks that the index lists every theme and pack exactly and that each would install, then writes `directory/index.sig`. Commit that file and push it to `main`: servers read the directory from there, not from the release, so this can also be done between releases. `npm run release -- verify-directory` checks it. Until it is signed, no server can open the directory; packs can still be installed from a file.

Within about a day (`OCULUS_UPDATE_CHECK_HOURS`, default 24) every server with your keys sees it: its system managers get a notice in the admin, and a server with automatic updates turned on installs it in its window if it doesn't change the database.

## What servers do with it

- **The notice** (system managers only): the version, build date and your notes, and whether it changes the database. "Hide this notice" hides that version for that person.
- **Download and check** in the Updates tab fetches the package and checks every file against your signature, exactly as an uploaded package. Then **Install** (password and a fresh code), or for a release that changes the database, `npm run release -- install <package> --dir <updates folder>` on the server (the running app never holds the database owner's password).
- **Automatic updates** (off until a system manager turns them on): a release that doesn't change the database is downloaded, checked and installed in the chosen hours; one that does is downloaded and checked and waits for the command above. Every step is in the change log as "automatic".

## If something is wrong with a release

- Don't delete or retag it to replace it: publish a newer version instead. Servers never install the same version twice, and one already installed stays.
- A release you never want installed: delete it from GitHub before servers download it (they look about once a day), and publish a fixed newer version. A server that already downloaded it can still install it: a signature can't be taken back, so the only real revocation is removing that key from `OCULUS_UPDATE_KEYS` (below).
- A stolen signing key: remove its line from `packages/api/update-keys.txt`, make a new backup key, add its public key there, and publish the next release with the remaining key, so every server that installs it stops trusting the stolen key. Servers that don't install it in time still trust the stolen key until then: on those, set `OCULUS_UPDATE_KEYS` to the remaining and new keys at once (it wins over the file).

## Settings on a server

| Variable | Default | What |
|---|---|---|
| `OCULUS_UPDATE_KEYS` | the keys in `packages/api/update-keys.txt` | Public keys, overriding the shipped file; `none` trusts nothing. With neither listing keys nothing is checked or offered. |
| `OCULUS_UPDATE_SOURCE` | `github:hirejohndougan-art/Oculus` | Another organization's fork: `github:<owner>/<repository>`. `off` never checks. |
| `OCULUS_UPDATE_GITHUB_TOKEN` | none | Only for a private fork: a read-only token. Never logged or shown. |
| `OCULUS_UPDATE_CHECK_HOURS` | `24` | How often to look, 1 to 168 hours. |
| `OCULUS_UPDATE_PRERELEASES` | `off` | `on` also offers releases marked pre-release. |
| `OCULUS_UPDATE_DIR` and the rest | | The updates folder and install settings (D-092): needed to download and install from the admin. |

The server reaches only `api.github.com` and GitHub's release-asset hosts, over HTTPS. A host that blocks outgoing connections needs those allowed, or set `OCULUS_UPDATE_SOURCE=off` and upload packages by hand in the Updates tab.
