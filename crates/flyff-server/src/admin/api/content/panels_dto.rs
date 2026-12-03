//! The DTOs of the content panels (Plan/25 §7.3, §11.10; **WP-ADMIN-31**): the read view of each panel
//! ([`PanelViewDto`], a `panel`-tagged union nested as `body`), the body of an action and its answer, the quiz
//! question sets and the answer of the question import. Generated into `web/src/admin/gen/dto.ts`
//! (`declare_ts`, called by `content::dto::declare`).
//!
//! The panel structs mirror `flyff_game::admin::queries::content` field for field: the game views derive `Serialize`
//! and [`view_dto`] reads them back through serde (`deny_unknown_fields` on every mirror makes a field that one side
//! has and the other lacks an error, and `the_dto_mirrors_read_every_panel_of_the_game` pins it for all ten panels).
//! The names carry a `Panel`-style prefix because the registry row of `content/dto.rs` is already `PanelDto`.
//! Conventions as in [`crate::admin::dto`]: response types write every key (`null` when empty); times are
//! [`PanelStamp`]s (the raw Unix milliseconds plus the text in the server zone and in UTC).

use super::dto::ModifierRow;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A moment: raw, in the server zone and in UTC.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct PanelStamp {
    /// Unix milliseconds.
    pub unix_ms: i64,
    /// `YYYY-MM-DD HH:MM:SS` in the server time zone.
    pub local: String,
    /// `YYYY-MM-DD HH:MM:SS` in UTC.
    pub utc: String,
}

/// A character or a guild with its name.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct PanelNamed {
    /// The id.
    pub id: u32,
    /// The name (`#<id>` when unknown).
    pub name: String,
}

/// The event flag a panel's feature runs behind.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct PanelFlag {
    /// The configuration key (`events.rainbow_race`).
    pub key: String,
    /// The flag is on now.
    pub on: bool,
}

// ---- events ----------------------------------------------------------------------------------------------------------------

/// One script family.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct EventFamilyDto {
    /// `event`, `tax`, `secret_room`, `rainbow_race` or `guild_combat_1to1`.
    pub family: String,
    /// `ready`, `missing` or `faulted`.
    pub status: String,
    /// The fault text of a faulted family.
    pub error: Option<String>,
    /// When it faulted (game milliseconds).
    pub faulted_at_ms: Option<u64>,
}

/// One event of `GetAllEventList`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct PanelLuaEventDto {
    /// The event id.
    pub id: u32,
    /// Its title.
    pub title: String,
    /// Its state.
    pub state: i32,
}

/// One running Lua event.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct PanelRunningEventDto {
    /// The event id.
    pub id: u32,
    /// Its description.
    pub desc: String,
}

/// One wall job of the event documents.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct PanelJobDto {
    /// The job name.
    pub name: String,
    /// `periodic`, `slot` or `wall`.
    pub kind: String,
    /// The readable schedule.
    pub schedule: String,
    /// The gate is open.
    pub gate_open: bool,
    /// How many times it ran.
    pub runs: u64,
    /// The next fire.
    pub next: Option<PanelStamp>,
}

/// The Event.lua and scheduler panel.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct EventsPanelDto {
    /// The script families.
    pub families: Vec<EventFamilyDto>,
    /// The `Event` family is ready (the event list is real).
    pub events_ready: bool,
    /// The Event.lua events.
    pub events: Vec<PanelLuaEventDto>,
    /// The running events.
    pub running: Vec<PanelRunningEventDto>,
    /// The rate modifiers with their sources (the rows of `GET /admin/api/events/modifiers`).
    pub modifiers: Vec<ModifierRow>,
    /// The event wall jobs and the two siege jobs.
    pub jobs: Vec<PanelJobDto>,
}

// ---- lord ------------------------------------------------------------------------------------------------------------------

/// One candidate.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct LordCandidateDto {
    /// The character.
    pub character: PanelNamed,
    /// The deposit in penya.
    pub deposit: i64,
    /// The votes.
    pub votes: i32,
    /// The pledge.
    pub pledge: String,
    /// When the candidacy was created.
    pub created_at: PanelStamp,
}

