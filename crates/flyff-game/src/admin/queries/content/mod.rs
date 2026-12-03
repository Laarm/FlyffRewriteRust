//! The read views of the content panels (Plan/25 §7.3, 22 §20, 21 §7-§8; **WP-ADMIN-31**): one query,
//! `AdminQuery::Content(ContentPanel)`, answered in the same tick by `run` with a [`PanelView`].
//!
//! Like every query it takes `&Game`: nothing here changes, wakes or schedules anything (ADM-D4). The owners'
//! `gm::{to_json, state_line}` wrappers take a `GameCtx` and cannot be called from a query, so the views read the
//! services' getters, the clock (`g.clock`), the scheduler (`g.sched`), the live configuration (`g.live`) and the
//! data (`g.data`); the owners' `gm::state_line` (through `/content`) is the oracle of the tests.
//!
//! | file | panel | service read |
//! |---|---|---|
//! | [`events`] | `events` | Event.lua families, `GetAllEventList`, the running events, the modifiers, the event wall jobs |
//! | [`lord`] | `lord` | `event::lord` |
//! | [`tax`] | `tax` | `event::tax` |
//! | [`secret_room`] | `secret-room` | `event::secret_room` |
//! | [`siege`] | `guild-siege` | `social::siege` |
//! | [`gc1to1`] | `gc1to1` | `social::gc1to1` (the tenth panel, added after the Plan table) |
//! | [`rainbow`] | `rainbow-race` | `event::rainbow` |
//! | [`quiz`] | `quiz` | `event::quiz` (the question sets come from the database on the server side) |
//! | [`instances`] | `instances` | `event::instance` |
//! | [`housing`] | `housing` | `event::guild_house` and `event::housing` (also the `house` fields of the guild queries) |
//!
//! Times that a person reads are given as a [`Stamp`]: the raw value, the text in the server time zone and the text
//! in UTC (`YYYY-MM-DD HH:MM:SS`). Names come from the presence directory (characters) and the guild service
//! (guilds); an unknown id reads `#<id>`. Every type is plain data and derives `Serialize` (the server maps it to
//! its DTOs, `flyff-server` `admin/api/content/panels_dto.rs`).

pub mod events;
pub mod gc1to1;
pub mod housing;
pub mod instances;
pub mod lord;
pub mod quiz;
pub mod rainbow;
pub mod secret_room;
pub mod siege;
pub mod tax;

use super::AdminQueryResult;
use crate::tick::Game;
use flyff_common::config::EventId;
use flyff_common::{CharacterId, GuildId};
use serde::Serialize;

/// The content panels (the registry ids of `web/src/admin/content/registry.ts`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ContentPanel {
    /// `events`: Event.lua and the scheduler.
    Events,
    /// `lord`: the lord and the election.
    Lord,
    /// `tax`: the tax rates and counters.
    Tax,
    /// `secret-room`: the secret room.
    SecretRoom,
    /// `guild-siege`: the weekly guild siege.
    GuildSiege,
    /// `gc1to1`: the 1:1 guild combat.
    Gc1to1,
    /// `rainbow-race`: the rainbow race.
    RainbowRace,
    /// `quiz`: the quiz.
    Quiz,
    /// `instances`: the instance dungeons.
    Instances,
    /// `housing`: the guild houses and the personal rooms.
    Housing,
}

impl ContentPanel {
    /// Every panel in the order of the registry.
    pub const ALL: [ContentPanel; 10] = [
        ContentPanel::Events,
        ContentPanel::Lord,
        ContentPanel::Tax,
        ContentPanel::SecretRoom,
        ContentPanel::GuildSiege,
        ContentPanel::Gc1to1,
        ContentPanel::RainbowRace,
        ContentPanel::Quiz,
        ContentPanel::Instances,
        ContentPanel::Housing,
    ];

