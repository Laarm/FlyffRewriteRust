//! The housing panel (Plan/25 §7.3, 22 §12-§13): the guild houses with their upkeep and furniture and the personal
//! rooms that are LOADED. Read only: the plan lists no action. Only owners who are in the world have a room in
//! memory (the service keeps no offline rooms), the panel says so; the guild houses are complete.
//! [`GuildHouseRow`] is also what the guild drawer's House tab shows (`queries::guilds::GuildDetail.house`).

use super::{Named, Stamp, named_char, named_guild, stamp_secs};
use crate::event::guild_house::{self, GuildHouse};
use crate::event::housing::{ROOM_WORLD, room_layer};
use crate::tick::Game;
use crate::world::LayerState;
use flyff_common::{GuildId, LayerId, WorldId};
use serde::Serialize;

/// One guild house.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct GuildHouseRow {
    /// The guild.
    pub guild: Named,
    /// The house world.
    pub world: u32,
    /// The end of the paid upkeep; `None` = expired.
    pub upkeep_until: Option<Stamp>,
    /// The upkeep ran out.
    pub expired: bool,
    /// Whole days of upkeep left (rounded up; `None` when expired).
    pub days_left: Option<i64>,
    /// When the house was bought.
    pub created_at: Stamp,
    /// The furniture entries (listed pieces).
    pub furniture_listed: u32,
    /// The pieces that stand in the house.
    pub furniture_installed: u32,
    /// The next keep time that ends (an installed or listed piece whose countdown runs).
    pub next_furniture_expiry: Option<Stamp>,
    /// The room layer exists and is live.
    pub layer_live: bool,
    /// The players inside the room now.
    pub players_inside: u32,
}

/// What the guild list shows of a house (the "house" column).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct GuildHouseBrief {
    /// The end of the paid upkeep in Unix seconds; 0 = expired.
    pub upkeep_until: i64,
    /// The upkeep ran out.
    pub expired: bool,
    /// The pieces that stand in the house.
    pub installed: u32,
}

/// One loaded personal room.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct RoomRow {
    /// The owner.
    pub owner: Named,
    /// The entries of the list.
    pub items: u32,
    /// The pieces that stand in the room.
    pub installed: u32,
    /// The entries whose list-up has not been confirmed.
    pub pending: u32,
    /// The friends who may enter.
    pub visitors: u32,
    /// `live`, `draining` or `none`.
    pub layer: &'static str,
    /// The players inside.
    pub inside: u32,
}

/// The housing panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct HousingPanel {
    /// The guild houses (all of them).
    pub guild_houses: Vec<GuildHouseRow>,
    /// The personal rooms in memory (owners in the world only).
    pub rooms: Vec<RoomRow>,
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

/// The players linked to or entering the layer.
fn players_in(g: &Game, world: WorldId, layer: Option<LayerId>) -> u32 {
    let Some(l) = layer.and_then(|l| g.worlds.layer(world, l)) else {
        return 0;
    };
    count(
        l.members
            .iter()
            .copied()
            .chain(l.queues.add.iter().copied())
            .filter(|&o| g.worlds.store().is_player(o))
            .count(),
    )
}

/// The row of a guild house.
pub(crate) fn house_row(g: &Game, h: &GuildHouse) -> GuildHouseRow {
    let now = g.clock.unix_ms.0 / 1000;
    let expired = h.is_expired();
    let layer = guild_house::layer_of(h.guild);
    let live = layer
        .and_then(|l| g.worlds.layer(guild_house::WORLD, l))
        .is_some_and(|l| l.state == LayerState::Live);
    GuildHouseRow {
        guild: named_guild(g, h.guild),
        world: h.world.0,
        upkeep_until: (!expired).then(|| stamp_secs(g, h.upkeep_until.0)),
        expired,
        days_left: (!expired).then(|| ((h.upkeep_until.0 - now).max(0) + 86_399) / 86_400),
        created_at: stamp_secs(g, h.created_at.0),
        furniture_listed: count(h.furniture.len()),
        furniture_installed: count(h.installed().count()),
        next_furniture_expiry: h
            .furniture
            .iter()
            .map(|f| f.keep_until.0)
            .filter(|&k| k > 0)
            .min()
            .map(|k| stamp_secs(g, k)),
        layer_live: live,
        players_inside: players_in(g, guild_house::WORLD, layer),
    }
}

/// The row of the house of `guild`, when it has one.
pub(crate) fn house_of(g: &Game, guild: GuildId) -> Option<GuildHouseRow> {
    g.services
        .event
        .guild_houses
        .house(guild)
        .map(|h| house_row(g, h))
}

/// The brief of the house of `guild`, when it has one (the guild list's column).
pub(crate) fn brief_of(g: &Game, guild: GuildId) -> Option<GuildHouseBrief> {
    let h = g.services.event.guild_houses.house(guild)?;
    Some(GuildHouseBrief {
        upkeep_until: h.upkeep_until.0,
        expired: h.is_expired(),
        installed: count(h.installed().count()),
    })
}

/// The housing panel of `g`.
pub(super) fn view(g: &Game) -> HousingPanel {
    HousingPanel {
        guild_houses: g
            .services
            .event
            .guild_houses
            .houses()
            .map(|h| house_row(g, h))
            .collect(),
        rooms: g
            .services
            .event
            .housing
            .rooms()
            .map(|r| {
                let layer = room_layer(r.owner);
                RoomRow {
                    owner: named_char(g, r.owner),
                    items: count(r.items.len()),
                    installed: count(r.installed_count()),
                    pending: count(r.pending_count()),
                    visitors: count(r.visitors.len()),
                    layer: match layer.and_then(|l| g.worlds.layer(ROOM_WORLD, l)) {
                        Some(l) if l.state == LayerState::Live => "live",
                        Some(_) => "draining",
                        None => "none",
                    },
                    inside: players_in(g, ROOM_WORLD, layer),
                }
            })
            .collect(),
    }
}