/// The election.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct LordElectionDto {
    /// The election id.
    pub id: u32,
    /// `Ready`, `Candidacy`, `Vote` or `Expired`.
    pub state: String,
    /// The wire code.
    pub state_code: i32,
    /// When the candidacy starts.
    pub begin_at: Option<PanelStamp>,
    /// The votes needed to win.
    pub requirement: i32,
    /// The candidates.
    pub candidates: Vec<LordCandidateDto>,
    /// How many electors voted.
    pub voters: u32,
}

/// One running lord event.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct LordEventDto {
    /// Who created it.
    pub creator: PanelNamed,
    /// Minutes left.
    pub minutes_left: i32,
    /// The EXP factor it adds.
    pub exp_factor: f32,
    /// The drop factor it adds.
    pub item_factor: f32,
}

/// One lord skill.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct LordSkillDto {
    /// The skill id.
    pub skill: u32,
    /// Its name.
    pub name: String,
    /// Minutes left of the cooldown.
    pub minutes_left: i32,
    /// The full cool time in minutes.
    pub cooltime: i32,
}

/// The lord panel.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct LordPanelDto {
    /// The election step runs.
    pub process: bool,
    /// The calendar is usable.
    pub scheduled: bool,
    /// The lord.
    pub lord: Option<PanelNamed>,
    /// The election.
    pub election: LordElectionDto,
    /// The running lord events.
    pub events: Vec<LordEventDto>,
    /// The skills.
    pub skills: Vec<LordSkillDto>,
    /// The EXP factor of all events.
    pub exp_factor: f32,
    /// The drop factor of all events.
    pub item_factor: f32,
}

// ---- tax -------------------------------------------------------------------------------------------------------------------

/// One kind of tax.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct TaxKindDto {
    /// `sales`, `purchase` or `admission`.
    pub kind: String,
    /// The rate now.
    pub rate: i32,
    /// The rate from the next change on.
    pub next_rate: i32,
    /// How many taxed bookings.
    pub count: i32,
    /// The collected penya below one Perin.
    pub gold: i32,
    /// The collected Perins.
    pub perin: i32,
}

/// One entry.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct TaxEntryDto {
    /// `east`, `west` or `all`.
    pub area: String,
    /// The owner now (a guild, or the lord for `all`).
    pub owner: Option<PanelNamed>,
    /// The owner from the next change on.
    pub next_owner: Option<PanelNamed>,
    /// The next owner has chosen the rates.
    pub rate_set: bool,
    /// The kinds.
    pub kinds: Vec<TaxKindDto>,
}

/// The tax panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct TaxPanelDto {
    /// The lord election votes.
    pub voting: bool,
    /// The round in force.
    pub round: u32,
    /// When the round started.
    pub changed_at: PanelStamp,
    /// The next weekly change.
    pub next_change: Option<PanelStamp>,
    /// Seconds to the next change.
    pub next_change_in_s: i64,
    /// The local date of the last payout.
    pub last_paid_on: Option<String>,
    /// The minimum rate.
    pub min_rate: i32,
    /// The maximum rate.
    pub max_rate: i32,
    /// East, West and All.
    pub entries: Vec<TaxEntryDto>,
}

// ---- secret room -----------------------------------------------------------------------------------------------------------

/// One tender.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct SrTenderDto {
    /// The guild.
    pub guild: PanelNamed,
    /// The tender in penya.
    pub penya: i32,
    /// The war state.
    pub war: String,
    /// The kills.
    pub kills: i32,
    /// The room world.
    pub room: Option<u32>,
    /// The line-up.
    pub lineup: Vec<PanelNamed>,
    /// The monsters still to spawn.
    pub pending: i32,
}

/// One side.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct SrSideDto {
    /// The continent code.
    pub continent: u8,
    /// `East` or `West`.
    pub name: String,
    /// The side state.
    pub state: String,
    /// Milliseconds to the side's deadline.
    pub remain_ms: u32,
    /// The guilds that failed.
    pub failed: u32,
    /// The tenders.
    pub tenders: Vec<SrTenderDto>,
}

