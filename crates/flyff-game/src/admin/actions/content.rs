//! The content panels' actions (Plan/25 §7.3; **WP-ADMIN-31**): `AdminCmd::ContentAction(ContentAction{verb, expect})`.
//!
//! Each verb calls the SAME pure owner function as the `/content` verb or the GM row it mirrors (`gm/cmd/content/*.rs`,
//! `gm/cmd/siege.rs`), so there is one transition. The command is recorded like every `AdminCmd`, answers at once and
//! is not deferred. The answer is `AdminOutput::Lines([state before, state after])` in the owners' `state_line` form
//! (`sr: ...`, `tax: ...`, `rr: ...`, `quiz: ...`, `gc1to1: ...`; the siege and instance verbs compose theirs). The
//! verbs that only set a deadline or a request (`SrNext`, `SrClose`, `SiegeNext`, `SiegeStop`, `SiegeCancel`,
//! `Gc1to1Next`, `RrNext`, `RrFinish`) still show the OLD state in the second line: the owner's one-second slot item
//! runs the transition within a second and the UI polls. `QuizOpen` answers `quiz: Loading` (the question read is
//! asynchronous).
//!
//! **Rules.** (1) The flag gate comes first: `Sr*` need `events.secret_room`, `Siege*` `events.guild_combat`, `Gc1to1*`
//! `events.guild_combat_1to1`, `Rr*` `events.rainbow_race`, read live (`/le` switches a branch at runtime); a gated
//! verb answers `Invalid` with `"<feature> is off (events.<key>)"` and changes nothing. (2) A refused owner call
//! answers `StaleTarget` with the legacy wording and the current state line ("the console's view was stale",
//! Plan/25 §3.12); `NoConfig` (no usable `QuizEvent.lua`) is `Invalid`. (3) `expect` is compared with the manager state
//! BEFORE the call (the first word of the state line, ASCII case-insensitive) and a mismatch is `StaleTarget` naming
//! the current state. (4) `RrFinish` is `skip_wait` accepted in `Progress` only. (5) `QuizOpen` passes `by = None`: the
//! PD-12 refusal arrives asynchronously in the quiz's `last_refusal`, which the panel shows. (6) `InstanceClose`
//! destroys the dungeon of `(world, party_of_layer(layer))` like the original's `DestroyDungeonLayer` (no game-side
//! audit line: the HTTP layer's `admin.content` record is the audit). (7) Group caps and rank protection do not apply
//! (no character is a target). (8) Times come from `ctx.clock` (no `Instant::now`).

use crate::admin::queries::content::siege::{state_name as siege_state, war_state_name};
use crate::admin::types::{AdminErrorCode, AdminFailure};
use crate::ctx::{GameCtx, Services};
use crate::event::quiz::gm as quiz_gm;
use crate::event::rainbow::RrState;
use crate::event::rainbow::gm as rr_gm;
use crate::event::secret_room::gm as sr_gm;
use crate::event::tax::gm as tax_gm;
use crate::gm::cmd::content::{
    ALREADY_OPEN, GC1TO1_OFF, IS_CLOSE_STATE, NOT_CLOSE_STATE, NOT_WAR_STATE, RAINBOW_OFF,
    SECRET_ROOM_OFF,
};
use crate::gm::cmd::siege::{
    GUILD_COMBAT_OFF, IS_CLOSE_STATE as SIEGE_IS_CLOSE, NOT_CLOSE_STATE as SIEGE_NOT_CLOSE,
};
use crate::input::{AdminActor, AdminOutput};
use crate::social::gc1to1::gm as gc_gm;
use crate::social::siege::{SiegeState, StopWar, schedule};
use flyff_common::config::EventId;
use flyff_common::{LayerId, WorldId};

/// What a content action does (the verbs of the table in the module documentation).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ContentVerb {
    /// `/tan`: the weekly tax change now.
    TaxApplyNow,
    /// `/content tax pay`: the daily payout now.
    TaxPay,
    /// `/sropen`.
    SrOpen,
    /// `/srnext`.
    SrNext,
    /// `/srclose`.
    SrClose,
    /// `/gcopen`.
    SiegeOpen,
    /// `/gcnext`.
    SiegeNext,
    /// `/gcclose` (0): the siege ends WITH results.
    SiegeStop,
    /// `/gcclose 1`: nothing is persisted.
    SiegeCancel,
    /// `/gc1to1open [1]`.
    Gc1to1Open {
        /// The argument 1: the unclaimed refunds of the last event stay claimable.
        server_down: bool,
    },
    /// `/gc1to1next`.
    Gc1to1Next,
    /// `/gc1to1close`.
    Gc1to1Close,
    /// `/content rr application`.
    RrApplication,
    /// `/content rr open` (from `Closed` or `Application`).
    RrOpen,
    /// `/rrnext`.
    RrNext,
    /// `/rrnext` in `Progress` only: the race ends at the next second.
    RrFinish,
    /// `/qeo`.
    QuizOpen,
    /// `/content quiz next` (one step at once).
    QuizNext,
    /// `/qec`.
    QuizClose,
    /// Destroy the dungeon on `layer` of the instance world `world`.
    InstanceClose {
        /// The dungeon world.
        world: WorldId,
        /// The layer (= the party id).
        layer: LayerId,
    },
}

