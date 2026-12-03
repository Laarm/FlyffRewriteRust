// The REST calls of the content panels (Plan/25 section 7.3, 11.3; WP-ADMIN-31): the read view of a panel (polled every 3 s), a panel action and
// the question import. Mutations take what `runConfirmed` collected (reason, typed confirmation) and send the `Mutation<T>` envelope.
import { mutation, rest } from '../../../api/rest';
import type { ConfirmResult } from '../../../components/ConfirmDialog';
import type {
  ContentActionBody,
  ContentActionResult,
  ContentReloadBody,
  PanelBodyDto,
  PanelViewDto,
  QuizImportBody,
  QuizImportResult,
} from '../../../gen/dto';

/** `GET /admin/api/content/{panel}`. */
export function contentView(panel: string, signal?: AbortSignal): Promise<PanelViewDto> {
  return rest.get<PanelViewDto>(`/admin/api/content/${encodeURIComponent(panel)}`, {
    ...(signal ? { signal } : {}),
  });
}

/** `POST /admin/api/content/{panel}/{action}`. */
export function contentAction(
  panel: string,
  action: string,
  body: ContentActionBody | ContentReloadBody,
  given: ConfirmResult,
): Promise<ContentActionResult> {
  return rest.post<ContentActionResult>(
    `/admin/api/content/${encodeURIComponent(panel)}/${encodeURIComponent(action)}`,
    mutation(body, given.reason, given.confirm),
  );
}

/** `POST /admin/api/content/quiz/import`. */
export function importQuestions(
  body: QuizImportBody,
  given: ConfirmResult,
): Promise<QuizImportResult> {
  return rest.post<QuizImportResult>(
    '/admin/api/content/quiz/import',
    mutation(body, given.reason, given.confirm),
  );
}

/** The body of the view of one panel, narrowed by its id. */
export type BodyOf<K extends PanelBodyDto['panel']> = Extract<PanelBodyDto, { panel: K }>;