/// The secret-room panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct SecretRoomPanelDto {
    /// The manager state.
    pub state: String,
    /// The wire code.
    pub state_code: i32,
    /// Milliseconds to the manager's deadline.
    pub remain_ms: u32,
    /// The round.
    pub round: u32,
    /// Tender rows waiting for the close batch.
    pub pending_result: u32,
    /// The sides.
    pub sides: Vec<SrSideDto>,
}

// ---- guild siege -----------------------------------------------------------------------------------------------------------

/// One bidder.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct SiegeBidderDto {
    /// The guild.
    pub guild: PanelNamed,
    /// The bid in penya.
    pub fee: u32,
    /// The entry counts.
    pub active: bool,
    /// The stored status.
    pub status: String,
    /// The place in the ranking.
    pub rank: Option<u32>,
    /// Among the admitted guilds.
    pub admitted: bool,
    /// When the guild first applied.
    pub applied_at: PanelStamp,
}

/// The numbers of `GuildCombat.txt`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct SiegeConfigDto {
    /// The minimum bid.
    pub join_penya: i32,
    /// The minimum guild level.
    pub guild_level: i32,
    /// The minimum number of bidders.
    pub min_join_guild_size: i32,
    /// The admitted guilds.
    pub max_join_guild_size: i32,
}

/// The guild-siege panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct SiegePanelDto {
    /// The state.
    pub state: String,
    /// The wire code.
    pub state_code: i32,
    /// The war state.
    pub war_state: String,
    /// The war state code.
    pub war_state_code: i32,
    /// The siege id.
    pub siege_id: u32,
    /// When it opened.
    pub opened_at: Option<PanelStamp>,
    /// The script row that runs next.
    pub step: u32,
    /// Seconds to the next script row.
    pub step_in_s: u32,
    /// `none`, `early` or `gm_cancel`.
    pub stop_request: String,
    /// A GM cancelled this siege.
    pub gm_cancelled: bool,
    /// The bid entries.
    pub bidders: Vec<SiegeBidderDto>,
    /// The active bidders.
    pub n_bidders: u32,
    /// The sum of the admitted bids.
    pub prize_pool: i64,
    /// The winner of the last siege.
    pub win_guild: Option<PanelNamed>,
    /// Its consecutive wins.
    pub win_count: i32,
    /// The best player of the last siege.
    pub best_player: Option<PanelNamed>,
    /// The next fire of the weekly opening.
    pub next_open: Option<PanelStamp>,
    /// The script numbers.
    pub config: SiegeConfigDto,
}

// ---- 1:1 guild combat ------------------------------------------------------------------------------------------------------

/// One tendering guild.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct Gc1to1TenderDto {
    /// The guild.
    pub guild: PanelNamed,
    /// The tender in penya.
    pub penya: i32,
    /// The line-up size.
    pub lineup: u32,
    /// The arena stage once paired.
    pub stage: Option<u8>,
    /// When the amount was set.
    pub tendered_at: PanelStamp,
}

/// One failed tender.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct Gc1to1FailedDto {
    /// The guild.
    pub guild: PanelNamed,
    /// The tender in penya.
    pub penya: i32,
}

/// One side of an arena.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct Gc1to1ArenaSideDto {
    /// The guild.
    pub guild: PanelNamed,
    /// The line-up size.
    pub lineup: u32,
    /// The lives left.
    pub lives: i32,
    /// The rounds won.
    pub wins: i32,
    /// The last round's result.
    pub last: String,
}

/// One arena.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct Gc1to1ArenaDto {
    /// The arena world.
    pub world: u32,
    /// The stage.
    pub stage: u8,
    /// The arena state.
    pub state: String,
    /// The wire code.
    pub state_code: i32,
    /// The round being fought.
    pub prog: u32,
    /// The number of rounds.
    pub total: u32,
    /// The close wait ran.
    pub ended: bool,
    /// The two sides.
    pub sides: Vec<Gc1to1ArenaSideDto>,
}

