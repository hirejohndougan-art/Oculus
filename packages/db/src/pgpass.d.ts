// Types for the parts of pgpass 1.0.5 (MIT, https://github.com/hoegaarden/pgpass)
// that Oculus uses: its helper's file name, permission check, line parser
// and matcher (S-034d, D-127). Its own `getPassword` isn't used: lines
// already read keep arriving after a match, so the last match wins, where
// libpq takes the first.
declare module "pgpass/lib/helper.js" {
  interface Entry {
    host: string;
    port: string;
    database: string;
    user: string;
    password: string;
  }
  interface ConnectionInfo {
    host?: string;
    port?: string | number;
    database?: string;
    user?: string;
  }
  const helper: {
    getFileName(env?: Readonly<Record<string, string | undefined>>): string;
    usePgPass(stats: import("node:fs").Stats, fileName?: string): boolean;
    parseLine(line: string): Entry | null;
    isValidEntry(entry: Entry): boolean;
    match(info: ConnectionInfo, entry: Entry): boolean;
  };
  export default helper;
}
