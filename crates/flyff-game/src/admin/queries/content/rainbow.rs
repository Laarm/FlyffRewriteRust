//! The rainbow-race panel (Plan/25 §7.3, 22 §14): the manager state, the applicants and racers with the mask of their
//! seven games, the finishing order and the previous ranking. `events.rainbow_race` is off by default (PD-14): the
//! panel then shows what the service holds and its actions refuse.

use super::{Named, Stamp, named_char, next_fire, stamp_secs};
use crate::event::calendar::RAINBOW_RACE_OPEN;
use crate::tick::Game;
use serde::Serialize;

/// One applicant or racer.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct RacerRow {
    /// The character.
    pub character: Named,
    /// The bit of the game being played (`1 << g`), 0 = none.
    pub now_game: u16,
    /// The bits of the completed games (`0x7F` = all); 0 once the racer finished.
    pub completed_mask: u16,
    /// How many of the seven games are completed (7 once the racer finished).
    pub completed: u32,
    /// The racer reported at the end NPC.
    pub finished: bool,
    /// The finishing place (1-based), 0 while not finished.
    pub ranking: i32,
    /// When the character applied.
    pub applied_at: Stamp,
}

/// The rainbow-race panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct RainbowPanel {
    /// `Closed`, `Application`, `Open`, `Wait`, `Ready` or `Progress`.
    pub state: String,
    /// The legacy code 0..=5.
    pub state_code: u8,
    /// Milliseconds to the next transition (0 in `Closed`).
    pub remain_ms: u32,
    /// The round.
    pub round: u32,
    /// How many applicants and racers there are.
    pub applicants: u32,
    /// A GM forced the application state and holds it.
    pub gm_hold: bool,
    /// How many racers of this race were eliminated.
    pub failed: u32,
    /// The applicants and racers.
    pub racers: Vec<RacerRow>,
    /// The finishing order of the running race.
    pub ranking: Vec<Named>,
    /// The ranking of the previous race.
    pub prev_ranking: Vec<Named>,
    /// The next fire of the `rainbow_race_open` wall job.
    pub next_open: Option<Stamp>,
}

/// The number of games of the race.
const GAMES: u32 = 7;

/// The rainbow panel of `g`.
pub(super) fn view(g: &Game) -> RainbowPanel {
    let rr = &g.services.event.rainbow;
    let st = rr.status(g.clock.game_ms);
    RainbowPanel {
        state: st.state.name().to_owned(),
        state_code: st.state.code(),
        remain_ms: st.remain_ms,
        round: st.round,
        applicants: u32::try_from(st.applicants).unwrap_or(u32::MAX),
        gm_hold: rr.gm_hold,
        failed: rr.failed,
        racers: rr
            .racers
            .iter()
            .map(|(&c, r)| RacerRow {
                character: named_char(g, c),
                now_game: r.now_game,
                completed_mask: r.completed,
                completed: if r.finished {
                    GAMES
                } else {
                    (r.completed & 0x7F).count_ones()
                },
                finished: r.finished,
                ranking: r.ranking,
                applied_at: stamp_secs(g, r.applied_at.0),
            })
            .collect(),
        ranking: st.ranking.iter().map(|&c| named_char(g, c)).collect(),
        prev_ranking: st.prev_ranking.iter().map(|&c| named_char(g, c)).collect(),
        next_open: next_fire(g, RAINBOW_RACE_OPEN),
    }
}
