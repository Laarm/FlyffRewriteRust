//! The 1:1 guild combat panel (Plan/25 §7.3 plus the tenth panel, 21 §8): the state machine, the tenders, the failed
//! tenders and the arenas. The weekly siege is the `guild-siege` panel.

use super::{Named, Stamp, named_guild, next_fire, stamp_secs};
use crate::social::gc1to1::GC1TO1_OPEN;
use crate::social::gc1to1::{ArenaState, PlayerResult};
use crate::tick::Game;
use serde::Serialize;

/// One tendering guild.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct TenderRow {
    /// The guild.
    pub guild: Named,
    /// The tender in penya.
    pub penya: i32,
    /// How many members the line-up has (0 until it is submitted).
    pub lineup: u32,
    /// The arena stage once paired.
    pub stage: Option<u8>,
    /// When the current amount was set.
    pub tendered_at: Stamp,
}

/// One failed tender whose refund can still be claimed.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct FailedRow {
    /// The guild.
    pub guild: Named,
    /// The tender in penya.
    pub penya: i32,
}

/// One side of an arena.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ArenaSideRow {
    /// The guild.
    pub guild: Named,
    /// The line-up size.
    pub lineup: u32,
    /// The lives left in the running round.
    pub lives: i32,
    /// The rounds won.
    pub wins: i32,
    /// The result of the last round: `Ready`, `War`, `Win`, `Lose` or `Draw`.
    pub last: &'static str,
}

/// One arena.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ArenaRow {
    /// The arena world.
    pub world: u32,
    /// The stage 0..=3.
    pub stage: u8,
    /// `Close`, `Wait`, `War`, `Finish` or `CloseWait`.
    pub state: &'static str,
    /// The wire code (100..=104).
    pub state_code: i32,
    /// The round being fought (0-based).
    pub prog: u32,
    /// The number of rounds.
    pub total: u32,
    /// The close wait ran.
    pub ended: bool,
    /// The two sides.
    pub sides: Vec<ArenaSideRow>,
}

/// The numbers of `GuildCombat1TO1.lua` the panel shows.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Gc1to1ConfigRow {
    /// `MinJoinPenya`.
    pub min_join_penya: i32,
    /// `MinGuildLevel`.
    pub min_guild_level: i32,
    /// `MinJoinGuild`: fewer tenders cancel the opening.
    pub min_join_guild: i32,
    /// `MaxJoinGuild`.
    pub max_join_guild: i32,
    /// `MinJoinPlayer`.
    pub min_join_player: i32,
    /// `MaxJoinPlayer`.
    pub max_join_player: i32,
}

/// The 1:1 guild combat panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Gc1to1Panel {
    /// `Close`, `Open`, `Entrance` or `War`.
    pub state: String,
    /// The wire code.
    pub state_code: i32,
    /// Milliseconds to the manager timer (0 outside `Open` and `Entrance`).
    pub remaining_ms: u32,
    /// The round.
    pub round: u32,
    /// The tenders in rank order.
    pub tenders: Vec<TenderRow>,
    /// The failed tenders.
    pub failed: Vec<FailedRow>,
    /// The arenas.
    pub arenas: Vec<ArenaRow>,
    /// The next fire of the `gc1to1_open` wall job.
    pub next_open: Option<Stamp>,
    /// The numbers of the script.
    pub config: Gc1to1ConfigRow,
}

fn arena_state_name(s: ArenaState) -> &'static str {
    match s {
        ArenaState::Close => "Close",
        ArenaState::Wait => "Wait",
        ArenaState::War => "War",
        ArenaState::Finish => "Finish",
        ArenaState::CloseWait => "CloseWait",
    }
}

fn result_name(r: PlayerResult) -> &'static str {
    match r {
        PlayerResult::Ready => "Ready",
        PlayerResult::War => "War",
        PlayerResult::Win => "Win",
        PlayerResult::Lose => "Lose",
        PlayerResult::Draw => "Draw",
    }
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

/// The 1:1 panel of `g`.
pub(super) fn view(g: &Game) -> Gc1to1Panel {
    let s = &g.services.social.gc1to1;
    let c = &s.config;
    Gc1to1Panel {
        state: s.state().name().to_owned(),
        state_code: s.state().code(),
        remaining_ms: u32::try_from(s.remaining_ms(g.clock.game_ms)).unwrap_or(0),
        round: s.round(),
        tenders: s
            .tenders()
            .iter()
            .map(|t| TenderRow {
                guild: named_guild(g, t.guild),
                penya: t.penya,
                lineup: count(t.lineup.len()),
                stage: t.stage,
                tendered_at: stamp_secs(g, t.tendered_at.0),
            })
            .collect(),
        failed: s
            .failed()
            .iter()
            .map(|f| FailedRow {
                guild: named_guild(g, f.guild),
                penya: f.penya,
            })
            .collect(),
        arenas: s
            .arenas()
            .iter()
            .map(|a| ArenaRow {
                world: a.world.0,
                stage: a.stage,
                state: arena_state_name(a.state),
                state_code: a.state.code(),
                prog: count(a.prog),
                total: count(a.total),
                ended: a.ended,
                sides: a
                    .sides
                    .iter()
                    .map(|x| ArenaSideRow {
                        guild: named_guild(g, x.guild),
                        lineup: count(x.lineup.len()),
                        lives: x.lives,
                        wins: x.wins,
                        last: result_name(x.last),
                    })
                    .collect(),
            })
            .collect(),
        next_open: next_fire(g, GC1TO1_OPEN),
        config: Gc1to1ConfigRow {
            min_join_penya: c.min_join_penya,
            min_guild_level: c.min_guild_level,
            min_join_guild: c.min_join_guild,
            max_join_guild: c.max_join_guild,
            min_join_player: c.min_join_player,
            max_join_player: c.max_join_player,
        },
    }
}
