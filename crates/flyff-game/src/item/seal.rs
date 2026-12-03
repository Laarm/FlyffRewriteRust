//! The refusal of character sealing (Plan/19 §18, WP-ITEM-27; PL-144, PD-20, F-064).
//!
//! V15 let an account seal a character into a scroll (`II_SYS_SYS_SCR_SEALCHARACTER`) and give it to another
//! account (`SealCharReq` opens the first window, `SealCharConmReq` confirms the target, `SealCharGetReq` takes the
//! character out of the scroll; ref/07c §15.2). The port refuses the whole feature (PD-20): the client builds no seal
//! window, the three scroll rows answer `TID_SBEVE_NOTUSEITEM` from `item::usage::system::use_system` (result 99:
//! nothing is consumed), and the three client requests, which only a modified client can send, are answered by
//! [`on_refused`] with the same text.
//!
//! Nothing here touches a character, an item, an account or the database: no `DbOp::SealCharacter` /
//! `UnsealCharacter` is ever emitted by `flyff-game` (the schema and `Item.sealed_character_id` stay for a possible
//! reversal of PD-20). A legacy scroll that an imported database or a GM put into a bag stays an inert item: it is
//! loaded and saved unchanged, cannot be dropped (`item::handlers::is_dropable`), sold (`econ::shop`) or used.

use crate::chat::ingress::notice;
use crate::ctx::{GameCtx, PlayerRef};
use flyff_common::defs::text::TID_SBEVE_NOTUSEITEM;

/// `SealCharReq`, `SealCharConmReq` and `SealCharGetReq`: `TID_SBEVE_NOTUSEITEM` ("You cannot use that item.") to the
/// sender and nothing else. The payload (`id_player`, `data`) is never read: there is no item lookup, no state
/// check, no account or character lookup, no database operation, no audit line and no `SealCharNtf` /
/// `SealCharGetNtf`; the session stays open.
pub fn on_refused(ctx: &mut GameCtx<'_>, who: PlayerRef) {
    notice::defined(ctx, who, TID_SBEVE_NOTUSEITEM, Vec::new());
}
