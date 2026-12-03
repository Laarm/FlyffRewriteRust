//! The tax panel (Plan/25 §7.3, 22 §10): the rates, owners and counters of East, West and the lord's "All" entry, the
//! next weekly change and the last payout.

use super::{Named, Stamp, named_char, named_guild, stamp_ms};
use crate::econ::tax::TaxKind;
use crate::tick::Game;
use crate::world::continent::{CONT_ALL, CONT_EAST, CONT_WEST};
use serde::Serialize;

/// One kind of tax on one entry.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct TaxKindRow {
    /// `sales`, `purchase` or `admission`.
    pub kind: &'static str,
    /// The rate in percent that applies now.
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

/// One entry: East, West or the lord's All.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct TaxEntryRow {
    /// `east`, `west` or `all`.
    pub area: &'static str,
    /// The owner now: a guild (East, West) or the lord (All).
    pub owner: Option<Named>,
    /// The owner from the next change on.
    pub next_owner: Option<Named>,
    /// The next owner has chosen the next rates (or there is none).
    pub rate_set: bool,
    /// The kinds the entry has (the West has no admission).
    pub kinds: Vec<TaxKindRow>,
}

/// The tax panel.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TaxPanel {
    /// The lord election votes: a due change waits.
    pub voting: bool,
    /// The round in force.
    pub round: u32,
    /// When the round in force started.
    pub changed_at: Stamp,
    /// The next weekly change.
    pub next_change: Option<Stamp>,
    /// Whole seconds to the next change (0 when due).
    pub next_change_in_s: i64,
    /// The local date of the last payout.
    pub last_paid_on: Option<String>,
    /// `MinTaxRate`.
    pub min_rate: i32,
    /// `MaxTaxRate`.
    pub max_rate: i32,
    /// East, West and All.
    pub entries: Vec<TaxEntryRow>,
}

/// The tax panel of `g`.
pub(super) fn view(g: &Game) -> TaxPanel {
    let tax = &g.services.event.tax;
    let spec = g.services.event.configs.schedule.tax_change;
    let next = tax.next_change(g.sched.zone(), &spec);
    let entry = |area: &'static str, c: u8| {
        let owner = |id: Option<u32>| {
            id.map(|id| {
                if c == CONT_ALL {
                    named_char(g, flyff_common::CharacterId(id))
                } else {
                    named_guild(g, flyff_common::GuildId(id))
                }
            })
        };
        let kinds = [
            ("sales", TaxKind::Sales),
            ("purchase", TaxKind::Purchase),
            ("admission", TaxKind::Admission),
        ]
        .into_iter()
        .filter_map(|(name, kind)| {
            tax.detail(c, kind).map(|d| TaxKindRow {
                kind: name,
                rate: d.rate,
                next_rate: d.next_rate,
                count: d.count,
                gold: d.gold,
                perin: d.perin,
            })
        })
        .collect();
        TaxEntryRow {
            area,
            owner: owner(tax.owner(c)),
            next_owner: owner(tax.next_owner(c)),
            rate_set: tax.rate_set(c),
            kinds,
        }
    };
    TaxPanel {
        voting: g.services.event.lord.in_vote(),
        round: tax.round(),
        changed_at: stamp_ms(g, tax.changed_at().0),
        next_change: next.map(|t| stamp_ms(g, t.0)),
        next_change_in_s: next.map_or(0, |t| (t.0 - g.clock.unix_ms.0).max(0) / 1000),
        last_paid_on: tax.last_paid_on().map(str::to_owned),
        min_rate: tax.min_rate(),
        max_rate: tax.max_rate(),
        entries: vec![
            entry("east", CONT_EAST),
            entry("west", CONT_WEST),
            entry("all", CONT_ALL),
        ],
    }
}
