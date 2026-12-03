//! Content hashes for portable prepared caches (Plan/24 §6.6, WP-WEB-23): `assets.fingerprint_mode = "content"`.
//!
//! [`stamp_vfs`] hashes the bytes of every file the VFS serves (`Vfs::iter()`: the Resource files that no override
//! shadows, plus the override files) and stamps the result into the index ([`Vfs::stamp_content`]). From then on
//! every fingerprint that is built on [`crate::fp::file_fp`] or on the data fingerprint (`SourceRecord`s,
//! `vfs_tree_digest`) is the content form: size and mtime are not hashed, so a prepared `cache/` directory
//! survives a `cp -r` of the tree (the copy gets new mtimes). The stamp must run BEFORE `flyff_data::load_all`
//! (the data fingerprint copies the records); `flyff-server`'s `data_load::open_vfs` calls it right after the index
//! is built.
//!
//! The expensive part is the first start on a tree nobody hashed before (≈ 1.9 GB on the real data). The result is
//! memoised in `cache/index/content-hashes.bin` keyed by `(path, layer, size, mtime_ns)`: a second start on the
//! same tree reads no file, and a start on a copy re-hashes every file once (the copy's mtimes differ) and rewrites
//! the memo. The file is only a memo:
//!
//! ```text
//! "FCH1"  u32 count (LE)
//! count x { u16 path length, UTF-8 path, u8 layer (0 Resource / 1 Override), u64 size, i64 mtime_ns, u64 hash }
//! u64 xxh3_64 of everything before it
//! ```
//!
//! Rows are sorted by `(layer, path)`. ANY defect (missing file, wrong magic, truncation, a bad checksum, a count
//! that does not fit the bytes, trailing bytes) reads as an empty index: never an error, never a panic. A file
//! that cannot be read is not an error either: one `warn!` names it and its entry stays unstamped (its
//! `file_fp` falls back to the `F1` stat form, a distinct tag). A file whose length differs from the indexed size
//! while it is read is hashed as read and not memoised.

use crate::cache::Cache;
use crate::error::AssetError;
use flyff_common::rt::MonoClock;
use flyff_vfs::{Layer, Vfs};
use std::collections::BTreeMap;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use xxhash_rust::xxh3::{Xxh3, xxh3_64};

/// The memo file, relative to the cache root.
pub const INDEX_FILE: &str = "index/content-hashes.bin";
/// The first four bytes of the memo file.
const MAGIC: &[u8; 4] = b"FCH1";
/// The read buffer of one hashing thread.
const BUFFER: usize = 1 << 20;
/// The smallest possible row: `u16` length, an empty path, layer, size, mtime, hash.
const MIN_ROW: usize = 2 + 1 + 8 + 8 + 8;

/// What [`stamp_vfs`] did (logged by `data_load::log_report`, printed by `flyff check` and `flyff prepare`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct StampReport {
    /// Files of `Vfs::iter()` (the files that are fingerprinted).
    pub files: usize,
    /// Files whose bytes were read and hashed.
    pub hashed: usize,
    /// Files whose hash came from the memo (same path, layer, size and mtime).
    pub reused: usize,
    /// Files that could not be read: left unstamped (counted in `files`, not in `hashed`).
    pub unreadable: usize,
    /// Bytes read for `hashed`.
    pub bytes_hashed: u64,
    /// Wall time of the whole stamp in milliseconds.
    pub ms: u64,
}

/// One memo row's key: the layer byte (0 Resource / 1 Override) and the normalised path.
type RowKey = (u8, String);

/// The value half of a row.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Row {
    size: u64,
    mtime_ns: i64,
    hash: u64,
}

/// The memo: `(layer, path)` to `(size, mtime_ns, hash)`.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ContentIndex {
    rows: BTreeMap<RowKey, Row>,
}

fn layer_byte(l: Layer) -> u8 {
    match l {
        Layer::Resource => 0,
        Layer::Override => 1,
    }
}

