//! `GET /admin/api/netstats[?session=<id>&limit=<n>]`: the network statistics of the gateway (Plan/10 §7.4 and §13.2,
//! F-016; WP-OPS-18). Read-only, capability `view.players`, no audit line. The answer is built by hand like
//! `sessions` (no ts-rs DTO), from the counters that the gateway keeps anyway: the process totals of
//! [`GatewayStats`] and the per-socket [`SessionNetSnapshot`] of every live session.
//!
//! Without `session`: `{totals, client_msgs, server_msgs, sessions}`. `totals` holds the live session count,
//! the messages and bytes in both directions, the drops per reason and the kicks per `KickReason` since the
//! process started (closed sessions included); `client_msgs` / `server_msgs` list the message types seen at
//! least once; `sessions` is one record per live socket, biggest byte total first (the player list of the
//! original's packet log), cut to `limit`. With `session=<id>`: that record plus its two per-tag tables
//! (`in`, `out`), each sorted by bytes descending, then tag ascending. The peer address is PII and appears only
//! for a caller with `view.pii`, as in `sessions`.

use super::auth::Who;
use super::caps::Cap;
use super::ops::AdminOps;
use crate::gateway::netcount::{SessionNet, SessionNetSnapshot, TagRow};
use crate::gateway::pipeline::DropReason;
use crate::gateway::{GatewayStats, StatsSnapshot};
use axum::extract::{RawQuery, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use flyff_common::SessionId;
use flyff_common::rt::KickReason;
use serde_json::{Map, Value, json};
use std::sync::Arc;

/// Session rows when `limit` is not given (the original printed the detail of its first 100 players).
pub const DEFAULT_LIMIT: usize = 100;
/// The largest `limit` taken.
pub const MAX_LIMIT: usize = 10_000;

/// The parsed query string.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct NetstatsQuery {
    /// `session=<id>`: one socket with its tables.
    pub session: Option<u64>,
    /// `limit=<n>` clamped to `1..=`[`MAX_LIMIT`].
    pub limit: usize,
}

/// Parses `session` and `limit` by hand (so that the error is the JSON envelope, not axum's text); unknown keys
/// are ignored, the last of a repeated key wins. `Err` carries the detail of the `400`.
pub fn parse_query(raw: Option<&str>) -> Result<NetstatsQuery, String> {
    let mut q = NetstatsQuery {
        session: None,
        limit: DEFAULT_LIMIT,
    };
    for pair in raw.unwrap_or("").split('&').filter(|p| !p.is_empty()) {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        match key {
            "session" => {
                q.session = Some(
                    value
                        .parse::<u64>()
                        .map_err(|_| format!("session must be a session id, got `{value}`"))?,
                );
            }
            "limit" => {
                let n = value
                    .parse::<u64>()
                    .map_err(|_| format!("limit must be a number, got `{value}`"))?;
                q.limit = usize::try_from(n).unwrap_or(MAX_LIMIT).clamp(1, MAX_LIMIT);
            }
            _ => {}
        }
    }
    Ok(q)
}

/// One live socket as the answer shows it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SessionRow {
    /// The session id.
    pub id: u64,
    /// `connected`, `char_select`, `entering`, `in_world` or `leaving`.
    pub state: &'static str,
    /// The account name once `Hello` succeeded (resolved like `/admin/api/sessions`).
    pub account: Option<String>,
    /// Seconds since the upgrade.
    pub age_s: u64,
    /// Bytes waiting in the outbound queue.
    pub queued_bytes: usize,
    /// The peer address (shown only with `view.pii`).
    pub peer: String,
    /// The packet counters; the tables are empty in a row of the session list.
    pub net: SessionNetSnapshot,
}

/// `{size, text, rate, decode, len, state}`.
pub fn dropped_json(dropped: &[u64; DropReason::COUNT]) -> Value {
    let mut m = Map::new();
    for r in DropReason::ALL {
        m.insert(
            r.label().to_owned(),
            dropped.get(r as usize).copied().unwrap_or(0).into(),
        );
    }
    Value::Object(m)
}

/// `[{tag, msg, msgs, bytes}]` in the order given.
pub fn tag_rows_json(rows: &[TagRow]) -> Value {
    Value::Array(
        rows.iter()
            .map(|r| json!({"tag": r.tag, "msg": r.msg, "msgs": r.msgs, "bytes": r.bytes}))
            .collect(),
    )
}

/// The record of one socket; `with_tags` adds `in` and `out`, `with_peer` adds `peer`.
pub fn session_json(r: &SessionRow, with_tags: bool, with_peer: bool) -> Value {
    let t = &r.net.totals;
    let mut m = Map::new();
    m.insert("session".into(), r.id.into());
    m.insert("state".into(), r.state.into());
    m.insert(
        "account".into(),
        r.account.clone().map_or(Value::Null, Value::from),
    );
    m.insert("age_s".into(), r.age_s.into());
    m.insert("queued_bytes".into(), r.queued_bytes.into());
    m.insert("msgs_in".into(), t.msgs_in.into());
    m.insert("bytes_in".into(), t.bytes_in.into());
    m.insert("batches_out".into(), t.batches_out.into());
    m.insert("msgs_out".into(), t.msgs_out.into());
    m.insert("bytes_out".into(), t.bytes_out.into());
    m.insert("dropped".into(), dropped_json(&t.dropped));
    if with_peer {
        m.insert("peer".into(), r.peer.clone().into());
    }
    if with_tags {
        m.insert("in".into(), tag_rows_json(&r.net.tags_in));
        m.insert("out".into(), tag_rows_json(&r.net.tags_out));
    }
    Value::Object(m)
}

