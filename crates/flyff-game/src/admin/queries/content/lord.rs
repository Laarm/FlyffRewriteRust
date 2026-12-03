//! The lord panel (Plan/25 §7.3, 22 §9): the lord, the election with its candidates, the running lord events and the
//! skill cooldowns. Read only: the plan lists no action (`/content lord off|next` stay GM verbs).

use super::{Named, Stamp, named_char, stamp_secs};
use crate::event::lord::gm::state_name;
use crate::tick::Game;
use serde::Serialize;

/// One candidate of the election, in the order of the service.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CandidateRow {
    /// The character.
    pub character: Named,
    /// The deposit in penya.
    pub deposit: i64,
    /// The votes.
    pub votes: i32,
    /// The pledge (empty = none yet).
    pub pledge: String,
    /// When the candidacy was created.
    pub created_at: Stamp,
}

/// The election.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct ElectionRow {
    /// The election id.
    pub id: u32,
    /// `Ready`, `Candidacy`, `Vote` or `Expired`.
    pub state: String,
    /// The wire code of the state.
    pub state_code: i32,
    /// When the candidacy starts (`None` = not scheduled).
    pub begin_at: Option<Stamp>,
    /// The votes needed to win.
    pub requirement: i32,
    /// The candidates.
    pub candidates: Vec<CandidateRow>,
    /// How many electors voted.
    pub voters: u32,
}

/// One running lord event.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LordEventRow {
    /// Who created it.
    pub creator: Named,
    /// Minutes left.
    pub minutes_left: i32,
    /// The EXP factor it adds to 1.0.
    pub exp_factor: f32,
    /// The drop factor it adds to 1.0.
    pub item_factor: f32,
}

/// One lord skill with its cooldown.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LordSkillRow {
    /// The skill id.
    pub skill: u32,
    /// Its name (`#<id>` for a skill the table lacks).
    pub name: String,
    /// Minutes left of the cooldown (0 = ready).
    pub minutes_left: i32,
    /// The full cool time in minutes.
    pub cooltime: i32,
}

/// The lord panel.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LordPanel {
    /// The election step runs (`/ElectionProcess`).
    pub process: bool,
    /// The calendar of `election.inc` is usable.
    pub scheduled: bool,
    /// The lord, when there is one.
    pub lord: Option<Named>,
    /// The election.
    pub election: ElectionRow,
    /// The running lord events.
    pub events: Vec<LordEventRow>,
    /// The skills in table order.
    pub skills: Vec<LordSkillRow>,
    /// The EXP factor of all events (`1 + sum`).
    pub exp_factor: f32,
    /// The drop factor of all events.
    pub item_factor: f32,
}

/// The lord panel of `g`.
pub(super) fn view(g: &Game) -> LordPanel {
    let lord = &g.services.event.lord;
    let el = lord.election();
    let (exp_factor, item_factor) = lord.factors();
    LordPanel {
        process: lord.enabled(),
        scheduled: lord.scheduled,
        lord: lord.lord().map(|c| named_char(g, c)),
        election: ElectionRow {
            id: el.id,
            state: state_name(el.state).to_owned(),
            state_code: i32::from(el.state.code()),
            begin_at: (el.begin_at.0 != 0).then(|| stamp_secs(g, el.begin_at.0)),
            requirement: el.requirement,
            candidates: el
                .candidates
                .iter()
                .map(|c| CandidateRow {
                    character: named_char(g, c.id),
                    deposit: c.deposit,
                    votes: c.votes,
                    pledge: c.pledge.clone(),
                    created_at: stamp_secs(g, c.created_at.0),
                })
                .collect(),
            voters: u32::try_from(el.voters.len()).unwrap_or(u32::MAX),
        },
        events: lord
            .events()
            .iter()
            .map(|e| LordEventRow {
                creator: named_char(g, e.creator),
                minutes_left: e.ticks,
                exp_factor: e.exp_factor,
                item_factor: e.item_factor,
            })
            .collect(),
        skills: lord
            .skill_order
            .iter()
            .map(|&id| {
                let def = g.data.lord.skills.iter().find(|k| k.id == id);
                LordSkillRow {
                    skill: id,
                    name: def.map_or_else(|| format!("#{id}"), |k| k.name.clone()),
                    minutes_left: lord.skill_tick(id),
                    cooltime: def.map_or(0, |k| k.cooltime),
                }
            })
            .collect(),
        exp_factor,
        item_factor,
    }
}