impl ContentIndex {
    /// An empty memo.
    pub fn new() -> ContentIndex {
        ContentIndex::default()
    }

    /// Number of rows.
    pub fn len(&self) -> usize {
        self.rows.len()
    }

    /// `true` for an empty memo.
    pub fn is_empty(&self) -> bool {
        self.rows.is_empty()
    }

    /// The memoised hash of a file with exactly this size and mtime, if any.
    pub fn get(&self, layer: Layer, path: &str, size: u64, mtime_ns: i64) -> Option<u64> {
        self.rows
            .get(&(layer_byte(layer), path.to_owned()))
            .filter(|r| r.size == size && r.mtime_ns == mtime_ns)
            .map(|r| r.hash)
    }

    /// Adds (or replaces) a row.
    pub fn insert(&mut self, layer: Layer, path: &str, size: u64, mtime_ns: i64, hash: u64) {
        self.rows.insert(
            (layer_byte(layer), path.to_owned()),
            Row {
                size,
                mtime_ns,
                hash,
            },
        );
    }

    /// The file bytes (sorted by `(layer, path)`, checksum last).
    pub fn to_bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(8 + self.rows.len() * 48);
        out.extend_from_slice(MAGIC);
        out.extend_from_slice(
            &u32::try_from(self.rows.len())
                .unwrap_or(u32::MAX)
                .to_le_bytes(),
        );
        for ((layer, path), r) in &self.rows {
            // a path longer than u16::MAX cannot be a VFS key; such a row is simply not memoised
            let Ok(len) = u16::try_from(path.len()) else {
                continue;
            };
            out.extend_from_slice(&len.to_le_bytes());
            out.extend_from_slice(path.as_bytes());
            out.push(*layer);
            out.extend_from_slice(&r.size.to_le_bytes());
            out.extend_from_slice(&r.mtime_ns.to_le_bytes());
            out.extend_from_slice(&r.hash.to_le_bytes());
        }
        let sum = xxh3_64(&out);
        out.extend_from_slice(&sum.to_le_bytes());
        out
    }

    /// Parses a memo file. `None` for ANY defect (the caller treats it as an empty index).
    pub fn parse(bytes: &[u8]) -> Option<ContentIndex> {
        let body_len = bytes.len().checked_sub(8)?;
        let body = bytes.get(..body_len)?;
        let sum = u64::from_le_bytes(bytes.get(body_len..)?.try_into().ok()?);
        if xxh3_64(body) != sum {
            return None;
        }
        let mut cur = Cursor { rest: body };
        if cur.take(4)? != MAGIC {
            return None;
        }
        let count = usize::try_from(u32::from_le_bytes(cur.take(4)?.try_into().ok()?)).ok()?;
        // a count that cannot fit the remaining bytes is a defect (and must not drive an allocation)
        if count > cur.rest.len() / MIN_ROW {
            return None;
        }
        let mut rows = BTreeMap::new();
        for _ in 0..count {
            let len = usize::from(u16::from_le_bytes(cur.take(2)?.try_into().ok()?));
            let path = std::str::from_utf8(cur.take(len)?).ok()?.to_owned();
            let layer = *cur.take(1)?.first()?;
            if layer > 1 {
                return None;
            }
            let size = u64::from_le_bytes(cur.take(8)?.try_into().ok()?);
            let mtime_ns = i64::from_le_bytes(cur.take(8)?.try_into().ok()?);
            let hash = u64::from_le_bytes(cur.take(8)?.try_into().ok()?);
            rows.insert(
                (layer, path),
                Row {
                    size,
                    mtime_ns,
                    hash,
                },
            );
        }
        // no trailing bytes between the last row and the checksum
        if !cur.rest.is_empty() {
            return None;
        }
        Some(ContentIndex { rows })
    }

    /// Reads the memo at `path`: a missing or defective file is an empty index (the second value says whether a
    /// valid file was read).
    pub fn load(path: &Path) -> (ContentIndex, bool) {
        match fs::read(path) {
            Ok(bytes) => match ContentIndex::parse(&bytes) {
                Some(i) => (i, true),
                None => {
                    tracing::warn!(file = %path.display(), "content-hashes.bin is damaged: every file is hashed again");
                    (ContentIndex::new(), false)
                }
            },
            Err(e) if e.kind() == io::ErrorKind::NotFound => (ContentIndex::new(), false),
            Err(e) => {
                tracing::warn!(file = %path.display(), "content-hashes.bin cannot be read ({e}): every file is hashed again");
                (ContentIndex::new(), false)
            }
        }
    }
}

