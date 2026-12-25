#!/usr/bin/env bash
# Plants each ABI-15 and A8 violation one at a time and checks that clippy or the guard rejects it.
# Clippy runs on this scratch crate under the workspace's lints and clippy.toml; the guard runs on
# a scratch repo with the plant staged at a sim path. Run after pnpm install, with the toolchain.
set -euo pipefail

root=$(git rev-parse --show-toplevel)
lib="$root/tools/guard/plants/src/lib.rs"
scratch=$(mktemp -d)
cp "$lib" "$scratch/baseline.rs"
trap 'cp "$scratch/baseline.rs" "$lib"; rm -rf "$scratch"' EXIT
failed=0

f32_field='#[derive(Debug, Clone, Copy)]
pub struct Body {
    pub speed: f32,
}'

sin_path='#[must_use]
pub fn wave(x: f64) -> f64 {
    f64::sin(x)
}'

mul_add_path='#[must_use]
pub fn fused(x: f64, y: f64) -> f64 {
    f64::mul_add(x, y, 1.0)
}'

min_path='#[must_use]
pub fn least(x: f64, y: f64) -> f64 {
    f64::min(x, y)
}'

min_method='#[must_use]
pub fn least(x: f64, y: f64) -> f64 {
    x.min(y)
}'

float_cast='#[must_use]
pub fn whole(x: f64) -> i32 {
    x as i32
}'

f32_sin_path='#[must_use]
pub fn wave(x: f32) -> f32 {
    f32::sin(x)
}'

sin_cos_path='#[must_use]
pub fn turn(x: f64) -> (f64, f64) {
    f64::sin_cos(x)
}'

sin_cos_method='#[must_use]
pub fn turn(x: f64) -> (f64, f64) {
    x.sin_cos()
}'

f32_sin_cos_path='#[must_use]
pub fn turn(x: f32) -> (f32, f32) {
    f32::sin_cos(x)
}'

f32_sin_cos_method='#[must_use]
pub fn turn(x: f32) -> (f32, f32) {
    x.sin_cos()
}'

hash_map='use std::collections::HashMap;

#[must_use]
pub fn index() -> HashMap<u32, u32> {
    HashMap::new()
}'

lint_attribute='#[allow(clippy::float_cmp)]
#[must_use]
pub fn same(x: f64, y: f64) -> bool {
    x == y
}'

clippy_output() {
    printf '%s\n' "$1" >"$lib"
    cargo clippy --quiet --package plants --all-targets --message-format=json -- -D warnings 2>&1
}

guard_output() {
    local repo
    repo=$(mktemp -d "$scratch/repo.XXXXXX")
    git -C "$repo" init --quiet
    mkdir -p "$repo/crates/sim/src"
    printf '%s\n' "$1" >"$repo/crates/sim/src/plant.rs"
    git -C "$repo" add --all
    (cd "$repo" && node "$root/tools/guard/src/cli.ts" --staged 2>&1)
}

clippy_rejects() {
    local name=$1 lint=$2 out
    if out=$(clippy_output "$3"); then
        echo "plant: clippy accepts $name" >&2
        failed=1
    elif grep -q "\"code\":\"clippy::$lint\"" <<<"$out"; then
        echo "plant: clippy rejects $name ($lint)"
    else
        printf '%s\n' "$out" >&2
        echo "plant: clippy rejects $name, but not with $lint" >&2
        failed=1
    fi
}

guard_rejects() {
    local name=$1 rule=$2 out
    if out=$(guard_output "$3"); then
        echo "plant: the guard accepts $name" >&2
        failed=1
    elif grep -q ": $rule: " <<<"$out"; then
        echo "plant: the guard rejects $name ($rule)"
    else
        printf '%s\n' "$out" >&2
        echo "plant: the guard rejects $name, but not with $rule" >&2
        failed=1
    fi
}

baseline=$(cat "$scratch/baseline.rs")
if ! out=$(clippy_output "$baseline"); then
    printf '%s\n' "$out" >&2
    echo "plant: the clean baseline fails clippy, so no rejection below would mean anything" >&2
    exit 1
fi
if ! out=$(guard_output "$baseline"); then
    printf '%s\n' "$out" >&2
    echo "plant: the clean baseline fails the guard" >&2
    exit 1
fi

guard_rejects "an f32 field in sim" f32-type "$f32_field"
clippy_rejects "f64::sin" disallowed_methods "$sin_path"
guard_rejects "f64::sin" float-method "$sin_path"
clippy_rejects "f64::mul_add" disallowed_methods "$mul_add_path"
guard_rejects "f64::mul_add" float-method "$mul_add_path"
clippy_rejects "f64::min" disallowed_methods "$min_path"
guard_rejects "f64::min" float-method "$min_path"
clippy_rejects "the method form x.min(y)" disallowed_methods "$min_method"
clippy_rejects "a float as cast" cast_possible_truncation "$float_cast"
clippy_rejects "f32::sin" disallowed_methods "$f32_sin_path"
guard_rejects "f32::sin" float-method "$f32_sin_path"
clippy_rejects "f64::sin_cos" disallowed_methods "$sin_cos_path"
guard_rejects "f64::sin_cos" float-method "$sin_cos_path"
clippy_rejects "the method form x.sin_cos() on f64" disallowed_methods "$sin_cos_method"
guard_rejects "the method form x.sin_cos() on f64" float-method "$sin_cos_method"
clippy_rejects "f32::sin_cos" disallowed_methods "$f32_sin_cos_path"
guard_rejects "f32::sin_cos" float-method "$f32_sin_cos_path"
clippy_rejects "the method form x.sin_cos() on f32" disallowed_methods "$f32_sin_cos_method"
guard_rejects "the method form x.sin_cos() on f32" float-method "$f32_sin_cos_method"
clippy_rejects "a HashMap" disallowed_types "$hash_map"
guard_rejects "a HashMap" disallowed-type "$hash_map"
clippy_rejects "a lint attribute" allow_attributes "$lint_attribute"
guard_rejects "a lint attribute" suppression "$lint_attribute"

exit "$failed"
