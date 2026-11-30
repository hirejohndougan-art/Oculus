# libwebp's decoder, built for Oculus (S-057, D-125)

`webp_dec.wasm` is libwebp's still-image decoder compiled to WebAssembly here,
so Oculus decides which libwebp it runs. The thumbnail worker
(`../../src/thumbnail-worker.ts`) loads it from this folder; nothing is fetched.

| | |
|---|---|
| libwebp | v1.6.0, commit `4fa21912338357f89e4fd51cf2368325b59e9bd9` (BSD-3-Clause: `COPYING`, `PATENTS`) |
| Why not @jsquash/webp | its newest release (1.5.0) builds libwebp 1.1.0, before 1.3.2's fix for CVE-2023-4863 |
| Toolchain | Zig 0.13.0 (`pip install ziglang==0.13.0`), target `wasm32-wasi`, `-O2`, plain C (no SIMD, no threads) |
| C library linked in | wasi-libc as shipped with Zig 0.13.0: emmalloc, musl's string functions, start-up code (used under MIT: `LICENSE-wasi-libc.txt`) |
| Exports | only `oculus_webp.c`'s functions and the memory |
| Imports | `wasi_snapshot_preview1.random_get`, called once at start-up for the stack-protector value |
| SHA-256 | `68dfc8dda39fc03c3a3ab86991b7fceaae4c3e46115e1f072304dc5c03d077ab` |

The build is reproducible: `sh build.sh` from any directory makes the same bytes.
The gate's license check (`scripts/check-licenses.mjs`) refuses a `.wasm` file
anywhere in the repository (outside `node_modules`, `dist`, `coverage` and other
folders git ignores) that isn't listed in a `VENDORED.json` beside it with
its SHA-256, an allowed license and its license texts.

## Moving to a new libwebp

1. Read libwebp's `NEWS` and the security advisories since v1.6.0.
2. Change `LIBWEBP_TAG` and `LIBWEBP_COMMIT` in `build.sh` (the commit the tag
   points to, from `git ls-remote --tags https://github.com/webmproject/libwebp`).
3. Run `sh build.sh`, then put the printed SHA-256 in `VENDORED.json` and in this file.
4. Run the service tests (`npx vitest run packages/service`): the thumbnail tests
   decode lossy, lossless and alpha WebPs through this file and check its version.
5. Note the change in DECISIONS.md under D-125.
