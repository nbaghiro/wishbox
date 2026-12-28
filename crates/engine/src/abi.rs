//! Every boundary export: the wasm exports of the four builds, by feature, and the native C ABI.
//! This is the one module with `unsafe` (the export attributes and the C pointers).

#[cfg(all(target_arch = "wasm32", feature = "sim"))]
mod sim_exports {
    use crate::review::ReviewHost;
    use crate::sim::{Buffer, Loc, status};
    /// Turns a host address and length into a buffer and offset of the instance.
    pub(super) fn locate(host: &ReviewHost, ptr: usize, len: usize) -> Option<Loc> {
        for (buffer, bytes) in [
            (Buffer::Io, host.sim.io()),
            (Buffer::Snapshot, host.sim.snapshot_window()),
        ] {
            let start = bytes.as_ptr().addr();
            if ptr >= start && ptr.checked_add(len)? <= start + bytes.len() && !bytes.is_empty() {
                return Some(Loc {
                    buffer,
                    offset: ptr - start,
                });
            }
        }
        None
    }
    use std::sync::{Mutex, PoisonError};

    static HOST: Mutex<Option<ReviewHost>> = Mutex::new(None);
    static TABLE: Mutex<Vec<u8>> = Mutex::new(Vec::new());

    pub(super) fn with<R>(f: impl FnOnce(&mut ReviewHost) -> R) -> R {
        let mut guard = HOST.lock().unwrap_or_else(PoisonError::into_inner);
        f(guard.get_or_insert_with(ReviewHost::new))
    }

    fn addr(bytes: &[u8]) -> u32 {
        u32::try_from(bytes.as_ptr().addr()).unwrap_or(0)
    }

    fn at(ptr: u32) -> usize {
        usize::try_from(ptr).unwrap_or(usize::MAX)
    }

