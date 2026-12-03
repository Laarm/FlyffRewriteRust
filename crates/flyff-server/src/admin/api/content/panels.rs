//! `GET /admin/api/content/{panel}` (Plan/25 §7.3; **WP-ADMIN-31**): the read view of one panel. The game answers
//! `AdminQuery::Content(panel)` in the same tick; the view is mapped to [`PanelViewDto`] (`panels_dto.rs`). The quiz
//! panel adds the question sets from the database (`quiz.rs`).

use super::super::actions::GameLink;
use super::PanelSpec;
use super::panels_dto::{PanelViewDto, view_dto};
use crate::admin::error::{ApiError, ApiResult};
use flyff_game::admin::queries::content::ContentPanel;
use flyff_game::admin::{AdminQuery, AdminQueryResult};

/// The view of `panel` (without the quiz sets).
pub(crate) async fn read<G: GameLink>(game: &G, panel: &PanelSpec) -> ApiResult<PanelViewDto> {
    let Some(p) = ContentPanel::parse(panel.id) else {
        return Err(ApiError::internal(&format!(
            "the registry names the panel '{}' but the game does not know it",
            panel.id
        )));
    };
    match game.query(AdminQuery::Content(p)).await? {
        AdminQueryResult::Content(v) => view_dto(&v).map_err(|e| {
            ApiError::internal(&format!(
                "the {} view does not map to its DTO: {e}",
                panel.id
            ))
        }),
        AdminQueryResult::Failed(f) => Err(ApiError::from(&f)),
        other => Err(ApiError::internal(&format!(
            "Content({}) answered {other:?}",
            panel.id
        ))),
    }
}