/// One content action.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ContentAction {
    /// What to do.
    pub verb: ContentVerb,
    /// The manager state the console showed (the first word of the state line); a mismatch is `StaleTarget`.
    pub expect: Option<String>,
}

/// The feature a verb belongs to.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Family {
    Tax,
    Sr,
    Siege,
    Gc1to1,
    Rr,
    Quiz,
    Instance,
}

fn family_of(v: ContentVerb) -> Family {
    use ContentVerb::*;
    match v {
        TaxApplyNow | TaxPay => Family::Tax,
        SrOpen | SrNext | SrClose => Family::Sr,
        SiegeOpen | SiegeNext | SiegeStop | SiegeCancel => Family::Siege,
        Gc1to1Open { .. } | Gc1to1Next | Gc1to1Close => Family::Gc1to1,
        RrApplication | RrOpen | RrNext | RrFinish => Family::Rr,
        QuizOpen | QuizNext | QuizClose => Family::Quiz,
        InstanceClose { .. } => Family::Instance,
    }
}

/// The event flag a family runs behind and the text of its refusal.
fn gate_of(f: Family) -> Option<(EventId, &'static str)> {
    match f {
        Family::Sr => Some((EventId::SecretRoom, SECRET_ROOM_OFF)),
        Family::Siege => Some((EventId::GuildCombat, GUILD_COMBAT_OFF)),
        Family::Gc1to1 => Some((EventId::GuildCombat1to1, GC1TO1_OFF)),
        Family::Rr => Some((EventId::RainbowRace, RAINBOW_OFF)),
        Family::Tax | Family::Quiz | Family::Instance => None,
    }
}

/// The siege's state line: `siege: <State>, <WarState>, step <n>, <k> bidders[, stop <early|gm_cancel>]`.
pub fn siege_line(svc: &Services) -> String {
    let s = &svc.social.siege;
    let mut line = format!(
        "siege: {}, {}, step {}, {} bidders",
        siege_state(s.state()),
        war_state_name(s.war_state()),
        s.step(),
        s.n_bidders()
    );
    match s.stop_war() {
        StopWar::None => {}
        StopWar::Early => line.push_str(", stop early"),
        StopWar::GmCancel => line.push_str(", stop gm_cancel"),
    }
    line
}

/// The state line of the family (the owners' `state_line`).
fn line_of(svc: &Services, ctx: &GameCtx<'_>, f: Family) -> String {
    match f {
        Family::Tax => tax_gm::state_line(svc, ctx),
        Family::Sr => sr_gm::state_line(svc, ctx),
        Family::Siege => siege_line(svc),
        Family::Gc1to1 => gc_gm::state_line(svc, ctx),
        Family::Rr => rr_gm::state_line(svc, ctx),
        Family::Quiz => quiz_gm::state_line(svc, ctx),
        Family::Instance => format!("instances: {} running", svc.event.instances.count()),
    }
}

/// The manager state of a state line: the word after `"<key>: "`, up to the first comma.
fn state_word(line: &str) -> &str {
    let after = line.split_once(": ").map_or(line, |(_, r)| r);
    after.split(',').next().unwrap_or(after).trim()
}

fn stale(svc: &Services, ctx: &GameCtx<'_>, f: Family, text: &str) -> AdminFailure {
    AdminFailure::new(
        AdminErrorCode::StaleTarget,
        format!("{text} (now: {})", line_of(svc, ctx, f)),
    )
}

/// `ContentAction`: see the module documentation.
pub(super) fn content_action(
    svc: &mut Services,
    ctx: &mut GameCtx<'_>,
    _actor: AdminActor,
    cmd: ContentAction,
) -> AdminOutput {
    let family = family_of(cmd.verb);
    if let ContentVerb::InstanceClose { world, layer } = cmd.verb {
        return instance_close(svc, ctx, world, layer);
    }
    if let Some((flag, off)) = gate_of(family)
        && ctx.live.event_state(flag) == 0
    {
        return AdminOutput::Failed(AdminFailure::new(AdminErrorCode::Invalid, off));
    }
    let before = line_of(svc, ctx, family);
    if let Some(want) = &cmd.expect
        && !state_word(&before).eq_ignore_ascii_case(want.trim())
    {
        return AdminOutput::Failed(AdminFailure::new(
            AdminErrorCode::StaleTarget,
            format!(
                "the state moved: expected {want}, it is {} now ({before})",
                state_word(&before)
            ),
        ));
    }
    if let Err(f) = run_verb(svc, ctx, cmd.verb, family) {
        return AdminOutput::Failed(f);
    }
    AdminOutput::Lines(vec![before, line_of(svc, ctx, family)])
}

