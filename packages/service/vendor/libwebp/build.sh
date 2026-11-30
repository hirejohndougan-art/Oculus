#!/bin/sh
# Builds webp_dec.wasm: libwebp's decoder (BSD-3-Clause) for Oculus's
# thumbnail worker (S-057, D-125). Not run by npm install, the build or the
# gate: the .wasm is checked in, and its SHA-256 is pinned in README.md and
# checked by a test. Run this only to move to a new libwebp release, then
# update LIBWEBP_TAG, LIBWEBP_COMMIT, the checksum and the tests.
#
# Needs git and Zig 0.13.0 (`pip install ziglang==0.13.0`, MIT; it brings
# clang and wasi-libc, whose malloc is emmalloc, MIT, and string functions
# are musl's, MIT). Usage: sh build.sh [zig command, default "python3 -m ziglang"]
set -eu
LIBWEBP_TAG=v1.6.0
LIBWEBP_COMMIT=4fa21912338357f89e4fd51cf2368325b59e9bd9
ZIG=${1:-python3 -m ziglang}
HERE=$(cd "$(dirname "$0")" && pwd)
# Another Zig would build a different file: the checksum is for 0.13.0's.
test "$($ZIG version)" = "0.13.0"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$LIBWEBP_TAG" https://github.com/webmproject/libwebp "$WORK/libwebp"
test "$(git -C "$WORK/libwebp" rev-parse HEAD)" = "$LIBWEBP_COMMIT"
cd "$WORK/libwebp"
# Decoding only: the decoder, its DSP (plain C: no SIMD flags on wasm32,
# no threads) and its utilities. --gc-sections drops what the exports never reach.
SOURCES=$(ls src/dec/*.c src/dsp/*.c src/utils/*.c | LC_ALL=C sort)
# shellcheck disable=SC2086
$ZIG cc -target wasm32-wasi -O2 -DNDEBUG -fno-sanitize=all \
  -ffile-prefix-map="$WORK"=. -I. \
  -mexec-model=reactor -Wl,--gc-sections -Wl,--strip-all \
  $SOURCES "$HERE/oculus_webp.c" -o "$HERE/webp_dec.wasm"
cp COPYING PATENTS "$HERE/"
# wasi-libc's notices (its allocator, string functions and start-up code are linked in).
WASI=$($ZIG env | sed -n 's/^ *"lib_dir": "\(.*\)",$/\1/p')/libc/wasi
{
  cat "$WASI/LICENSE"; printf '\n----- LICENSE-MIT (the license Oculus uses wasi-libc under) -----\n\n'
  cat "$WASI/LICENSE-MIT"; printf '\n----- libc-top-half/musl/COPYRIGHT -----\n\n'
  cat "$WASI/libc-top-half/musl/COPYRIGHT"; printf '\n----- libc-bottom-half/cloudlibc/LICENSE -----\n\n'
  cat "$WASI/libc-bottom-half/cloudlibc/LICENSE"
} > "$HERE/LICENSE-wasi-libc.txt"
sha256sum "$HERE/webp_dec.wasm"
