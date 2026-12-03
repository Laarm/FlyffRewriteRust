//! The maintenance and shutdown page (Plan/25 §9.7; WP-ADMIN-26, WP-AUTH-18): `GET /admin/api/maintenance` says whether
//! the maintenance mode is on (the shared flag [`LobbyCore::maintenance`](crate::lobby::LobbyCore::maintenance): the file
//! value of `auth.maintenance` at the start, then every `/maintenance` toggle, `PUT` and `reload`) and whether a
//! supervisor was detected (`NOTIFY_SOCKET` / `INVOCATION_ID`), which is what makes "restart" meaningful:
//! `POST /admin/api/shutdown {restart: true}` exits with `exit::RESTART` so that a supervisor with
//! `Restart=on-failure` starts the server again.
//!
//! `PUT /admin/api/maintenance {body: {enabled}, reason?}` (cap `act.server`) flips the flag through
//! [`LobbyCore::set_maintenance`](crate::lobby::LobbyCore::set_maintenance), the same switch as the GM command
//! `/maintenance on|off`. It is audited as `admin.maintenance` (`requested` with `before` and `requested`, then `done`
//! with `after`, one `rid`). The only text a player ever sees is the fixed refusal 109 / `TID_DIAG_0053` (12 §5.8);
//! the optional `reason` is for the audit trail. Nothing is persisted: after a restart the file value applies.

use crate::admin::api::{ApiState, Routes};
use crate::admin::auth::Who;
use crate::admin::error::ApiResult;
use crate::admin::guard::{AuditTrail, MutationJson};
use axum::Json;
use axum::extract::State;
use serde::Deserialize;
use serde_json::{Value, json};

/// Mounts the routes.
pub fn mount(r: Routes<ApiState>) -> Routes<ApiState> {
    r.get("/admin/api/maintenance", state)
        .put("/admin/api/maintenance", set)
}

/// The body of `PUT /admin/api/maintenance`: a non-boolean `enabled` is a `400`.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SetBody {
    enabled: bool,
}

/// The page's state document (`GET`, and the answer of `PUT`).
fn state_json(st: &ApiState) -> Value {
    let supervisor = st.admin.supervisor;
    json!({
        "available": true,
        "needs": "",
        "enabled": st.ops.core.maintenance(),
        "allow_ips": st.ops.current.lock().auth.maintenance_allow_ips.clone(),
        "supervisor": {"detected": supervisor.is_some(), "kind": supervisor},
        "restart_available": supervisor.is_some(),
        "restart_pending": st.admin.restart_requested.load(std::sync::atomic::Ordering::Relaxed),
    })
}

/// `GET /admin/api/maintenance`.
async fn state(State(st): State<ApiState>) -> Json<Value> {
    Json(state_json(&st))
}

/// `PUT /admin/api/maintenance` `{body: {enabled}, reason?}`.
async fn set(
    State(st): State<ApiState>,
    Who(who): Who,
    MutationJson(m): MutationJson<SetBody>,
) -> ApiResult<Json<Value>> {
    let reason = st.policy().reason_optional(m.reason.as_ref())?;
    let enabled = m.body.enabled;
    let trail = AuditTrail::begin(
        &st.ops.audit,
        &who,
        flyff_db::audit::ev::ADMIN_MAINTENANCE,
        reason,
        json!({
            "key": "auth.maintenance",
            "before": st.ops.core.maintenance(),
            "requested": enabled,
        }),
    )?;
    let was = st.ops.core.set_maintenance(enabled);
    if was != enabled {
        tracing::warn!(
            on = enabled,
            was,
            by = %who.label(),
            "maintenance mode switched from the admin page"
        );
    }
    trail.done(json!({"after": st.ops.core.maintenance()}));
    Ok(Json(state_json(&st)))
}
