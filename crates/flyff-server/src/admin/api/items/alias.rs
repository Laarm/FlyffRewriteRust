//! `POST /admin/api/grants` (Plan/23 §8.3, WP-GM-27; 25 §0.4): the thin alias of grants v2 for one recipient, kept for
//! the rescue page, the scripts of operators and `flyff grant` (its online mode). The body is
//! `{character, item_id?, count?, gold?, note?, via?}` (`character` is a name or an id; `via` is only ever `"cli"`);
//! exactly one of `item_id` and `gold` is given; the answer is `{id}`, the id of the `pending_grants` row
//! (`source = "admin_api"`, or `"cli"` with `via`). The row is delivered at the next enter-world and, while the
//! character is online, by the grant poll within `gameplay.grant_poll_s` (P12, PL-055).
//!
//! The validation is [`grants::simple`], the one builder shared with the console word and `flyff grant`; the audit
//! trail is Plan/25 §10.1's: `admin.grant` `requested` (acknowledged before the row is written, else `503
//! audit_unavailable` and nothing is inserted), then `done` or `failed` with the same `rid`.

use crate::admin::auth::Who;
use crate::admin::error::{ApiError, ApiResult};
use crate::admin::grants::{self, Simple, ValidateCx};
use crate::admin::guard::{AuditTrail, rank};
use crate::admin::ops::AdminOps;
use axum::Json;
use axum::body::Bytes;
use axum::extract::State;
use flyff_common::CharacterId;
use flyff_common::gm::Authority;
use serde::Deserialize;
use serde_json::json;
use std::sync::Arc;

/// The body of the alias.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct AliasBody {
    /// A character name, or its id.
    character: serde_json::Value,
    #[serde(default)]
    item_id: Option<u32>,
    #[serde(default)]
    count: Option<u32>,
    #[serde(default)]
    gold: Option<i64>,
    #[serde(default)]
    note: Option<String>,
    /// Who sends it: only `"cli"` (`flyff grant` in its online mode) is accepted and makes the row's `source` `cli`.
    #[serde(default)]
    via: Option<String>,
}

/// Resolves a grant target by name or id, with rank protection; returns the character.
pub(crate) async fn character_of(
    ops: &AdminOps,
    who: &crate::admin::identity::Identity,
    value: &serde_json::Value,
) -> ApiResult<(CharacterId, String)> {
    let fact = match value {
        serde_json::Value::Number(n) => {
            let id = n
                .as_u64()
                .and_then(|v| u32::try_from(v).ok())
                .ok_or_else(|| ApiError::invalid("character", "not a character id"))?;
            ops.persist
                .admin_recipient_facts(vec![CharacterId(id)])
                .await
                .map_err(|e| ApiError::db(&e))?
                .into_iter()
                .next()
        }
        serde_json::Value::String(name) => ops
            .persist
            .admin_recipient_by_name(name.trim().to_owned())
            .await
            .map_err(|e| ApiError::db(&e))?,
        _ => return Err(ApiError::invalid("character", "a character name or id")),
    };
    let Some(f) = fact else {
        return Err(ApiError::not_found("no such character"));
    };
    if f.state != flyff_db::CharacterState::Active {
        return Err(ApiError::invalid(
            "character",
            format!("{} is not a playable character", f.name),
        ));
    }
    rank::check_target(
        who,
        ops.admin.resolver.target_authority(
            Authority::from_db_byte(f.account_authority),
            Some(Authority::from_db_byte(f.character_authority)),
            &f.account_name,
            Some(&f.name),
        ),
    )?;
    Ok((f.character_id, f.name))
}

/// `POST /admin/api/grants`.
pub async fn grants_alias(
    State(ops): State<Arc<AdminOps>>,
    Who(who): Who,
    body: Bytes,
) -> ApiResult<Json<serde_json::Value>> {
    let b: AliasBody = super::parse_json(&body)?;
    let source = match b.via.as_deref() {
        None => "admin_api",
        Some("cli") => "cli",
        Some(_) => {
            return Err(ApiError::invalid("via", "via is \"cli\" or absent"));
        }
    };
    let (character, name) = character_of(&ops, &who, &b.character).await?;
    let what = match (b.item_id, b.gold) {
        (Some(_), Some(_)) => {
            return Err(ApiError::invalid("gold", "give an item or penya, not both"));
        }
        (None, None) => return Err(ApiError::invalid("item_id", "give an item or penya")),
        (Some(item_id), None) => Simple::Item {
            item_id,
            count: b.count.unwrap_or(1),
        },
        (None, Some(g)) => Simple::Gold(g),
    };
    let cx = ValidateCx::of(&ops);
    let note = b.note.unwrap_or_default();
    // the validation above only reads; from here on the trail brackets the write (25 §10.1)
    let row = grants::simple(&cx, character, what, source, &note)?;
    let item_id = row.item.as_ref().map(|i| i.item_id);
    let (count, gold) = (row.item.as_ref().map(|i| i.count), row.gold);
    let mut data = json!({
        "mode": "pending",
        "route": "grants",
        "recipients": 1,
        "character": {"id": character.0, "name": name},
        "item_id": item_id,
        "count": count,
        "gold": gold,
        "note": note,
    });
    if let (Some(via), Some(obj)) = (&b.via, data.as_object_mut()) {
        obj.insert("via".to_owned(), json!(via));
    }
    let trail = AuditTrail::begin(&ops.audit, &who, "admin.grant", None, data)?;
    match grants::insert(&ops.persist, ops.admin.clock.unix(), row).await {
        Ok(id) => {
            trail.done(json!({"grant_id": id}));
            Ok(Json(json!({"id": id})))
        }
        Err(e) => {
            trail.failed(&e.message);
            Err(e)
        }
    }
}
