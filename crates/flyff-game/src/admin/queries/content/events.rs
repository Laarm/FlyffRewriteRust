//! The Event.lua and scheduler panel (Plan/25 §7.3, 22 §2): the state of the five script families (a faulted reload
//! is visible), the Event.lua event list (`GetAllEventList`, the read `/eventlist` makes), the running events, the
//! rate modifiers and the wall jobs of the event documents with their next fire.
//!
//! The event FLAGS stay on Rates & events (`PUT /admin/api/events/{id}`): there is no second flag editor. The only
//! action is the per-family reload (`AdminCmd::ReloadScripts`, sent by the server route).

use super::{Stamp, stamp_ms};
use crate::sched::{DocId, JobKind};
use crate::tick::Game;
use flyff_lua::{FamilyStatus, ScriptFamily};
use serde::Serialize;

/// The wall jobs of document 21 that this panel lists next to document 22's (`social/siege/schedule.rs::SIEGE_OPEN`,
/// `social/gc1to1/config.rs::GC1TO1_OPEN`).
pub const EXTRA_JOBS: [&str; 2] = ["siege_open", "gc1to1_open"];

/// The document that owns the event jobs (`event/calendar.rs`).
const EVENT_DOC: DocId = DocId(22);

/// One script family.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct FamilyRow {
    /// The logical name (`event`, `tax`, `secret_room`, `rainbow_race`, `guild_combat_1to1`).
    pub family: &'static str,
    /// `ready`, `missing` or `faulted`.
    pub status: &'static str,
    /// The fault text of a faulted family.
    pub error: Option<String>,
    /// When it faulted (game milliseconds).
    pub faulted_at_ms: Option<u64>,
}

/// One event of `GetAllEventList`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LuaEventRow {
    /// The event id.
    pub id: u32,
    /// Its title.
    pub title: String,
    /// Its state.
    pub state: i32,
}

/// One running Lua event.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct RunningRow {
    /// The event id.
    pub id: u32,
    /// Its description.
    pub desc: String,
}

/// One wall job.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct EventJobRow {
    /// The job name.
    pub name: String,
    /// `periodic`, `slot` or `wall`.
    pub kind: &'static str,
    /// The readable schedule.
    pub schedule: String,
    /// The gate (an event flag) is open.
    pub gate_open: bool,
    /// How many times it ran.
    pub runs: u64,
    /// The next fire, server zone and UTC.
    pub next: Option<Stamp>,
}

/// The Event.lua panel.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct EventsPanel {
    /// The script families.
    pub families: Vec<FamilyRow>,
    /// The `Event` family is ready (the event list below is real).
    pub events_ready: bool,
    /// The Event.lua events (an empty list when the family is not ready).
    pub events: Vec<LuaEventRow>,
    /// The running events.
    pub running: Vec<RunningRow>,
    /// `EventModifiers::to_json` (the server turns it into the rows of the modifier table).
    pub modifiers: serde_json::Value,
    /// The event wall jobs and the two siege jobs.
    pub jobs: Vec<EventJobRow>,
}

/// The names of the jobs the panel lists, in scheduler order: the wall jobs whose owner is document 22 and the
/// two wall jobs of document 21. A test pins them against the registry.
pub fn job_rows(g: &Game) -> Vec<EventJobRow> {
    g.sched
        .jobs(&g.cfg, &g.live, g.clock.tick)
        .into_iter()
        .filter(|j| j.owner == EVENT_DOC || EXTRA_JOBS.contains(&j.name))
        .map(|j| EventJobRow {
            name: j.name.to_owned(),
            kind: match j.kind {
                JobKind::Periodic => "periodic",
                JobKind::Slot => "slot",
                JobKind::Wall => "wall",
            },
            schedule: j.schedule,
            gate_open: j.gate_open,
            runs: j.stats.runs,
            next: j.next_unix_ms.map(|t| stamp_ms(g, t.0)),
        })
        .collect()
}

/// The Event.lua panel of `g`.
pub(super) fn view(g: &Game) -> EventsPanel {
    let ev = &g.services.event;
    let ready = g.lua.family_status(ScriptFamily::Event) == FamilyStatus::Ready;
    EventsPanel {
        families: ScriptFamily::ALL
            .into_iter()
            .map(|f| match g.lua.family_status(f) {
                FamilyStatus::Ready => FamilyRow {
                    family: f.logical_name(),
                    status: "ready",
                    error: None,
                    faulted_at_ms: None,
                },
                FamilyStatus::Missing => FamilyRow {
                    family: f.logical_name(),
                    status: "missing",
                    error: None,
                    faulted_at_ms: None,
                },
                FamilyStatus::Faulted { at, error } => FamilyRow {
                    family: f.logical_name(),
                    status: "faulted",
                    error: Some(error),
                    faulted_at_ms: Some(at.0),
                },
            })
            .collect(),
        events_ready: ready,
        events: if ready {
            ev.lua_events
                .scripts(&g.lua, &g.data)
                .all_event_list()
                .into_iter()
                .map(|e| LuaEventRow {
                    id: e.id,
                    title: e.title,
                    state: e.state,
                })
                .collect()
        } else {
            Vec::new()
        },
        running: ev
            .lua_events
            .running()
            .iter()
            .map(|r| RunningRow {
                id: r.id,
                desc: r.desc.clone(),
            })
            .collect(),
        modifiers: ev.modifiers_json(),
        jobs: job_rows(g),
    }
}
