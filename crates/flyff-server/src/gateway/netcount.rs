//! Per-socket packet counters (Plan/10 §7.4 "per-connection packet counters", F-016; WP-OPS-18): for one
//! WebSocket the messages and bytes received and sent, the drops per [`DropReason`] and a per-envelope-tag table
//! in each direction. The shape is the debugging aid of the original server, which listed the players sorted by
//! the bytes they sent and, per player, the packet headers sorted by bytes (the C++ `Source/CACHESERVER/
//! packetlog.cpp`, a debug build only, counting received packets only); the rewrite adds the server-to-client
//! side and has no reset: the counters live and die with the socket (a re-attach is a new socket), the process
//! totals are Prometheus counters ([`super::stats::GatewayStats`]).
//!
//! A [`SessionNet`] lives in the socket's [`super::SinkShared`], which the reader loop, the writer task and
//! `SessionMeta` (the admin side) already share. The reader calls [`SessionNet::record_in`] and
//! [`SessionNet::record_dropped`]; the writer calls [`SessionNet::record_out`] once per frame, before the write
//! (a client can never have received a frame the counter has not seen). The per-tag maps are sparse (a few
//! entries for a typical session, never more than the two generated tables), so a lock per message costs nothing
//! at the <= 60 messages per second a socket may send.

use super::pipeline::DropReason;
use super::stats::GatewayStats;
use flyff_proto::{CLIENT_MSG_NAMES, ClientCase, SERVER_MSG_NAMES, scan_batch};
use parking_lot::Mutex;
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU64, Ordering};

/// Messages and bytes of one envelope tag.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TagStat {
    /// Messages seen.
    pub msgs: u64,
    /// Bytes: the WebSocket message size for a client message, the wire size of the entry (key, length prefix and
    /// body) for a server message.
    pub bytes: u64,
}

/// The counters of one socket.
#[derive(Debug, Default)]
pub struct SessionNet {
    msgs_in: AtomicU64,
    bytes_in: AtomicU64,
    batches_out: AtomicU64,
    msgs_out: AtomicU64,
    bytes_out: AtomicU64,
    dropped_in: [AtomicU64; DropReason::COUNT],
    tags_in: Mutex<BTreeMap<u16, TagStat>>,
    tags_out: Mutex<BTreeMap<u16, TagStat>>,
}

/// The scalar counters of one socket (no per-tag tables: cheap to copy for a list of sessions).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct NetTotals {
    /// Client messages that passed the inbound pipeline.
    pub msgs_in: u64,
    /// Bytes of those messages (the WebSocket message sizes).
    pub bytes_in: u64,
    /// `ServerBatch` frames written (counted when the writer takes them from the queue).
    pub batches_out: u64,
    /// Server messages in those frames whose tag is in the generated table.
    pub msgs_out: u64,
    /// Bytes of those frames: more than the per-tag bytes by the `server_frame` tail of each frame (<= 11 bytes).
    pub bytes_out: u64,
    /// Drops per [`DropReason`] (index = value).
    pub dropped: [u64; DropReason::COUNT],
}

impl NetTotals {
    /// Bytes in both directions (the sort key of the session list).
    pub fn bytes_total(&self) -> u64 {
        self.bytes_in.saturating_add(self.bytes_out)
    }
}

/// One row of a per-tag table.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TagRow {
    /// The envelope oneof tag.
    pub tag: u16,
    /// The message name of the generated table.
    pub msg: &'static str,
    /// Messages seen.
    pub msgs: u64,
    /// Bytes.
    pub bytes: u64,
}

/// A copy of everything a [`SessionNet`] holds. The tables are sorted by bytes descending, then tag ascending.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SessionNetSnapshot {
    /// The scalar counters.
    pub totals: NetTotals,
    /// Client messages by tag.
    pub tags_in: Vec<TagRow>,
    /// Server messages by tag.
    pub tags_out: Vec<TagRow>,
}