/// The numbers of the script.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct Gc1to1ConfigDto {
    /// The minimum tender.
    pub min_join_penya: i32,
    /// The minimum guild level.
    pub min_guild_level: i32,
    /// Fewer tenders cancel the opening.
    pub min_join_guild: i32,
    /// The guilds that fight.
    pub max_join_guild: i32,
    /// The smallest line-up.
    pub min_join_player: i32,
    /// The largest line-up.
    pub max_join_player: i32,
}

/// The 1:1 guild combat panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct Gc1to1PanelDto {
    /// The state.
    pub state: String,
    /// The wire code.
    pub state_code: i32,
    /// Milliseconds to the manager timer.
    pub remaining_ms: u32,
    /// The round.
    pub round: u32,
    /// The tenders.
    pub tenders: Vec<Gc1to1TenderDto>,
    /// The failed tenders.
    pub failed: Vec<Gc1to1FailedDto>,
    /// The arenas.
    pub arenas: Vec<Gc1to1ArenaDto>,
    /// The next fire of the opening job.
    pub next_open: Option<PanelStamp>,
    /// The script numbers.
    pub config: Gc1to1ConfigDto,
}

// ---- rainbow race ----------------------------------------------------------------------------------------------------------

/// One applicant or racer.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct RainbowRacerDto {
    /// The character.
    pub character: PanelNamed,
    /// The bit of the game being played.
    pub now_game: u16,
    /// The bits of the completed games.
    pub completed_mask: u16,
    /// How many of the seven games are completed.
    pub completed: u32,
    /// Finished at the end NPC.
    pub finished: bool,
    /// The finishing place, 0 while not finished.
    pub ranking: i32,
    /// When the character applied.
    pub applied_at: PanelStamp,
}

/// The rainbow-race panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct RainbowPanelDto {
    /// The state.
    pub state: String,
    /// The legacy code.
    pub state_code: u8,
    /// Milliseconds to the next transition.
    pub remain_ms: u32,
    /// The round.
    pub round: u32,
    /// Applicants and racers.
    pub applicants: u32,
    /// A GM holds the application state.
    pub gm_hold: bool,
    /// Eliminated racers.
    pub failed: u32,
    /// The racers.
    pub racers: Vec<RainbowRacerDto>,
    /// The finishing order.
    pub ranking: Vec<PanelNamed>,
    /// The previous race's ranking.
    pub prev_ranking: Vec<PanelNamed>,
    /// The next fire of the opening job.
    pub next_open: Option<PanelStamp>,
}

// ---- quiz ------------------------------------------------------------------------------------------------------------------

/// The enabled questions of one type in the database.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct QuizSetDto {
    /// `ox` or `4c`.
    pub quiz_type: String,
    /// Enabled questions.
    pub enabled: u32,
    /// Enabled questions never asked.
    pub never_asked: u32,
    /// When a question of the set was last asked (Unix seconds).
    pub last_asked: Option<i64>,
}

/// The question sets: no question text and no answer is ever sent.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct QuizSetsDto {
    /// One row per type.
    pub sets: Vec<QuizSetDto>,
}

/// The quiz panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct QuizPanelDto {
    /// A quiz runs.
    pub running: bool,
    /// An open waits for its questions.
    pub loading: bool,
    /// The phase name.
    pub phase: String,
    /// The `QE_*` code.
    pub phase_code: i32,
    /// `ox` or `4c` once a quiz runs.
    pub quiz_type: Option<String>,
    /// The type `QuizEvent.lua` configures.
    pub configured_type: Option<String>,
    /// Milliseconds to the next phase change.
    pub remaining_ms: Option<u64>,
    /// The game-time deadline of the phase.
    pub next_ms: u64,
    /// The event id.
    pub event_id: u32,
    /// The questions loaded for the run.
    pub questions: u32,
    /// The questions still to ask.
    pub questions_left: u32,
    /// The number of the question on screen.
    pub question_no: i32,
    /// Why the last open was refused.
    pub refused: Option<String>,
    /// The question sets of the database; `null` when they could not be read (see `sets_error`).
    #[serde(default)]
    pub sets: Option<QuizSetsDto>,
    /// The message of a failed read of the sets.
    #[serde(default)]
    pub sets_error: Option<String>,
}

