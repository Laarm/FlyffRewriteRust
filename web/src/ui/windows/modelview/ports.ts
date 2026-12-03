// The ports of the model viewer (Plan/42 §19.4 S, 45 §27.7; WP-UI-67). The window only shows: the own look, the item rows and the preview renderer come through this object (`features/modelView`). The viewer sends
// nothing to the server (a client-only window), so no `// legacy-send` marker lives here.

import type { CorePreviewPort } from '../char/ports';
import type { TryProp, TrySubject } from './tryOn';

export interface ModelViewPorts {
  /** The own character's CURRENT visual state (the record the world draws; `null` before the own object exists). The viewer copies it. */
  own(): TrySubject | null;
  /** The `ItemProp` fields `SetPart` reads (`null` for an unknown item). */
  prop(itemId: number): TryProp | null;
  /** The preview renderer of the core windows (`null` without WebGL2: the canvas stays empty). */
  previews(): CorePreviewPort | null;
}

export const NULL_MODEL_VIEW_PORTS: ModelViewPorts = {
  own: () => null,
  prop: () => null,
  previews: () => null,
};
