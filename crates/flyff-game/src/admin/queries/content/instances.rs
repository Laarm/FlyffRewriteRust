//! The instance-dungeon panel (Plan/25 §7.3, 22 §8): one row per running dungeon with its party, state, kills and the
//! players and monsters on its layer. Close is `AdminCmd::ContentAction(InstanceClose)`; the same layers show on the
//! map and in the Instances & layers tab.

use super::{Named, named_char};
use crate::admin::queries::world::layer_infos;
use crate::event::instance::{DungeonState, def_of, layer_of};
use crate::tick::Game;
use serde::Serialize;

/// One running dungeon.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct InstanceRow {
    /// The dungeon world.
    pub world: u32,
    /// The dungeon's name (the `WI_*` name of `AddDungeon`; `world <id>` without a definition).
    pub dungeon: String,
    /// The layer id (= the party id).
    pub layer: i32,
    /// The owning party.
    pub party: u32,
    /// The party leader, when the party still exists.
    pub leader: Option<Named>,
    /// The party members (online or not).
    pub members: u32,
    /// `normal`, `mid_boss`, `boss` or `cleared`.
    pub state: &'static str,
    /// The monsters of the state that fell.
    pub kill_count: u32,
    /// The counted members.
    pub player_count: i32,
    /// When it was created (game milliseconds).
    pub created_at_ms: u64,
    /// Its age in whole seconds.
    pub age_s: u64,
    /// Monsters alive on the layer.
    pub monsters: u32,
    /// Players on the layer now.
    pub players: u32,
    /// The layer is live (not waiting for its collection).
    pub layer_live: bool,
}

/// The instance panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct InstancesPanel {
    /// `nMaxInstanceDungeon`: the most dungeon layers at a time (0 without the script).
    pub max_instance_dungeon: i32,
    /// How many characters have cooldown records.
    pub cooldown_characters: u32,
    /// How many leaver kick timers run.
    pub kick_timers: u32,
    /// The running dungeons, ascending by world and party.
    pub rows: Vec<InstanceRow>,
}

fn state_name(s: DungeonState) -> &'static str {
    match s {
        DungeonState::Normal => "normal",
        DungeonState::MidBoss => "mid_boss",
        DungeonState::Boss => "boss",
        DungeonState::Cleared => "cleared",
    }
}

/// The instance panel of `g`.
pub(super) fn view(g: &Game) -> InstancesPanel {
    let svc = &g.services.event.instances;
    let infos = layer_infos(g, None);
    let rows = svc
        .list()
        .into_iter()
        .map(|i| {
            let layer = layer_of(i.party);
            let info = layer.and_then(|l| {
                infos
                    .iter()
                    .find(|x| x.world == i.world.0 && x.layer == l.0)
            });
            let party = g.services.social.party.get(i.party);
            InstanceRow {
                world: i.world.0,
                dungeon: def_of(&g.data, i.world)
                    .map_or_else(|| format!("world {}", i.world.0), |d| d.world_name.clone()),
                layer: layer.map_or(-1, |l| l.0),
                party: i.party.0,
                leader: party
                    .and_then(|p| p.members.first())
                    .map(|m| named_char(g, m.id)),
                members: party.map_or(0, |p| u32::try_from(p.members.len()).unwrap_or(0)),
                state: state_name(i.state),
                kill_count: i.kill_count,
                player_count: i.player_count,
                created_at_ms: i.created_at.0,
                age_s: g.clock.game_ms.0.saturating_sub(i.created_at.0) / 1000,
                monsters: info.map_or(0, |x| x.monsters),
                players: info.map_or(0, |x| x.members),
                layer_live: info.is_some(),
            }
        })
        .collect();
    InstancesPanel {
        max_instance_dungeon: g
            .data
            .lua
            .party_dungeon
            .as_ref()
            .map_or(0, |c| c.max_instance_dungeon),
        cooldown_characters: u32::try_from(svc.cooldowns.len()).unwrap_or(u32::MAX),
        kick_timers: u32::try_from(svc.leave_timers.len()).unwrap_or(u32::MAX),
        rows,
    }
}