// ---- instances -------------------------------------------------------------------------------------------------------------

/// One running dungeon.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct InstanceDto {
    /// The dungeon world.
    pub world: u32,
    /// The dungeon's name.
    pub dungeon: String,
    /// The layer id.
    pub layer: i32,
    /// The party.
    pub party: u32,
    /// The party leader.
    pub leader: Option<PanelNamed>,
    /// The party members.
    pub members: u32,
    /// `normal`, `mid_boss`, `boss` or `cleared`.
    pub state: String,
    /// The monsters that fell.
    pub kill_count: u32,
    /// The counted members.
    pub player_count: i32,
    /// When it was created (game milliseconds).
    pub created_at_ms: u64,
    /// Its age in seconds.
    pub age_s: u64,
    /// Monsters alive on the layer.
    pub monsters: u32,
    /// Players on the layer.
    pub players: u32,
    /// The layer is live.
    pub layer_live: bool,
}

/// The instance panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct InstancesPanelDto {
    /// The most dungeon layers at a time.
    pub max_instance_dungeon: i32,
    /// Characters with cooldown records.
    pub cooldown_characters: u32,
    /// Running leaver kick timers.
    pub kick_timers: u32,
    /// The dungeons.
    pub rows: Vec<InstanceDto>,
}

// ---- housing ---------------------------------------------------------------------------------------------------------------

/// One guild house (also what the guild drawer's House tab shows).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct GuildHouseDto {
    /// The guild.
    pub guild: PanelNamed,
    /// The house world.
    pub world: u32,
    /// The end of the paid upkeep; `null` = expired.
    pub upkeep_until: Option<PanelStamp>,
    /// The upkeep ran out.
    pub expired: bool,
    /// Days of upkeep left.
    pub days_left: Option<i64>,
    /// When the house was bought.
    pub created_at: PanelStamp,
    /// Listed furniture.
    pub furniture_listed: u32,
    /// Installed furniture.
    pub furniture_installed: u32,
    /// The next keep time that ends.
    pub next_furniture_expiry: Option<PanelStamp>,
    /// The room layer is live.
    pub layer_live: bool,
    /// Players inside.
    pub players_inside: u32,
}

/// What the guild list shows of a house.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct GuildHouseBriefDto {
    /// The end of the paid upkeep in Unix seconds; 0 = expired.
    pub upkeep_until: i64,
    /// The upkeep ran out.
    pub expired: bool,
    /// Installed furniture.
    pub installed: u32,
}

/// One loaded personal room.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct HousingRoomDto {
    /// The owner.
    pub owner: PanelNamed,
    /// List entries.
    pub items: u32,
    /// Installed pieces.
    pub installed: u32,
    /// Entries whose list-up is unconfirmed.
    pub pending: u32,
    /// Friends who may enter.
    pub visitors: u32,
    /// `live`, `draining` or `none`.
    pub layer: String,
    /// Players inside.
    pub inside: u32,
}

/// The housing panel.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct HousingPanelDto {
    /// The guild houses.
    pub guild_houses: Vec<GuildHouseDto>,
    /// The personal rooms in memory (owners in the world only).
    pub rooms: Vec<HousingRoomDto>,
}

// ---- the view --------------------------------------------------------------------------------------------------------------

/// The body of a panel view, tagged with the panel id.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "panel", rename_all = "kebab-case")]
pub enum PanelBodyDto {
    /// `events`.
    Events(EventsPanelDto),
    /// `lord`.
    Lord(LordPanelDto),
    /// `tax`.
    Tax(TaxPanelDto),
    /// `secret-room`.
    SecretRoom(SecretRoomPanelDto),
    /// `guild-siege`.
    GuildSiege(SiegePanelDto),
    /// `gc1to1`.
    Gc1to1(Gc1to1PanelDto),
    /// `rainbow-race`.
    RainbowRace(RainbowPanelDto),
    /// `quiz`.
    Quiz(QuizPanelDto),
    /// `instances`.
    Instances(InstancesPanelDto),
    /// `housing`.
    Housing(HousingPanelDto),
}

