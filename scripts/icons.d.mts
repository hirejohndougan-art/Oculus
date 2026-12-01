// Types for scripts/icons.mjs (T-109), read by the admin's vite.config.ts.
export declare const ICON_DIR: string;
export declare const PUBLIC_ICONS: readonly string[];
export declare const ADMIN_ICONS: readonly string[];
export declare function adminManifest(): string;
export declare function copyIcons(dest: string, names: readonly string[]): void;
export declare function iconBytes(name: string): Buffer;
