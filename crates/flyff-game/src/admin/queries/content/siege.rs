//! The guild-siege panel (Plan/25 §7.3, 21 §7): the siege state machine, the bidders with their admitted marks, the
//! pending stop request and the last result. The weekly siege, not the 1:1 combat (that is the `gc1to1` panel).

use super::{Named, Stamp, named_char, named_guild, next_fire, secs_until, stamp_secs};
use crate::social::siege::schedule::SIEGE_OPEN;
use crate::social::siege::{SiegeState, SiegeWarState, StopWar};
use crate::tick::Game;
use serde::Serialize;

/// One bidder of the siege.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct BidderRow {
    /// The guild.
    pub guild: Named,
    /// The bid in penya (0 while inactive).
    pub fee: u32,
    /// The entry counts (applied, re-applied or fighting).
    pub active: bool,
    /// The stored status (`Applied`, `Cancelled`, `Reapplied`, `Fighting`, ...).
    pub status: String,
    /// The place in the ranking (1 = highest bid); `None` for an inactive entry.
    pub rank: Option<u32>,
    /// The guild is among the admitted (the first `MAXJOINGUILDSIZE` of the ranking).
    pub admitted: bool,
    /// When the guild first applied.
    pub applied_at: Stamp,
}

/// The numbers of `GuildCombat.txt` the panel shows.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SiegeConfigRow {
    /// `JOINPENYA`: the minimum bid.
    pub join_penya: i32,
    /// `GUILDLEVEL`: the minimum guild level.
    pub guild_level: i32,
    /// `MINJOINGUILDSIZE`.
    pub min_join_guild_size: i32,
    /// `MAXJOINGUILDSIZE`: the admitted guilds.
    pub max_join_guild_size: i32,
}

/// The guild-siege panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SiegePanel {
    /// `Open`, `Close`, `War`, `CompleteClose` or `GmClose`.
    pub state: String,
    /// The wire code of the state.
    pub state_code: i32,
    /// `NotEnter` .. `WarTeleport`.
    pub war_state: String,
    /// The wire code of the war state (100..=107).
    pub war_state_code: i32,
    /// The siege being applied for or fought.
    pub siege_id: u32,
    /// When it opened (`None` while it has not).
    pub opened_at: Option<Stamp>,
    /// The row of the script that runs next.
    pub step: u32,
    /// Whole seconds to the next script row (0 when due).
    pub step_in_s: u32,
    /// The pending stop request: `none`, `early` (ends WITH results) or `gm_cancel` (nothing persisted).
    pub stop_request: &'static str,
    /// A GM cancelled this siege.
    pub gm_cancelled: bool,
    /// Every bid entry in first-bid order.
    pub bidders: Vec<BidderRow>,
    /// The active bidders.
    pub n_bidders: u32,
    /// The sum of the admitted bids.
    pub prize_pool: i64,
    /// The winner of the last siege.
    pub win_guild: Option<Named>,
    /// Its consecutive wins.
    pub win_count: i32,
    /// The best player of the last siege.
    pub best_player: Option<Named>,
    /// The next fire of the `siege_open` wall job.
    pub next_open: Option<Stamp>,
    /// The numbers of the script.
    pub config: SiegeConfigRow,
}

pub(crate) fn state_name(s: SiegeState) -> &'static str {
    match s {
        SiegeState::Open => "Open",
        SiegeState::Close => "Close",
        SiegeState::War => "War",
        SiegeState::CompleteClose => "CompleteClose",
        SiegeState::GmClose => "GmClose",
    }
}

pub(crate) fn war_state_name(s: SiegeWarState) -> &'static str {
    match s {
        SiegeWarState::NotEnter => "NotEnter",
        SiegeWarState::NotEnterCount => "NotEnterCount",
        SiegeWarState::Enter => "Enter",
        SiegeWarState::Maintenance => "Maintenance",
        SiegeWarState::WarWar => "WarWar",
        SiegeWarState::WarClose => "WarClose",
        SiegeWarState::WarCloseWait => "WarCloseWait",
        SiegeWarState::WarTeleport => "WarTeleport",
    }
}

/// The siege panel of `g`.
pub(super) fn view(g: &Game) -> SiegePanel {
    let s = &g.services.social.siege;
    let ranking = s.ranking();
    let admitted = s.admitted();
    let opened = s.opened_at();
    SiegePanel {
        state: state_name(s.state()).to_owned(),
        state_code: s.state().code(),
        war_state: war_state_name(s.war_state()).to_owned(),
        war_state_code: s.war_state().code(),
        siege_id: s.siege_id(),
        opened_at: (opened.0 != 0).then(|| stamp_secs(g, opened.0)),
        step: u32::try_from(s.step()).unwrap_or(u32::MAX),
        step_in_s: secs_until(g, s.step_due()),
        stop_request: match s.stop_war() {
            StopWar::None => "none",
            StopWar::Early => "early",
            StopWar::GmCancel => "gm_cancel",
        },
        gm_cancelled: s.gm_cancelled(),
        bidders: s
            .bid_entries()
            .iter()
            .map(|b| BidderRow {
                guild: named_guild(g, b.guild),
                fee: b.fee,
                active: b.active,
                status: format!("{:?}", b.status),
                rank: b
                    .active
                    .then(|| ranking.iter().position(|r| r.guild == b.guild))
                    .flatten()
                    .map(|i| u32::try_from(i + 1).unwrap_or(u32::MAX)),
                admitted: admitted.contains(&b.guild),
                applied_at: stamp_secs(g, b.applied_at.0),
            })
            .collect(),
        n_bidders: u32::try_from(s.n_bidders()).unwrap_or(u32::MAX),
        prize_pool: s.prize_pool(),
        win_guild: s.win_guild().map(|id| named_guild(g, id)),
        win_count: s.win_count(),
        best_player: s.best_player().map(|c| named_char(g, c)),
        next_open: next_fire(g, SIEGE_OPEN),
        config: SiegeConfigRow {
            join_penya: s.config.join_penya,
            guild_level: s.config.guild_level,
            min_join_guild_size: s.config.min_join_guild_size,
            max_join_guild_size: s.config.max_join_guild_size,
        },
    }
}