/// `GET /admin/api/content/{panel}`: the read view of one panel.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct PanelViewDto {
    /// The panel id.
    pub panel: String,
    /// The wall clock of the tick the view was taken at (Unix milliseconds).
    pub as_of_ms: i64,
    /// That tick.
    pub tick: u64,
    /// The server time zone's name.
    pub zone: String,
    /// The event flag of the feature, for the panels that have one.
    pub flag: Option<PanelFlag>,
    /// The panel's own view.
    pub body: PanelBodyDto,
}

/// `POST /admin/api/content/{panel}/{action}` for `events/reload`: which family.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ContentReloadBody {
    /// `event`, `tax`, `secret_room`, `rainbow_race` or `guild_combat_1to1`.
    pub family: String,
}

/// `POST /admin/api/content/{panel}/{action}` for `guild-siege/open` and the like: the state the console showed.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ContentActionBody {
    /// The manager state the console showed (`Close`, `Open`, ...); a mismatch is `409 stale_target`.
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(optional = nullable))]
    pub expect: Option<String>,
    /// `gc1to1/open`: keep the unclaimed refunds claimable (`/gc1to1open 1`).
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(optional = nullable))]
    pub server_down: Option<bool>,
    /// `instances/close`: the dungeon world.
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(optional = nullable))]
    pub world: Option<u32>,
    /// `instances/close`: the layer.
    #[serde(default)]
    #[cfg_attr(feature = "ts", ts(optional = nullable))]
    pub layer: Option<i32>,
}

/// The answer of a content action.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct ContentActionResult {
    /// The panel.
    pub panel: String,
    /// The action.
    pub action: String,
    /// The state line before.
    pub before: String,
    /// The state line after (an advance verb still shows the old state).
    pub after: String,
    /// The fresh view of the panel.
    pub view: PanelViewDto,
}

/// `POST /admin/api/content/quiz/import`: the file as text (at most about 256 KiB with the envelope).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct QuizImportBody {
    /// The question file (`[[question]]` entries, the format of `flyff quiz import`).
    pub text: String,
    /// Import only this type: `ox` or `4c`; `null` imports both.
    #[serde(default, rename = "type")]
    #[cfg_attr(feature = "ts", ts(optional = nullable))]
    pub quiz_type: Option<String>,
    /// Also delete the questions of that type that are not in the file (needs `type`).
    #[serde(default)]
    pub replace: bool,
}

/// The answer of a question import.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct QuizImportResult {
    /// New questions.
    pub inserted: u32,
    /// Questions whose values changed.
    pub updated: u32,
    /// Questions that already had these values.
    pub unchanged: u32,
    /// Questions deleted by `replace`.
    pub pruned: u32,
    /// Entries of the other type that `type` skipped.
    pub skipped_other_type: u32,
    /// The question sets after the import.
    pub sets: Option<QuizSetsDto>,
    /// The message of a failed read of the sets.
    pub sets_error: Option<String>,
}

// ---- the mapping -----------------------------------------------------------------------------------------------------------

/// The DTO of a game view.
///
/// # Errors
/// The text of the serde error when a mirror and the game view disagree on a field.
pub fn view_dto(
    v: &flyff_game::admin::queries::content::PanelView,
) -> Result<PanelViewDto, String> {
    let mut j = serde_json::to_value(v).map_err(|e| e.to_string())?;
    let obj = j.as_object_mut().ok_or("the view is no object")?;
    // `as_of_ms` is the name of the wire; the game view calls it `unix_ms`
    if let Some(ms) = obj.remove("unix_ms") {
        obj.insert("as_of_ms".to_owned(), ms);
    }
    // the modifiers travel as the rows of the modifier table, not as the raw aggregate
    if let Some(body) = obj.get_mut("body").and_then(Value::as_object_mut)
        && body.get("panel").and_then(Value::as_str) == Some("events")
        && let Some(raw) = body.get("modifiers").cloned()
    {
        let rows = super::modifier_rows(&raw);
        body.insert(
            "modifiers".to_owned(),
            serde_json::to_value(rows).map_err(|e| e.to_string())?,
        );
    }
    serde_json::from_value(j).map_err(|e| e.to_string())
}

