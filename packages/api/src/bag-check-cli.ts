/**
 * `npm run bag:check -- <bag>` (S-593, D-773): checks a BagIt bag, a `.tar`
 * file or an unpacked folder, and prints what it found in plain words:
 *
 *   node packages/api/dist/bag-check-cli.js oculus-bag-20261223T160000Z-0a1b2c3d.tar
 *
 * Needs no database and no settings, so a bag can be checked on any computer
 * with Oculus's folder, years from now. It reads only. Exit code 0 when
 * nothing is wrong, 1 when something is, 2 on bad usage or when the file
 * isn't a bag.
 */
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  BagOpenError,
  checkBag,
  openBag,
  type BagProblem,
  type BagProblemCode,
} from "@oculus/service/bag-check";

export interface BagCheckCliIo {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

const WORDS: Readonly<Record<BagProblemCode, string>> = {
  not_a_bag: "This isn't a BagIt bag.",
  broken_archive: "The tar file is cut short or damaged.",
  too_many_files: "The bag holds more files than this command checks.",
  unreadable: "The file couldn't be read",
  unsafe_path: "A path a bag may not hold",
  listed_twice: "The bag holds this file twice",
  bad_bagit_txt: "bagit.txt doesn't say this is a BagIt 1.0 bag in UTF-8",
  no_manifest: "The bag has no list of its files (manifest)",
  bad_manifest: "A line of the manifest can't be read",
  missing_file: "A file the manifest lists isn't in the bag",
  not_in_manifest: "A file in the bag isn't in the manifest",
  manifest_not_in_tag_manifest: "The tag manifest doesn't list this manifest",
  wrong_checksum: "The file changed since the bag was made",
  wrong_total: "bag-info.txt gives another total of bytes and files",
  fetch_not_supported: "Part of the bag is only named by web address (fetch.txt)",
  bad_xml: "The file doesn't follow its standard",
  mets_wrong_file: "The METS file names a file that isn't in the bag, or is another",
};

export function problemLine(p: BagProblem): string {
  const about = [p.path, p.detail].filter((s) => s !== undefined && s !== "").join(" | ");
  return about === "" ? WORDS[p.code] : `${WORDS[p.code]}: ${about}`;
}

export async function runBagCheckCli(args: readonly string[], io: BagCheckCliIo): Promise<number> {
  const [path, ...rest] = args;
  if (path === undefined || path.startsWith("-") || rest.length > 0) {
    io.err("Usage: bag-check <bag.tar or folder>");
    return 2;
  }
  try {
    const bag = await openBag(resolve(path));
    try {
      const report = await checkBag(bag);
      for (const p of report.problems) io.out(problemLine(p));
      const more = report.problemCount - report.problems.length;
      if (more > 0) io.out(`And ${String(more)} more.`);
      if (report.tooLarge > 0) {
        io.out(
          `${String(report.tooLarge)} METS or PREMIS files are too large to check against their standard.`,
        );
      }
      const what = `${String(report.files)} files, ${String(report.bytes)} bytes, ${String(report.metadataFiles)} METS and PREMIS files`;
      io.out(
        report.problemCount === 0
          ? `Nothing wrong found: ${what}.`
          : `${String(report.problemCount)} problems found: ${what}.`,
      );
      return report.problemCount === 0 ? 0 : 1;
    } finally {
      await bag.close();
    }
  } catch (error) {
    if (!(error instanceof BagOpenError)) throw error;
    io.err(WORDS[error.code]);
    return 2;
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const code = await runBagCheckCli(process.argv.slice(2), {
    out: (line) => {
      console.log(line);
    },
    err: (line) => {
      console.error(line);
    },
  });
  process.exit(code);
}