/// Sorts a session list by `bytes_in + bytes_out` descending (ties: lower session id first) and cuts it to
/// `limit` (the original's `pllpr1`, players by total bytes).
pub fn rank_sessions(rows: &mut Vec<SessionRow>, limit: usize) {
    rows.sort_by(|a, b| {
        b.net
            .totals
            .bytes_total()
            .cmp(&a.net.totals.bytes_total())
            .then(a.id.cmp(&b.id))
    });
    rows.truncate(limit);
}

/// `[{tag, msg, msgs}]` of the message types counted at least once.
fn seen_json(rows: &[(u32, &'static str, u64)]) -> Value {
    Value::Array(
        rows.iter()
            .map(|(tag, msg, n)| json!({"tag": tag, "msg": msg, "msgs": n}))
            .collect(),
    )
}

/// The process totals since the start (closed sessions included).
pub fn totals_json(sessions: usize, stats: &GatewayStats, snap: &StatsSnapshot) -> Value {
    use std::sync::atomic::Ordering::Relaxed;
    let mut kicks = Map::new();
    for r in KickReason::ALL {
        kicks.insert(
            format!("{r:?}"),
            snap.kicks
                .get(usize::from(r.as_u8()))
                .copied()
                .unwrap_or(0)
                .into(),
        );
    }
    json!({
        "sessions": sessions,
        "msgs_in": stats.inbound_msgs.load(Relaxed),
        "bytes_in": stats.inbound_bytes.load(Relaxed),
        "batches_out": stats.batches_out.load(Relaxed),
        "msgs_out": stats.msgs_out.load(Relaxed),
        "bytes_out": stats.bytes_out.load(Relaxed),
        "dropped": dropped_json(&snap.dropped),
        "kicks": Value::Object(kicks),
    })
}

/// The answer without `session`.
pub fn overview_json(
    sessions: usize,
    stats: &GatewayStats,
    rows: &[SessionRow],
    with_peer: bool,
) -> Value {
    let snap = stats.snapshot();
    json!({
        "totals": totals_json(sessions, stats, &snap),
        "client_msgs": seen_json(&snap.per_tag),
        "server_msgs": seen_json(&snap.per_tag_out),
        "sessions": rows.iter().map(|r| session_json(r, false, with_peer)).collect::<Vec<_>>(),
    })
}

fn json_error(status: StatusCode, token: &str, detail: &str) -> Response {
    (
        status,
        axum::Json(json!({"error": token, "detail": detail})),
    )
        .into_response()
}

/// The account name of a session, resolved exactly as `AdminOps::gateway_sessions` does (`None` before `Hello`
/// and on the stub lobby).
fn account_of(ops: &AdminOps, meta: &crate::gateway::SessionMeta) -> Option<String> {
    meta.account()
        .and_then(|a| ops.core.registry.view(a))
        .map(|v| v.name.as_str().to_owned())
}

/// The route handler (mounted by `routes::mount`).
pub async fn handler(
    State(ops): State<Arc<AdminOps>>,
    Who(who): Who,
    RawQuery(raw): RawQuery,
) -> Response {
    let q = match parse_query(raw.as_deref()) {
        Ok(q) => q,
        Err(detail) => return json_error(StatusCode::BAD_REQUEST, "bad_request", &detail),
    };
    let with_peer = who.has(&ops.admin.caps, Cap::ViewPii);
    let gw = &ops.gateway;
    let live = gw.directory.list();
    let row_of = |info: &crate::gateway::DirectoryInfo, with_tags: bool| {
        let meta = info.handle.meta();
        let net = if with_tags {
            meta.net()
        } else {
            meta.net_totals().map(|totals| SessionNetSnapshot {
                totals,
                tags_in: Vec::new(),
                tags_out: Vec::new(),
            })
        };
        SessionRow {
            id: info.handle.id().0,
            state: meta.state().name(),
            account: None,
            age_s: meta.age_s(),
            queued_bytes: meta.queued_bytes(),
            peer: info.peer.to_string(),
            net: net.unwrap_or_else(|| SessionNet::default().snapshot()),
        }
    };
    if let Some(id) = q.session {
        let Some(info) = live.iter().find(|i| i.handle.id() == SessionId(id)) else {
            return json_error(
                StatusCode::NOT_FOUND,
                "not_found",
                &format!("no live session {id}"),
            );
        };
        let mut row = row_of(info, true);
        row.account = account_of(&ops, info.handle.meta());
        return (
            StatusCode::OK,
            axum::Json(session_json(&row, true, with_peer)),
        )
            .into_response();
    }
    let mut rows: Vec<SessionRow> = live.iter().map(|i| row_of(i, false)).collect();
    rank_sessions(&mut rows, q.limit);
    let index: std::collections::HashMap<u64, &crate::gateway::DirectoryInfo> =
        live.iter().map(|i| (i.handle.id().0, i)).collect();
    for row in &mut rows {
        if let Some(info) = index.get(&row.id) {
            row.account = account_of(&ops, info.handle.meta());
        }
    }
    (
        StatusCode::OK,
        axum::Json(overview_json(live.len(), &gw.stats, &rows, with_peer)),
    )
        .into_response()
}