    fn bad(h: &mut ReviewHost) -> u32 {
        h.sim.report[4..8].copy_from_slice(&status::BAD_POINTER.to_le_bytes());
        status::BAD_POINTER
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn abi_version() -> u32 {
        sim::ABI_VERSION
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn regions_ptr() -> u32 {
        with(|h| {
            let report = h.sim.report().as_ptr().addr();
            let mut table = TABLE.lock().unwrap_or_else(PoisonError::into_inner);
            let next = h.region_table(report);
            table.resize(128, 0);
            table[..next.len().min(128)].copy_from_slice(&next[..next.len().min(128)]);
            addr(&table)
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn prepare(staged: u32, io_bytes: u32, review_bytes: u32, flags: u32) -> u32 {
        with(|h| {
            if h.sim.prepare(staged, io_bytes, review_bytes, flags) == status::OK {
                addr(h.sim.io())
            } else {
                0
            }
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn load(
        bin_ptr: u32,
        len: u32,
        _pack_ptr: u32,
        pack_len: u32,
        seed: u64,
    ) -> u32 {
        with(|h| {
            let Some(loc) = locate(h, at(bin_ptr), at(len)) else {
                return bad(h);
            };
            h.load(loc.offset, at(len), at(pack_len), seed)
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn seat_capacity() -> u32 {
        with(|h| h.sim.seat_capacity())
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn pads_ptr() -> u32 {
        with(|h| addr(h.sim.pads_mut()))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn seat_event(seat: u32, kind: u32, arg: u32) -> u32 {
        with(|h| h.sim.seat_event(seat, kind, arg))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn step(n: u32) -> u32 {
        with(|h| h.sim.step(n))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn frame_ptr() -> u32 {
        with(|h| addr(h.sim.frame()))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn snapshot_len() -> u32 {
        with(|h| h.sim.snapshot_len())
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn snapshot_into(ptr: u32) -> u32 {
        with(|h| {
            let len = at(h.sim.snapshot_len());
            match locate(h, at(ptr), len) {
                Some(loc) => h.sim.snapshot_into(loc),
                None => bad(h),
            }
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn restore_from(ptr: u32, len: u32) -> u32 {
        with(|h| match locate(h, at(ptr), at(len)) {
            Some(loc) => h.sim.restore_from(loc, at(len)),
            None => bad(h),
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn hash64() -> u64 {
        with(|h| h.sim.hash64())
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn hash_groups(out_ptr: u32) -> u32 {
        with(|h| match locate(h, at(out_ptr), 1) {
            Some(loc) => h.sim.hash_groups(loc),
            None => bad(h),
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn hash256(out_ptr: u32) -> u32 {
        with(|h| match locate(h, at(out_ptr), 32) {
            Some(loc) => h.sim.hash256(loc),
            None => bad(h),
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn query(kind: u32, args_ptr: u32, out_ptr: u32) -> u32 {
        with(
            |h| match (locate(h, at(args_ptr), 12), locate(h, at(out_ptr), 4)) {
                (Some(args), Some(out)) => h.sim.query(kind, args, out),
                _ => bad(h),
            },
        )
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn trace(tape_ptr: u32, len: u32, out_ptr: u32) -> u32 {
        with(
            |h| match (locate(h, at(tape_ptr), at(len)), locate(h, at(out_ptr), 1)) {
                (Some(tape), Some(out)) => h.sim.trace(tape, at(len), out),
                _ => bad(h),
            },
        )
    }
}

#[cfg(all(target_arch = "wasm32", feature = "review"))]
mod review_exports {
    use super::sim_exports::{locate, with};
    use crate::sim::status;

    #[unsafe(no_mangle)]
    pub extern "C" fn review_begin(cfg_ptr: u32) -> u32 {
        with(
            |h| match locate(h, usize::try_from(cfg_ptr).unwrap_or(usize::MAX), 72) {
                Some(loc) => h.begin(loc),
                None => status::BAD_POINTER,
            },
        )
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn review_poll(units: u32) -> u32 {
        with(|h| h.poll(units))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn review_out_ptr() -> u32 {
        with(|h| u32::try_from(h.region().as_ptr().addr()).unwrap_or(0))
    }
}

#[cfg(all(target_arch = "wasm32", feature = "render"))]
mod render_exports {
    use crate::render::RenderHost;
    use std::sync::{Mutex, PoisonError};

    static RENDER: Mutex<Option<RenderHost>> = Mutex::new(None);

    fn with<R>(f: impl FnOnce(&mut RenderHost) -> R) -> R {
        let mut guard = RENDER.lock().unwrap_or_else(PoisonError::into_inner);
        f(guard.get_or_insert_with(RenderHost::default))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn render_new(backend: u32) {
        with(|h| *h = RenderHost::new(backend));
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn render_in_ptr(len: u32) -> u32 {
        with(|h| u32::try_from(h.input(len).as_ptr().addr()).unwrap_or(0))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn render_frame(alpha_milli: u32) -> u32 {
        with(|h| h.frame(alpha_milli))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn render_still(width: u32, height: u32) -> u32 {
        with(|h| h.still(width, height))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn render_overlay_tokens(finish: u32) -> u32 {
        with(|h| h.overlay_tokens(finish))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn render_out_ptr() -> u32 {
        with(|h| u32::try_from(h.output().as_ptr().addr()).unwrap_or(0))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn render_pick(x: i32, y: i32, width: u32, height: u32) -> u32 {
        with(|h| h.pick(x, y, width, height))
    }
}

#[cfg(all(target_arch = "wasm32", feature = "schema"))]
mod schema_exports {
    use crate::schema::SchemaHost;
    use std::sync::{Mutex, PoisonError};

    static SCHEMA: Mutex<Option<SchemaHost>> = Mutex::new(None);

    fn with<R>(f: impl FnOnce(&mut SchemaHost) -> R) -> R {
        let mut guard = SCHEMA.lock().unwrap_or_else(PoisonError::into_inner);
        f(guard.get_or_insert_with(SchemaHost::new))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn schema_in_ptr(len: u32) -> u32 {
        with(|h| u32::try_from(h.input(len).as_ptr().addr()).unwrap_or(0))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn schema_call(op: u32) -> u32 {
        with(|h| h.call(op))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn schema_out_ptr() -> u32 {
        with(|h| u32::try_from(h.output().as_ptr().addr()).unwrap_or(0))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn schema_out_len() -> u32 {
        with(|h| u32::try_from(h.output().len()).unwrap_or(0))
    }
}

/// The C ABI of the native host library: a handle per instance and the host's own buffers.
#[cfg(not(target_arch = "wasm32"))]
pub mod c {
    use crate::review::ReviewHost;
    use crate::sim::{Buffer, Loc, TRACE_HEADER, status};
    use std::ptr;

    /// Copies `len` bytes the caller owns.
    ///
    /// # Safety
    ///
    /// `p` points at `len` readable bytes, or is null.
    unsafe fn read<'a>(p: *const u8, len: u32) -> Option<&'a [u8]> {
        if p.is_null() {
            return None;
        }
        let len = usize::try_from(len).ok()?;
        // SAFETY: the caller guarantees `len` readable bytes at `p`.
        Some(unsafe { std::slice::from_raw_parts(p, len) })
    }

    /// Copies bytes into a buffer the caller owns.
    ///
    /// # Safety
    ///
    /// `p` points at `cap` writable bytes, or is null.
    unsafe fn write(p: *mut u8, cap: u32, data: &[u8]) -> u32 {
        if p.is_null() || usize::try_from(cap).unwrap_or(0) < data.len() {
            return status::NO_ROOM;
        }
        // SAFETY: the caller guarantees `cap` writable bytes at `p`, and `data` fits.
        unsafe { ptr::copy_nonoverlapping(data.as_ptr(), p, data.len()) };
        status::OK
    }

    /// Stages bytes in `io` and gives their location.
    fn stage(h: &mut ReviewHost, data: &[u8]) -> Loc {
        if h.sim.io.len() < data.len() {
            h.sim.io.resize(data.len().next_multiple_of(16), 0);
        }
        h.sim.io[..data.len()].copy_from_slice(data);
        Loc {
            buffer: Buffer::Io,
            offset: 0,
        }
    }

    /// The scratch past the staged bytes, `room` long.
    fn scratch(h: &mut ReviewHost, after: usize, room: usize) -> Loc {
        let offset = after.next_multiple_of(16);
        if h.sim.io.len() < offset + room {
            h.sim.io.resize(offset + room, 0);
        }
        Loc {
            buffer: Buffer::Io,
            offset,
        }
    }

    /// Takes the handle back.
    ///
    /// # Safety
    ///
    /// `h` came from [`wb_new`] and hasn't been freed.
    unsafe fn host<'a>(h: *mut ReviewHost) -> Option<&'a mut ReviewHost> {
        // SAFETY: the caller guarantees `h` is a live handle or null.
        unsafe { h.as_mut() }
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn wb_new(_review: i32) -> *mut ReviewHost {
        Box::into_raw(Box::new(ReviewHost::new()))
    }

    /// # Safety
    ///
    /// `h` came from [`wb_new`] and isn't used again.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_free(h: *mut ReviewHost) {
        if !h.is_null() {
            // SAFETY: `h` came from `Box::into_raw` in `wb_new`.
            drop(unsafe { Box::from_raw(h) });
        }
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn wb_abi_version() -> u32 {
        sim::ABI_VERSION
    }

    /// The region table, valid until the next call on this handle.
    ///
    /// # Safety
    ///
    /// `h` is a live handle.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_regions_ptr(h: *mut ReviewHost) -> *const u8 {
        // SAFETY: forwarded from the caller.
        let Some(h) = (unsafe { host(h) }) else {
            return ptr::null();
        };
        let table = h.region_table(h.sim.report().as_ptr().addr());
        let loc = scratch(h, 0, table.len());
        h.sim.io[loc.offset..loc.offset + table.len()].copy_from_slice(&table);
        h.sim.io()[loc.offset..].as_ptr()
    }

    /// # Safety
    ///
    /// `h` is a live handle.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_prepare(
        h: *mut ReviewHost,
        staged: u32,
        io_bytes: u32,
        review_bytes: u32,
        flags: u32,
    ) -> u32 {
        // SAFETY: forwarded from the caller.
        unsafe { host(h) }.map_or(status::BAD_POINTER, |h| {
            h.sim.prepare(staged, io_bytes, review_bytes, flags)
        })
    }

    /// # Safety
    ///
    /// `h` is a live handle and `bin` points at `len` bytes.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_load(
        h: *mut ReviewHost,
        bin: *const u8,
        len: u32,
        _pack: *const u8,
        pack_len: u32,
        seed: u64,
    ) -> u32 {
        // SAFETY: forwarded from the caller.
        let (Some(h), Some(bytes)) = (unsafe { host(h) }, unsafe { read(bin, len) }) else {
            return status::BAD_POINTER;
        };
        let bytes = bytes.to_vec();
        let loc = stage(h, &bytes);
        h.load(
            loc.offset,
            bytes.len(),
            usize::try_from(pack_len).unwrap_or(1),
            seed,
        )
    }

    /// # Safety
    ///
    /// `h` is a live handle.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_seat_capacity(h: *const ReviewHost) -> u32 {
        // SAFETY: forwarded from the caller.
        unsafe { h.as_ref() }.map_or(0, |h| h.sim.seat_capacity())
    }

    /// # Safety
    ///
    /// `h` is a live handle.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_pads_ptr(h: *mut ReviewHost) -> *mut u8 {
        // SAFETY: forwarded from the caller.
        unsafe { host(h) }.map_or(ptr::null_mut(), |h| h.sim.pads_mut().as_mut_ptr())
    }

    /// # Safety
    ///
    /// `h` is a live handle.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_seat_event(
        h: *mut ReviewHost,
        seat: u32,
        kind: u32,
        arg: u32,
    ) -> u32 {
        // SAFETY: forwarded from the caller.
        unsafe { host(h) }.map_or(status::BAD_POINTER, |h| h.sim.seat_event(seat, kind, arg))
    }

    /// # Safety
    ///
    /// `h` is a live handle.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_step(h: *mut ReviewHost, n: u32) -> u32 {
        // SAFETY: forwarded from the caller.
        unsafe { host(h) }.map_or(4 << 16, |h| h.sim.step(n))
    }

    /// # Safety
    ///
    /// `h` is a live handle.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_frame_ptr(h: *const ReviewHost) -> *const u8 {
        // SAFETY: forwarded from the caller.
        unsafe { h.as_ref() }.map_or(ptr::null(), |h| h.sim.frame().as_ptr())
    }

    /// # Safety
    ///
    /// `h` is a live handle.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_snapshot_len(h: *const ReviewHost) -> u32 {
        // SAFETY: forwarded from the caller.
        unsafe { h.as_ref() }.map_or(0, |h| h.sim.snapshot_len())
    }

    /// # Safety
    ///
    /// `h` is a live handle and `out` points at `cap` writable bytes.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_snapshot_into(h: *mut ReviewHost, out: *mut u8, cap: u32) -> u32 {
        // SAFETY: forwarded from the caller.
        let Some(h) = (unsafe { host(h) }) else {
            return status::BAD_POINTER;
        };
        let snap = h.sim.game.as_ref().map(sim::Game::snapshot);
        // SAFETY: forwarded from the caller.
        snap.map_or(status::NOT_LOADED, |s| unsafe { write(out, cap, &s) })
    }

    /// # Safety
    ///
    /// `h` is a live handle and `snap` points at `len` bytes.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_restore_from(h: *mut ReviewHost, snap: *const u8, len: u32) -> u32 {
        // SAFETY: forwarded from the caller.
        let (Some(h), Some(bytes)) = (unsafe { host(h) }, unsafe { read(snap, len) }) else {
            return status::BAD_POINTER;
        };
        let bytes = bytes.to_vec();
        let loc = stage(h, &bytes);
        h.sim.restore_from(loc, bytes.len())
    }

    /// # Safety
    ///
    /// `h` is a live handle.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_hash64(h: *const ReviewHost) -> u64 {
        // SAFETY: forwarded from the caller.
        unsafe { h.as_ref() }.map_or(0, |h| h.sim.hash64())
    }

    /// Runs an export that writes into `io` scratch, then copies the result out.
    ///
    /// # Safety
    ///
    /// `out` points at `cap` writable bytes.
    unsafe fn through(
        h: &mut ReviewHost,
        room: usize,
        out: *mut u8,
        cap: u32,
        f: impl FnOnce(&mut ReviewHost, Loc) -> u32,
    ) -> u32 {
        let loc = scratch(h, h.sim.io.len(), room);
        let code = f(h, loc);
        if code != status::OK {
            return code;
        }
        let data = h.sim.io[loc.offset..loc.offset + room].to_vec();
        // SAFETY: forwarded from the caller.
        unsafe { write(out, cap, &data) }
    }

    /// # Safety
    ///
    /// `h` is a live handle and `out` points at `cap` writable bytes.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_hash_groups(h: *mut ReviewHost, out: *mut u8, cap: u32) -> u32 {
        // SAFETY: forwarded from the caller.
        let Some(h) = (unsafe { host(h) }) else {
            return status::BAD_POINTER;
        };
        let room = 8 + 16 * h.sim.game.as_ref().map_or(0, |g| g.hash_groups().len());
        // SAFETY: forwarded from the caller.
        unsafe { through(h, room, out, cap, |h, loc| h.sim.hash_groups(loc)) }
    }

    /// # Safety
    ///
    /// `h` is a live handle and `out` points at 32 writable bytes.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_hash256(h: *mut ReviewHost, out: *mut u8) -> u32 {
        // SAFETY: forwarded from the caller.
        let Some(h) = (unsafe { host(h) }) else {
            return status::BAD_POINTER;
        };
        // SAFETY: forwarded from the caller.
        unsafe { through(h, 32, out, 32, |h, loc| h.sim.hash256(loc)) }
    }

    /// # Safety
    ///
    /// `h` is a live handle, `args` points at 12 bytes and `out` at 4 writable bytes.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_query(
        h: *mut ReviewHost,
        kind: u32,
        args: *const u8,
        out: *mut u8,
    ) -> u32 {
        // SAFETY: forwarded from the caller.
        let (Some(h), Some(bytes)) = (unsafe { host(h) }, unsafe { read(args, 12) }) else {
            return status::BAD_POINTER;
        };
        let bytes = bytes.to_vec();
        let args = stage(h, &bytes);
        // SAFETY: forwarded from the caller.
        unsafe { through(h, 4, out, 4, |h, loc| h.sim.query(kind, args, loc)) }
    }

    /// # Safety
    ///
    /// `h` is a live handle, `tape` points at `len` bytes and `out` at `cap` writable bytes.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_trace(
        h: *mut ReviewHost,
        tape: *const u8,
        len: u32,
        out: *mut u8,
        cap: u32,
    ) -> u32 {
        // SAFETY: forwarded from the caller.
        let (Some(h), Some(bytes)) = (unsafe { host(h) }, unsafe { read(tape, len) }) else {
            return status::BAD_POINTER;
        };
        let bytes = bytes.to_vec();
        let loc = stage(h, &bytes);
        let room = usize::try_from(cap).unwrap_or(0);
        let o = scratch(h, bytes.len(), room.max(4));
        h.sim.io[o.offset..o.offset + 4].fill(0xFF);
        let code = h.sim.trace_within(loc, bytes.len(), o, room);
        let trace = &h.sim.io[o.offset..];
        if trace[..4] != code.to_le_bytes() {
            return code;
        }
        let run = u32::from_le_bytes([trace[4], trace[5], trace[6], trace[7]]);
        let len = usize::try_from(run).map_or(usize::MAX, |n| 8 * n + TRACE_HEADER);
        let data = trace[..len.min(trace.len())].to_vec();
        // SAFETY: forwarded from the caller.
        match unsafe { write(out, cap, &data) } {
            status::OK => code,
            failed => failed,
        }
    }

    /// # Safety
    ///
    /// `h` is a live handle and `cfg` points at `len` bytes.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_review_begin(h: *mut ReviewHost, cfg: *const u8, len: u32) -> u32 {
        // SAFETY: forwarded from the caller.
        let (Some(h), Some(bytes)) = (unsafe { host(h) }, unsafe { read(cfg, len) }) else {
            return status::BAD_POINTER;
        };
        let bytes = bytes.to_vec();
        let loc = stage(h, &bytes);
        h.begin(loc)
    }

    /// # Safety
    ///
    /// `h` is a live handle.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_review_poll(h: *mut ReviewHost, units: u32) -> u32 {
        // SAFETY: forwarded from the caller.
        unsafe { host(h) }.map_or(0, |h| h.poll(units))
    }

    /// # Safety
    ///
    /// `h` is a live handle.
    #[unsafe(no_mangle)]
    pub unsafe extern "C" fn wb_review_out_ptr(h: *const ReviewHost) -> *const u8 {
        // SAFETY: forwarded from the caller.
        unsafe { h.as_ref() }.map_or(ptr::null(), |h| h.region().as_ptr())
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn drives_a_game_through_the_c_abi() {
            let json = include_str!("../../../harness/corpus/recipes/skeleton-win.json");
            let bin = crate::native::recipe_binary(json).unwrap();
            let len = u32::try_from(bin.len()).unwrap();
            let h = wb_new(1);
            // SAFETY: `h` is live until `wb_free`, and every buffer is the size passed.
            unsafe {
                assert_eq!(wb_abi_version(), 1);
                assert_eq!(wb_prepare(h, len, 4096, 70_000, 0), 0);
                assert_eq!(wb_load(h, bin.as_ptr(), len, ptr::null(), 0, 7), 0);
                assert!(!wb_regions_ptr(h).is_null());
                assert_eq!(wb_seat_capacity(h), 1);
                assert!(!wb_pads_ptr(h).is_null());
                assert_eq!(wb_seat_event(h, 0, 1, 0), 0);
                assert!(!wb_frame_ptr(h).is_null());
                let n = wb_snapshot_len(h);
                let mut snap = vec![0u8; usize::try_from(n).unwrap()];
                assert_eq!(wb_snapshot_into(h, snap.as_mut_ptr(), n), 0);
                assert_eq!(wb_snapshot_into(h, snap.as_mut_ptr(), 1), status::NO_ROOM);
                assert_eq!(wb_step(h, 1), 1 | (2 << 16));
                assert_ne!(wb_hash64(h), 0);
                let mut out = [0u8; 256];
                assert_eq!(wb_hash_groups(h, out.as_mut_ptr(), 256), 0);
                assert_eq!(wb_hash256(h, out.as_mut_ptr()), 0);
                let args = [0u8; 12];
                assert_eq!(wb_query(h, 1, args.as_ptr(), out.as_mut_ptr()), 0);
                assert_eq!(wb_restore_from(h, snap.as_ptr(), n), 0);
                let mut v1 = sim::Tape::new((*h).sim.game.as_ref().unwrap());
                v1.steps.push(sim::TapeStep {
                    events: vec![sim::TapeEvent {
                        seat: 0,
                        kind: sim::JOIN,
                        arg: 0,
                    }],
                    pads: vec![0; 16],
                });
                let tape = v1.encode();
                let tlen = u32::try_from(tape.len()).unwrap();
                let t = wb_new(1);
                assert_eq!(wb_prepare(t, len, 4096, 70_000, 0), 0);
                assert_eq!(wb_load(t, bin.as_ptr(), len, ptr::null(), 0, 7), 0);
                assert_eq!(
                    wb_trace(t, tape.as_ptr(), tlen, out.as_mut_ptr(), 63) & 0xFFFF,
                    status::NO_ROOM
                );
                assert_eq!(
                    wb_trace(t, ptr::null(), tlen, out.as_mut_ptr(), 64),
                    status::BAD_POINTER
                );
                assert_eq!(wb_trace(t, tape.as_ptr(), tlen, out.as_mut_ptr(), 64), 0);
                assert_eq!(out[..10], [0, 0, 0, 0, 1, 0, 0, 0, 2, 0]);
                assert_ne!(out[56..64], [0; 8]);
                assert_eq!(
                    wb_trace(t, tape.as_ptr(), tlen, out.as_mut_ptr(), 64) & 0xFFFF,
                    status::TRACE_NOT_FRESH
                );
                wb_free(t);
                assert_eq!(wb_review_begin(h, args.as_ptr(), 12), status::REVIEW_CONFIG);
                assert_eq!(wb_review_poll(h, 1) & 0xFF, 3);
                assert!(!wb_review_out_ptr(h).is_null());
                assert_eq!(
                    wb_load(h, ptr::null(), 0, ptr::null(), 0, 0),
                    status::BAD_POINTER
                );
                wb_free(h);
                wb_free(ptr::null_mut());
                assert_eq!(wb_step(ptr::null_mut(), 1), 4 << 16);
                assert_eq!(wb_hash64(ptr::null()), 0);
                assert!(wb_regions_ptr(ptr::null_mut()).is_null());
            }
        }
    }
}