    /// The registry id.
    pub const fn id(self) -> &'static str {
        match self {
            ContentPanel::Events => "events",
            ContentPanel::Lord => "lord",
            ContentPanel::Tax => "tax",
            ContentPanel::SecretRoom => "secret-room",
            ContentPanel::GuildSiege => "guild-siege",
            ContentPanel::Gc1to1 => "gc1to1",
            ContentPanel::RainbowRace => "rainbow-race",
            ContentPanel::Quiz => "quiz",
            ContentPanel::Instances => "instances",
            ContentPanel::Housing => "housing",
        }
    }

    /// The panel of a registry id.
    pub fn parse(id: &str) -> Option<ContentPanel> {
        ContentPanel::ALL.into_iter().find(|p| p.id() == id)
    }
}

/// The event flag a panel's feature runs behind, with its state now.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct FlagState {
    /// The configuration key (`events.rainbow_race`).
    pub key: &'static str,
    /// The flag is on (read live: `/le` switches it at runtime).
    pub on: bool,
}

/// A moment in the three forms a person needs.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Stamp {
    /// Unix milliseconds.
    pub unix_ms: i64,
    /// `YYYY-MM-DD HH:MM:SS` in the server time zone.
    pub local: String,
    /// `YYYY-MM-DD HH:MM:SS` in UTC.
    pub utc: String,
}

/// A character or a guild with its name.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Named {
    /// The id.
    pub id: u32,
    /// The name (`#<id>` when it is not known).
    pub name: String,
}

/// The answer of [`AdminQuery::Content`](super::AdminQuery::Content).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct PanelView {
    /// The panel.
    pub panel: ContentPanel,
    /// The tick the view was taken at.
    pub tick: u64,
    /// The wall clock of that tick (Unix milliseconds).
    pub unix_ms: i64,
    /// The server time zone's name.
    pub zone: String,
    /// The flag of the feature, for the panels that have one.
    pub flag: Option<FlagState>,
    /// The panel's own view.
    pub body: PanelBody,
}

/// The view of one panel.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "panel", rename_all = "kebab-case")]
pub enum PanelBody {
    /// `events`.
    Events(events::EventsPanel),
    /// `lord`.
    Lord(lord::LordPanel),
    /// `tax`.
    Tax(tax::TaxPanel),
    /// `secret-room`.
    SecretRoom(secret_room::SecretRoomPanel),
    /// `guild-siege`.
    GuildSiege(siege::SiegePanel),
    /// `gc1to1`.
    Gc1to1(gc1to1::Gc1to1Panel),
    /// `rainbow-race`.
    RainbowRace(rainbow::RainbowPanel),
    /// `quiz`.
    Quiz(quiz::QuizPanel),
    /// `instances`.
    Instances(instances::InstancesPanel),
    /// `housing`.
    Housing(housing::HousingPanel),
}

/// The flag of a panel's feature: `events.secret_room` (flag 24), `events.guild_combat`, `events.guild_combat_1to1`
/// and `events.rainbow_race`; the other panels have none (lord, tax, quiz, instances, housing: no flag).
fn flag_of(g: &Game, panel: ContentPanel) -> Option<FlagState> {
    let (id, key) = match panel {
        ContentPanel::SecretRoom => (EventId::SecretRoom, "events.secret_room"),
        ContentPanel::GuildSiege => (EventId::GuildCombat, "events.guild_combat"),
        ContentPanel::Gc1to1 => (EventId::GuildCombat1to1, "events.guild_combat_1to1"),
        ContentPanel::RainbowRace => (EventId::RainbowRace, "events.rainbow_race"),
        _ => return None,
    };
    Some(FlagState {
        key,
        on: g.live.event_state(id) != 0,
    })
}

/// `Content(panel)`.
pub(super) fn run(g: &Game, panel: ContentPanel) -> AdminQueryResult {
    AdminQueryResult::Content(Box::new(view(g, panel)))
}