/// A forward-only reader that never indexes out of range.
struct Cursor<'a> {
    rest: &'a [u8],
}

impl<'a> Cursor<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let head = self.rest.get(..n)?;
        self.rest = self.rest.get(n..)?;
        Some(head)
    }
}

/// One file to look at.
struct Item {
    layer: Layer,
    path: String,
    real: PathBuf,
    size: u64,
    mtime_ns: i64,
}

/// What hashing one file gave.
enum Hashed {
    /// The hash and the number of bytes read.
    Ok { hash: u64, bytes: u64 },
    /// The file could not be opened or read.
    Unreadable(io::Error),
}

/// Streams `path` through `xxh3_64` with `buf` (the same value as `xxh3_64` of the whole file).
fn hash_file(path: &Path, buf: &mut [u8]) -> Hashed {
    let mut f = match fs::File::open(path) {
        Ok(f) => f,
        Err(e) => return Hashed::Unreadable(e),
    };
    let mut h = Xxh3::new();
    let mut bytes = 0u64;
    loop {
        match f.read(buf) {
            Ok(0) => break,
            Ok(n) => {
                if let Some(chunk) = buf.get(..n) {
                    h.update(chunk);
                }
                bytes += n as u64;
            }
            Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
            Err(e) => return Hashed::Unreadable(e),
        }
    }
    Hashed::Ok {
        hash: h.digest(),
        bytes,
    }
}

/// Hashes the files of `todo` on `threads` threads; the result is in the order of `todo`.
fn hash_all(todo: &[Item], threads: usize) -> Vec<Hashed> {
    let total = todo.len();
    let next = AtomicUsize::new(0);
    let done = AtomicUsize::new(0);
    let workers = threads.clamp(1, total.max(1));
    let mut parts: Vec<Vec<(usize, Hashed)>> = Vec::new();
    std::thread::scope(|scope| {
        let handles: Vec<_> = (0..workers)
            .map(|_| {
                scope.spawn(|| {
                    let mut buf = vec![0u8; BUFFER];
                    let mut mine = Vec::new();
                    loop {
                        let i = next.fetch_add(1, Ordering::Relaxed);
                        let Some(item) = todo.get(i) else { break };
                        mine.push((i, hash_file(&item.real, &mut buf)));
                        let n = done.fetch_add(1, Ordering::Relaxed) + 1;
                        // progress at every 10 % of the files to hash
                        if n * 10 / total != (n - 1) * 10 / total {
                            tracing::info!(
                                "content hashes: {} % ({n} of {total} files)",
                                n * 100 / total
                            );
                        }
                    }
                    mine
                })
            })
            .collect();
        for h in handles {
            match h.join() {
                Ok(v) => parts.push(v),
                Err(_) => {
                    tracing::error!("a content-hash thread panicked; its files stay unstamped")
                }
            }
        }
    });
    let mut out: Vec<Option<Hashed>> = (0..total).map(|_| None).collect();
    for (i, r) in parts.into_iter().flatten() {
        if let Some(slot) = out.get_mut(i) {
            *slot = Some(r);
        }
    }
    out.into_iter()
        .map(|o| {
            o.unwrap_or_else(|| Hashed::Unreadable(io::Error::other("the hashing thread panicked")))
        })
        .collect()
}