/// The name of `tag` in a generated table (ascending tags), `"?"` outside it.
fn name_in(table: &'static [(u32, &'static str)], tag: u16) -> &'static str {
    table
        .binary_search_by_key(&u32::from(tag), |(t, _)| *t)
        .ok()
        .and_then(|i| table.get(i))
        .map_or("?", |(_, n)| *n)
}

/// The rows of one map, biggest first (ties: lower tag first).
fn rows_of(map: &BTreeMap<u16, TagStat>, table: &'static [(u32, &'static str)]) -> Vec<TagRow> {
    let mut rows: Vec<TagRow> = map
        .iter()
        .map(|(tag, s)| TagRow {
            tag: *tag,
            msg: name_in(table, *tag),
            msgs: s.msgs,
            bytes: s.bytes,
        })
        .collect();
    rows.sort_by(|a, b| b.bytes.cmp(&a.bytes).then(a.tag.cmp(&b.tag)));
    rows
}

impl SessionNet {
    /// Counts one client message that passed the inbound pipeline; `len` is the WebSocket message size (the unit
    /// of `flyff_inbound_bytes_total`).
    pub fn record_in(&self, case: ClientCase, len: usize) {
        self.msgs_in.fetch_add(1, Ordering::Relaxed);
        self.bytes_in.fetch_add(len as u64, Ordering::Relaxed);
        if let Ok(tag) = u16::try_from(case.tag()) {
            let mut map = self.tags_in.lock();
            let row = map.entry(tag).or_default();
            row.msgs += 1;
            row.bytes += len as u64;
        }
    }

    /// Counts a message or frame dropped for `reason` (the same call sites as the process counter).
    pub fn record_dropped(&self, reason: DropReason) {
        if let Some(c) = self.dropped_in.get(reason as usize) {
            c.fetch_add(1, Ordering::Relaxed);
        }
    }

    /// Counts one outbound `ServerBatch` frame: the frame itself, and every message in it whose oneof tag is in
    /// the generated table, per tag here and in `stats` (one lock for the whole frame). An entry with a tag
    /// outside the table (and the bytes after a malformed one) is not counted per tag. Returns the number of
    /// messages counted.
    pub fn record_out(&self, frame: &[u8], stats: &GatewayStats) -> usize {
        self.batches_out.fetch_add(1, Ordering::Relaxed);
        self.bytes_out
            .fetch_add(frame.len() as u64, Ordering::Relaxed);
        stats.record_frame_out(frame.len());
        let mut counted = 0usize;
        {
            let mut map = self.tags_out.lock();
            scan_batch(frame, |tag, size| {
                if !stats.record_msg_out(tag) {
                    return;
                }
                if let Ok(key) = u16::try_from(tag) {
                    let row = map.entry(key).or_default();
                    row.msgs += 1;
                    row.bytes += size as u64;
                    counted += 1;
                }
            });
        }
        self.msgs_out.fetch_add(counted as u64, Ordering::Relaxed);
        counted
    }

    /// The scalar counters (no lock).
    pub fn totals(&self) -> NetTotals {
        NetTotals {
            msgs_in: self.msgs_in.load(Ordering::Relaxed),
            bytes_in: self.bytes_in.load(Ordering::Relaxed),
            batches_out: self.batches_out.load(Ordering::Relaxed),
            msgs_out: self.msgs_out.load(Ordering::Relaxed),
            bytes_out: self.bytes_out.load(Ordering::Relaxed),
            dropped: std::array::from_fn(|i| {
                self.dropped_in
                    .get(i)
                    .map_or(0, |c| c.load(Ordering::Relaxed))
            }),
        }
    }

    /// Everything, copied under the locks.
    pub fn snapshot(&self) -> SessionNetSnapshot {
        let tags_in = rows_of(&self.tags_in.lock(), CLIENT_MSG_NAMES);
        let tags_out = rows_of(&self.tags_out.lock(), SERVER_MSG_NAMES);
        SessionNetSnapshot {
            totals: self.totals(),
            tags_in,
            tags_out,
        }
    }
}