/// The view of `panel` (what `run` wraps).
pub fn view(g: &Game, panel: ContentPanel) -> PanelView {
    let body = match panel {
        ContentPanel::Events => PanelBody::Events(events::view(g)),
        ContentPanel::Lord => PanelBody::Lord(lord::view(g)),
        ContentPanel::Tax => PanelBody::Tax(tax::view(g)),
        ContentPanel::SecretRoom => PanelBody::SecretRoom(secret_room::view(g)),
        ContentPanel::GuildSiege => PanelBody::GuildSiege(siege::view(g)),
        ContentPanel::Gc1to1 => PanelBody::Gc1to1(gc1to1::view(g)),
        ContentPanel::RainbowRace => PanelBody::RainbowRace(rainbow::view(g)),
        ContentPanel::Quiz => PanelBody::Quiz(quiz::view(g)),
        ContentPanel::Instances => PanelBody::Instances(instances::view(g)),
        ContentPanel::Housing => PanelBody::Housing(housing::view(g)),
    };
    PanelView {
        panel,
        tick: g.clock.tick.0,
        unix_ms: g.clock.unix_ms.0,
        zone: g.sched.zone().name().to_owned(),
        flag: flag_of(g, panel),
        body,
    }
}

// ---- helpers shared by the panels ---------------------------------------------------------------------------------------

/// `YYYY-MM-DD HH:MM:SS` in UTC for Unix milliseconds.
fn utc_text(unix_ms: i64) -> String {
    chrono::DateTime::from_timestamp_millis(unix_ms).map_or_else(
        || "-".to_owned(),
        |d| d.format("%Y-%m-%d %H:%M:%S").to_string(),
    )
}

/// The three forms of a moment given in Unix milliseconds.
pub(crate) fn stamp_ms(g: &Game, unix_ms: i64) -> Stamp {
    let l = g.sched.zone().local(flyff_common::UnixMs(unix_ms));
    Stamp {
        unix_ms,
        local: format!(
            "{:04}-{:02}-{:02} {:02}:{:02}:{:02}",
            l.year, l.month, l.day, l.hour, l.minute, l.second
        ),
        utc: utc_text(unix_ms),
    }
}

/// The three forms of a moment given in Unix seconds.
pub(crate) fn stamp_secs(g: &Game, secs: i64) -> Stamp {
    stamp_ms(g, secs.saturating_mul(1000))
}

/// The name of a character (`#<id>` when the directory does not know it).
pub(crate) fn char_name(g: &Game, c: CharacterId) -> String {
    g.services
        .presence
        .get(c)
        .map_or_else(|| format!("#{}", c.0), |e| e.name.clone())
}

/// The name of a guild (`#<id>` when it does not exist).
pub(crate) fn guild_name(g: &Game, id: GuildId) -> String {
    g.services
        .social
        .guild
        .get(id)
        .map_or_else(|| format!("#{}", id.0), |x| x.name.clone())
}

/// A character with its name.
pub(crate) fn named_char(g: &Game, c: CharacterId) -> Named {
    Named {
        id: c.0,
        name: char_name(g, c),
    }
}

/// A guild with its name.
pub(crate) fn named_guild(g: &Game, id: GuildId) -> Named {
    Named {
        id: id.0,
        name: guild_name(g, id),
    }
}

/// The next fire of a wall job of the scheduler, as a [`Stamp`].
pub(crate) fn next_fire(g: &Game, job: &str) -> Option<Stamp> {
    let unix = g
        .sched
        .jobs(&g.cfg, &g.live, g.clock.tick)
        .into_iter()
        .find(|j| j.name == job)?
        .next_unix_ms?;
    Some(stamp_ms(g, unix.0))
}

/// Whole seconds from now to a game-time deadline, `0` when it is due or unset.
pub(crate) fn secs_until(g: &Game, due: flyff_common::GameMs) -> u32 {
    u32::try_from(due.0.saturating_sub(g.clock.game_ms.0) / 1000).unwrap_or(u32::MAX)
}