/// The owner call of a verb; a refusal is the failure the answer carries.
fn run_verb(
    svc: &mut Services,
    ctx: &mut GameCtx<'_>,
    verb: ContentVerb,
    family: Family,
) -> Result<(), AdminFailure> {
    use ContentVerb::*;
    match verb {
        TaxApplyNow => {
            tax_gm::apply_now(svc, ctx).map_err(|e| stale(svc, ctx, family, &format!("tax: {e}")))
        }
        TaxPay => {
            tax_gm::pay_now(svc, ctx);
            Ok(())
        }
        SrOpen => sr_gm::force_open(svc, ctx).map_err(|_| stale(svc, ctx, family, NOT_CLOSE_STATE)),
        SrNext => {
            sr_gm::skip_wait(svc, ctx);
            Ok(())
        }
        SrClose => sr_gm::force_close(svc, ctx).map_err(|_| stale(svc, ctx, family, NOT_WAR_STATE)),
        SiegeOpen => {
            if svc.social.siege.state() != SiegeState::Close {
                return Err(stale(svc, ctx, family, SIEGE_NOT_CLOSE));
            }
            schedule::open(svc, ctx).map_err(|_| stale(svc, ctx, family, SIEGE_NOT_CLOSE))
        }
        SiegeNext => {
            if svc.social.siege.state() == SiegeState::Close {
                return Err(stale(svc, ctx, family, SIEGE_IS_CLOSE));
            }
            svc.social.siege.skip_timer();
            Ok(())
        }
        SiegeStop | SiegeCancel => {
            if svc.social.siege.state() == SiegeState::Close {
                return Err(stale(svc, ctx, family, SIEGE_IS_CLOSE));
            }
            let stop = if verb == SiegeStop {
                StopWar::Early
            } else {
                StopWar::GmCancel
            };
            svc.social.siege.request_stop(stop);
            Ok(())
        }
        Gc1to1Open { server_down } => {
            gc_gm::open(svc, ctx, server_down).map_err(|_| stale(svc, ctx, family, ALREADY_OPEN))
        }
        Gc1to1Next => {
            gc_gm::skip_timer(svc, ctx).map_err(|_| stale(svc, ctx, family, IS_CLOSE_STATE))
        }
        Gc1to1Close => {
            gc_gm::close_all(svc, ctx).map_err(|_| stale(svc, ctx, family, IS_CLOSE_STATE))
        }
        RrApplication => rr_gm::force_application(svc, ctx)
            .map_err(|_| stale(svc, ctx, family, "rr: application needs the Closed state")),
        RrOpen => rr_gm::force_open(svc, ctx, true).map_err(|_| {
            stale(
                svc,
                ctx,
                family,
                "rr: open needs the Closed or Application state",
            )
        }),
        RrNext => {
            rr_gm::skip_wait(svc);
            Ok(())
        }
        RrFinish => {
            if svc.event.rainbow.state != RrState::Progress {
                return Err(stale(
                    svc,
                    ctx,
                    family,
                    "rr: finish needs the Progress state",
                ));
            }
            rr_gm::skip_wait(svc);
            Ok(())
        }
        QuizOpen => quiz_gm::open(svc, ctx, None).map_err(|e| match e {
            quiz_gm::QuizGmError::NoConfig(why) => {
                AdminFailure::new(AdminErrorCode::Invalid, format!("quiz: {why}"))
            }
            other => stale(svc, ctx, family, &format!("quiz: {other}")),
        }),
        QuizNext => quiz_gm::state_next(svc, ctx)
            .map_err(|e| stale(svc, ctx, family, &format!("quiz: {e}"))),
        QuizClose => {
            quiz_gm::close(svc, ctx).map_err(|e| stale(svc, ctx, family, &format!("quiz: {e}")))
        }
        InstanceClose { .. } => Err(AdminFailure::new(
            AdminErrorCode::Internal,
            "an instance close is handled before the flag gate",
        )),
    }
}

/// `InstanceClose{world, layer}`: the instance `(world, party_of_layer(layer))` must exist (else `StaleTarget`, "the
/// dungeon is gone").
fn instance_close(
    svc: &mut Services,
    ctx: &mut GameCtx<'_>,
    world: WorldId,
    layer: LayerId,
) -> AdminOutput {
    let Some(party) = crate::event::instance::party_of_layer(layer) else {
        return AdminOutput::Failed(AdminFailure::new(
            AdminErrorCode::StaleTarget,
            format!("the dungeon is gone: layer {} is no party layer", layer.0),
        ));
    };
    let info = svc
        .event
        .instances
        .list()
        .into_iter()
        .find(|i| i.world == world && i.party == party);
    let Some(i) = info else {
        return AdminOutput::Failed(AdminFailure::new(
            AdminErrorCode::StaleTarget,
            format!("the dungeon is gone: world {} layer {}", world.0, layer.0),
        ));
    };
    let before = format!(
        "instance {}/{}: {:?}, {} kills, {} players",
        world.0, layer.0, i.state, i.kill_count, i.player_count
    );
    if !crate::event::instance::admin_close(svc, ctx, world, party) {
        return AdminOutput::Failed(AdminFailure::new(
            AdminErrorCode::StaleTarget,
            format!("the dungeon is gone: world {} layer {}", world.0, layer.0),
        ));
    }
    AdminOutput::Lines(vec![
        before,
        format!("instance {}/{}: closed", world.0, layer.0),
    ])
}
