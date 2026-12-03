//! The quiz panel (Plan/25 §7.3, 22 §15): the round state with its countdown, the type, the questions of the run and
//! the last refusal of an open (PD-12: the shipped data has no questions). The question SETS come from the database
//! on the server side; no question text and no answer is ever part of this view.

use crate::tick::Game;
use flyff_data::lua_config::{QUIZ_TYPE_4C, QUIZ_TYPE_OX};
use flyff_db::QuizType;
use serde::Serialize;

/// The quiz panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct QuizPanel {
    /// A quiz runs (the closing wait included).
    pub running: bool,
    /// An open waits for the answer of the question read.
    pub loading: bool,
    /// The phase name (`Close`, `Open`, `CloseWait`, `WatchingZoneOpen`, `Question`, `CorrectAnswer`, `DropOut`,
    /// `Winner`).
    pub phase: String,
    /// The `QE_*` code.
    pub phase_code: i32,
    /// `ox` or `4c` once a quiz runs.
    pub quiz_type: Option<&'static str>,
    /// The type `QuizEvent.lua` configures (what an open will use); `None` without a usable script.
    pub configured_type: Option<&'static str>,
    /// Milliseconds to the next phase change, when a quiz runs.
    pub remaining_ms: Option<u64>,
    /// The game-time deadline of the phase (`next`).
    pub next_ms: u64,
    /// The event id of the run.
    pub event_id: u32,
    /// The questions loaded for the run.
    pub questions: u32,
    /// The questions still to ask.
    pub questions_left: u32,
    /// The number of the question on screen.
    pub question_no: i32,
    /// Why the last open was refused (until the next successful one).
    pub refused: Option<String>,
}

fn type_name(t: QuizType) -> &'static str {
    match t {
        QuizType::Ox => "ox",
        QuizType::FourChoice => "4c",
    }
}

/// The quiz panel of `g`.
pub(super) fn view(g: &Game) -> QuizPanel {
    let q = &g.services.event.quiz;
    let j = q.to_json(g.clock.game_ms);
    let int = |k: &str| j.get(k).and_then(serde_json::Value::as_i64).unwrap_or(0);
    let configured = g.data.lua.quiz.as_ref().and_then(|c| match c.quiz_type {
        t if t == QUIZ_TYPE_OX => Some("ox"),
        t if t == QUIZ_TYPE_4C => Some("4c"),
        _ => None,
    });
    QuizPanel {
        running: q.is_running(),
        loading: j.get("loading").and_then(serde_json::Value::as_bool) == Some(true),
        phase: q.phase().name().to_owned(),
        phase_code: q.phase().code(),
        quiz_type: q.quiz_type().map(type_name),
        configured_type: configured,
        remaining_ms: q.remaining(g.clock.game_ms),
        next_ms: u64::try_from(int("next_ms")).unwrap_or(0),
        event_id: q.event_id(),
        questions: u32::try_from(int("questions")).unwrap_or(0),
        questions_left: u32::try_from(q.questions_left()).unwrap_or(u32::MAX),
        question_no: i32::try_from(int("question_no")).unwrap_or(0),
        refused: q.last_refusal().map(str::to_owned),
    }
}
