// The only entry points Oculus's WebAssembly build of libwebp's decoder
// exports (S-057, D-125). Written for Oculus; MIT, like the rest of Oculus.
// libwebp itself is BSD-3-Clause (COPYING, PATENTS in this folder).
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

#include "src/webp/decode.h"

// The decoded picture's size, read by the caller after a successful decode.
static int32_t out_width;
static int32_t out_height;

__attribute__((export_name("oculus_alloc"))) void* oculus_alloc(size_t size) {
  return malloc(size);
}

__attribute__((export_name("oculus_free"))) void oculus_free(void* ptr) {
  free(ptr);
}

__attribute__((export_name("oculus_decoder_version"))) int oculus_decoder_version(void) {
  return WebPGetDecoderVersion();
}

__attribute__((export_name("oculus_width"))) int32_t oculus_width(void) { return out_width; }

__attribute__((export_name("oculus_height"))) int32_t oculus_height(void) { return out_height; }

// Decodes a still WebP to RGBA, 8 bits a channel, rows packed (stride = 4 ×
// width). On success returns 0 and stores the pixels' address in *out (the
// caller frees it with oculus_free); otherwise returns libwebp's
// VP8StatusCode (1 is out of memory) and *out is left NULL. An animated
// WebP is refused by libwebp's still-image decoder (status 4).
__attribute__((export_name("oculus_decode_rgba"))) int oculus_decode_rgba(const uint8_t* data,
                                                                        size_t size,
                                                                        uint8_t** out) {
  WebPDecoderConfig config;
  VP8StatusCode status;
  *out = NULL;
  out_width = 0;
  out_height = 0;
  if (!WebPInitDecoderConfig(&config)) return VP8_STATUS_INVALID_PARAM;
  config.output.colorspace = MODE_RGBA;
  status = WebPDecode(data, size, &config);
  if (status != VP8_STATUS_OK) {
    WebPFreeDecBuffer(&config.output);
    return status;
  }
  out_width = config.output.width;
  out_height = config.output.height;
  *out = config.output.u.RGBA.rgba;  // owned by the caller now (is_external_memory is 0)
  if (config.output.u.RGBA.stride != 4 * out_width) {
    WebPFreeDecBuffer(&config.output);
    *out = NULL;
    return VP8_STATUS_INVALID_PARAM;
  }
  return VP8_STATUS_OK;
}
