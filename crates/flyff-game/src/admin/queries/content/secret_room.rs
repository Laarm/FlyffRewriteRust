//! The secret-room panel (Plan/25 §7.3, 22 §11): the manager, the two sides and the tenders with their line-ups and
//! kill counts. The fields are those of `SecretRoomService::to_json` plus names.

use super::{Named, named_char, named_guild};
use crate::tick::Game;
use flyff_common::CharacterId;
use serde::Serialize;

/// One tender of a side.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SrTenderRow {
    /// The guild.
    pub guild: Named,
    /// The tender in penya.
    pub penya: i32,
    /// The war state (`{:?}` of the service's enum).
    pub war: String,
    /// The kills in the current war state.
    pub kills: i32,
    /// The room world, once assigned.
    pub room: Option<u32>,
    /// The line-up.
    pub lineup: Vec<Named>,
    /// The monsters still to spawn in the guild's room.
    pub pending: i32,
}

/// One side (East or West).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SrSideRow {
    /// The continent code (15 East, 240 West).
    pub continent: u8,
    /// `East` or `West`.
    pub name: &'static str,
    /// The side state.
    pub state: String,
    /// Milliseconds to the side's deadline.
    pub remain_ms: u32,
    /// The guilds that failed in this run.
    pub failed: u32,
    /// The tenders in rank order.
    pub tenders: Vec<SrTenderRow>,
}

/// The secret-room panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SecretRoomPanel {
    /// The manager state (`Close`, `Open`, `LineUp`, `Entrance`, `WarWait`, `War`).
    pub state: String,
    /// The wire code of the manager state.
    pub state_code: i32,
    /// Milliseconds to the manager's deadline.
    pub remain_ms: u32,
    /// The round the tenders belong to.
    pub round: u32,
    /// The tender rows of a finished war that wait for the close batch.
    pub pending_result: u32,
    /// The sides.
    pub sides: Vec<SrSideRow>,
}

/// The secret-room panel of `g`.
pub(super) fn view(g: &Game) -> SecretRoomPanel {
    let sr = &g.services.event.secret_room;
    let now = g.clock.game_ms;
    let remain = |d| crate::event::secret_room::remain_ms(d, now);
    SecretRoomPanel {
        state: format!("{:?}", sr.state()),
        state_code: sr.state().code(),
        remain_ms: remain(sr.deadline()),
        round: sr.round(),
        pending_result: u32::try_from(sr.pending_result().len()).unwrap_or(u32::MAX),
        sides: sr
            .sides()
            .iter()
            .map(|(&k, side)| SrSideRow {
                continent: k,
                name: if k == crate::world::continent::CONT_EAST {
                    "East"
                } else {
                    "West"
                },
                state: format!("{:?}", side.state),
                remain_ms: remain(side.deadline),
                failed: side.failed,
                tenders: side
                    .tenders
                    .iter()
                    .map(|t| SrTenderRow {
                        guild: named_guild(g, t.guild),
                        penya: t.penya,
                        war: format!("{:?}", t.war),
                        kills: t.kills,
                        room: t.room.map(|r| r.0),
                        lineup: t
                            .lineup
                            .iter()
                            .map(|&c: &CharacterId| named_char(g, c))
                            .collect(),
                        pending: t.pending.iter().map(|p| p.num).sum(),
                    })
                    .collect(),
            })
            .collect(),
    }
}
