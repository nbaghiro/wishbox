/* The native host's trace runner (build-plan.md 6.7, A1): reads trace jobs, runs each through
 * the C ABI on a fresh instance and writes what `wb_trace` returned.
 *
 * Jobs file: u32 count, then per job u32 binary length, the binary recipe, u64 seed, u32 tape
 * length and the tape. Results file: u32 runtime length and the runtime, then per job u32
 * status, u32 TraceOut length, the TraceOut, u32 length and what `wb_hash_groups` wrote once the
 * trace returned, empty when the recipe didn't load or the game faulted. Every integer is
 * little-endian. */

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "wishbox.h"

#if defined(__x86_64__)
#define ARCH "x86_64"
#elif defined(__aarch64__)
#define ARCH "aarch64"
#else
#error "the matrix runs the native host on x86-64 and aarch64 only"
#endif

#if defined(__APPLE__)
#define OS "apple-darwin"
#elif defined(__linux__)
#define OS "unknown-linux-gnu"
#else
#error "no target triple for this system"
#endif

#define TRACE_HEADER 56u
#define IO_BYTES (1u << 20)
#define GROUPS_BYTES 4096u

static int take(FILE *in, void *out, size_t n) {
    return fread(out, 1, n, in) == n;
}

static uint32_t word(const uint8_t *b) {
    return (uint32_t)b[0] | ((uint32_t)b[1] << 8) | ((uint32_t)b[2] << 16) | ((uint32_t)b[3] << 24);
}

static void put(FILE *out, uint32_t v) {
    uint8_t b[4] = {(uint8_t)v, (uint8_t)(v >> 8), (uint8_t)(v >> 16), (uint8_t)(v >> 24)};
    fwrite(b, 1, 4, out);
}

static uint8_t *bytes(FILE *in, uint32_t *len) {
    uint8_t n[4];
    if (!take(in, n, 4)) {
        return NULL;
    }
    *len = word(n);
    uint8_t *data = malloc(*len ? *len : 1);
    if (data == NULL || !take(in, data, *len)) {
        free(data);
        return NULL;
    }
    return data;
}

static int run(FILE *in, FILE *out) {
    const char *runtime = ARCH "-" OS;
    put(out, (uint32_t)strlen(runtime));
    fwrite(runtime, 1, strlen(runtime), out);
    uint8_t n[4];
    if (!take(in, n, 4)) {
        return 3;
    }
    for (uint32_t job = word(n); job > 0; job--) {
        uint32_t bin_len = 0;
        uint32_t tape_len = 0;
        uint8_t seed[8];
        uint8_t *bin = bytes(in, &bin_len);
        int ok = bin != NULL && take(in, seed, 8);
        uint8_t *tape = ok ? bytes(in, &tape_len) : NULL;
        if (tape == NULL) {
            free(bin);
            return 3;
        }
        uint64_t s = (uint64_t)word(seed) | ((uint64_t)word(seed + 4) << 32);
        uint64_t steps = tape_len >= 55 ? word(tape + 51) : 0;
        uint64_t cap = TRACE_HEADER + 8 * steps;
        uint8_t *trace = calloc(cap > 0xFFFFFFFFu ? 0xFFFFFFFFu : cap, 1);
        if (trace == NULL) {
            free(bin);
            free(tape);
            return 4;
        }
        memset(trace, 0xFF, 4);
        wb_host *host = wb_new(0);
        uint32_t status = wb_prepare(host, bin_len, IO_BYTES, 0, 0);
        if (status == 0) {
            status = wb_load(host, bin, bin_len, NULL, 0, s);
        }
        uint32_t written = 0;
        uint8_t groups[GROUPS_BYTES];
        uint32_t grouped = 0;
        if (status == 0) {
            status = wb_trace(host, tape, tape_len, trace, (uint32_t)cap);
            if (word(trace) == status) {
                written = TRACE_HEADER + 8 * word(trace + 4);
            }
            if (wb_hash_groups(host, groups, GROUPS_BYTES) == 0) {
                grouped = 8 + 16 * word(groups);
            }
        }
        put(out, status);
        put(out, written);
        fwrite(trace, 1, written, out);
        put(out, grouped);
        fwrite(groups, 1, grouped, out);
        wb_free(host);
        free(trace);
        free(bin);
        free(tape);
    }
    return 0;
}

int main(int argc, char **argv) {
    if (argc != 3) {
        fprintf(stderr, "usage: trace <jobs> <results>\n");
        return 2;
    }
    FILE *in = fopen(argv[1], "rb");
    FILE *out = fopen(argv[2], "wb");
    if (in == NULL || out == NULL) {
        fprintf(stderr, "can't open %s or %s\n", argv[1], argv[2]);
        return 2;
    }
    int code = run(in, out);
    fclose(in);
    return fclose(out) == 0 ? code : 5;
}