/// The DTO of a guild house row.
///
/// # Errors
/// The text of the serde error when the mirror and the game row disagree.
pub fn house_dto(
    h: &flyff_game::admin::queries::content::housing::GuildHouseRow,
) -> Result<GuildHouseDto, String> {
    serde_json::from_value(serde_json::to_value(h).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

/// The DTO of the brief of a guild house.
pub fn house_brief_dto(
    h: &flyff_game::admin::queries::content::housing::GuildHouseBrief,
) -> GuildHouseBriefDto {
    GuildHouseBriefDto {
        upkeep_until: h.upkeep_until,
        expired: h.expired,
        installed: h.installed,
    }
}

/// The TypeScript declarations of this module, appended to `web/src/admin/gen/dto.ts`.
#[cfg(feature = "ts")]
pub fn declare_ts(out: &mut String, cfg: &ts_rs::Config) {
    use ts_rs::TS;

    fn push<T: TS + 'static>(out: &mut String, cfg: &ts_rs::Config) {
        out.push_str("export ");
        out.push_str(&T::decl(cfg));
        out.push('\n');
    }

    push::<PanelStamp>(out, cfg);
    push::<PanelNamed>(out, cfg);
    push::<PanelFlag>(out, cfg);
    push::<EventFamilyDto>(out, cfg);
    push::<PanelLuaEventDto>(out, cfg);
    push::<PanelRunningEventDto>(out, cfg);
    push::<PanelJobDto>(out, cfg);
    push::<EventsPanelDto>(out, cfg);
    push::<LordCandidateDto>(out, cfg);
    push::<LordElectionDto>(out, cfg);
    push::<LordEventDto>(out, cfg);
    push::<LordSkillDto>(out, cfg);
    push::<LordPanelDto>(out, cfg);
    push::<TaxKindDto>(out, cfg);
    push::<TaxEntryDto>(out, cfg);
    push::<TaxPanelDto>(out, cfg);
    push::<SrTenderDto>(out, cfg);
    push::<SrSideDto>(out, cfg);
    push::<SecretRoomPanelDto>(out, cfg);
    push::<SiegeBidderDto>(out, cfg);
    push::<SiegeConfigDto>(out, cfg);
    push::<SiegePanelDto>(out, cfg);
    push::<Gc1to1TenderDto>(out, cfg);
    push::<Gc1to1FailedDto>(out, cfg);
    push::<Gc1to1ArenaSideDto>(out, cfg);
    push::<Gc1to1ArenaDto>(out, cfg);
    push::<Gc1to1ConfigDto>(out, cfg);
    push::<Gc1to1PanelDto>(out, cfg);
    push::<RainbowRacerDto>(out, cfg);
    push::<RainbowPanelDto>(out, cfg);
    push::<QuizSetDto>(out, cfg);
    push::<QuizSetsDto>(out, cfg);
    push::<QuizPanelDto>(out, cfg);
    push::<InstanceDto>(out, cfg);
    push::<InstancesPanelDto>(out, cfg);
    push::<GuildHouseDto>(out, cfg);
    push::<GuildHouseBriefDto>(out, cfg);
    push::<HousingRoomDto>(out, cfg);
    push::<HousingPanelDto>(out, cfg);
    push::<PanelBodyDto>(out, cfg);
    push::<PanelViewDto>(out, cfg);
    push::<ContentReloadBody>(out, cfg);
    push::<ContentActionBody>(out, cfg);
    push::<ContentActionResult>(out, cfg);
    push::<QuizImportBody>(out, cfg);
    push::<QuizImportResult>(out, cfg);
}