/// Stamps `vfs` with the content hashes of the files it serves (see the module doc). `cache_dir` is the cache root
/// (`paths.cache_dir`); its layout is created through [`Cache::ensure_layout`] first, so a foreign non-empty directory
/// is an error here with the text `Cache::open` gives. `threads` is the number of hashing threads (at least 1).
pub fn stamp_vfs(
    vfs: &mut Vfs,
    cache_dir: &Path,
    threads: usize,
) -> Result<StampReport, AssetError> {
    let clock = MonoClock::start();
    Cache::ensure_layout(cache_dir)?;
    let index_path = cache_dir.join(INDEX_FILE);
    let (memo, file_ok) = ContentIndex::load(&index_path);

    // the files that are fingerprinted: Vfs::iter() (an override wins over the Resource file it shadows)
    let items: Vec<Item> = vfs
        .iter()
        .map(|e| Item {
            layer: e.layer,
            path: e.path.as_str().to_owned(),
            real: e.real.clone(),
            size: e.size,
            mtime_ns: e.mtime_ns,
        })
        .collect();

    let mut report = StampReport {
        files: items.len(),
        ..StampReport::default()
    };
    // the memo hits, and the files that have to be read
    let mut stamps: BTreeMap<RowKey, u64> = BTreeMap::new();
    let mut fresh = ContentIndex::new();
    let mut todo: Vec<Item> = Vec::new();
    for it in items {
        match memo.get(it.layer, &it.path, it.size, it.mtime_ns) {
            Some(hash) => {
                report.reused += 1;
                stamps.insert((layer_byte(it.layer), it.path.clone()), hash);
                fresh.insert(it.layer, &it.path, it.size, it.mtime_ns, hash);
            }
            None => todo.push(it),
        }
    }

    if !todo.is_empty() {
        tracing::info!(
            "content hashes: reading {} of {} files ({} reused from the memo)",
            todo.len(),
            report.files,
            report.reused
        );
        let results = hash_all(&todo, threads);
        for (it, r) in todo.iter().zip(results) {
            match r {
                Hashed::Ok { hash, bytes } => {
                    report.hashed += 1;
                    report.bytes_hashed += bytes;
                    stamps.insert((layer_byte(it.layer), it.path.clone()), hash);
                    // a file whose length differs from the indexed size changed under us: hashed as read, not memoised
                    if bytes == it.size {
                        fresh.insert(it.layer, &it.path, it.size, it.mtime_ns, hash);
                    }
                }
                Hashed::Unreadable(e) => {
                    report.unreadable += 1;
                    tracing::warn!(file = %it.real.display(), "cannot read for the content hash ({e}): the file stays unstamped (stat fingerprint)");
                }
            }
        }
    }

    vfs.stamp_content(|e| {
        stamps
            .get(&(layer_byte(e.layer), e.path.as_str().to_owned()))
            .copied()
    });

    // the memo is rewritten only when something changed (a defective file counts as changed)
    let changed = fresh != memo || (!file_ok && !fresh.is_empty());
    if changed && let Err(e) = write_index(cache_dir, &fresh) {
        tracing::warn!(file = %index_path.display(), "content-hashes.bin was not written ({e}); the next start hashes again");
    }
    report.ms = clock.now_ns() / 1_000_000;
    Ok(report)
}

/// Writes the memo through `tmp/<pid>-content-hashes.tmp` (the naming `Cache::clean_tmp` expects) and renames it.
fn write_index(cache_dir: &Path, index: &ContentIndex) -> io::Result<()> {
    let tmp = cache_dir
        .join("tmp")
        .join(format!("{}-content-hashes.tmp", std::process::id()));
    let target = cache_dir.join(INDEX_FILE);
    let result = (|| {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(&index.to_bytes())?;
        f.sync_data()?;
        drop(f);
        fs::rename(&tmp, &target)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}
