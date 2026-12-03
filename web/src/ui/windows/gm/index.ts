// `GmWindowsService` (`ui.gm`, Plan/42 §19.4 S, 45 §27.6; WP-UI-67): the two GM windows.
//
//   ui.gm.setPorts(ports)         45 (`features/gm`): the items of the bundle, the chat command path, the focus and the stored authority
//   ui.gm.openCreateItem()        APP_ADMIN_CREATEITEM: `null` below the `minAuth` of the `createitem` row (80), an open one is kept; `/ci` without arguments calls it
//   ui.gm.openIndirectTalk()      APP_ADMIN_INDIRECT_TALK: `null` below the `minAuth` of the `indirect` row (78); `/id` without arguments calls it
//   ui.gm.createItem() / indirectTalk() / isOpen(app) / closeAll()
//
// Neither window is an applet (V15 builds them with `new`): `/open` cannot reach them. A window that stays open after the authority fell is harmless: the server refuses the line like an unknown command (VR-073).

import { APP_ADMIN_CREATEITEM, APP_ADMIN_INDIRECT_TALK } from '../../../gen/defs/resdata';
import { findCommand } from '../../../gen/gm';
import type { WindowManager } from '../../wm/WindowManager';
import { type GmPorts, NULL_GM_PORTS } from './ports';
import { WndAdminCreateItem } from './WndAdminCreateItem';
import { WndIndirectTalk } from './WndIndirectTalk';

export * from './ports';
export * from './itemFilter';
export { WndAdminCreateItem } from './WndAdminCreateItem';
export { WndIndirectTalk } from './WndIndirectTalk';

export interface GmWindowDeps {
  readonly wm: WindowManager;
}

export const GM_APPS: readonly number[] = [APP_ADMIN_CREATEITEM, APP_ADMIN_INDIRECT_TALK];

/** The authority letters of the rows when the generated table lacks them (`createitem` 80, `indirect` 78). */
const FALLBACK_MIN_AUTH = { createitem: 80, indirect: 78 } as const;

/** What the probe `features.gm()` reads of the windows (`null` while closed). */
export interface GmWindowState {
  createItem: { rows: number; kind: number; sex: number; job: number; level: number } | null;
  indirectTalk: { objId: string; text: string } | null;
}

export class GmWindowsService {
  readonly #wm: WindowManager;
  #ports: GmPorts = NULL_GM_PORTS;
  /** The stable ports the windows read: delegates to the installed ones. */
  readonly ports: GmPorts;

  constructor(deps: GmWindowDeps) {
    this.#wm = deps.wm;
    this.ports = {
      authority: () => this.#ports.authority(),
      items: () => this.#ports.items(),
      submit: (line) => {
        this.#ports.submit(line);
      },
      focusObjId: () => this.#ports.focusObjId(),
      focusIsMover: () => this.#ports.focusIsMover(),
    };
  }

  setPorts(ports: GmPorts): void {
    this.#ports = ports;
  }

  /** `true` when the stored authority reaches the `minAuth` of the command row. */
  allowed(command: 'createitem' | 'indirect'): boolean {
    const min = findCommand(command)?.minAuth ?? FALLBACK_MIN_AUTH[command];
    return this.#ports.authority() >= min;
  }

  openCreateItem(): WndAdminCreateItem | null {
    if (!this.allowed('createitem')) return null;
    return this.#wm.open(APP_ADMIN_CREATEITEM, () => new WndAdminCreateItem(() => this.ports));
  }

  openIndirectTalk(): WndIndirectTalk | null {
    if (!this.allowed('indirect')) return null;
    return this.#wm.open(APP_ADMIN_INDIRECT_TALK, () => new WndIndirectTalk(() => this.ports));
  }

  createItem(): WndAdminCreateItem | null {
    const w = this.#wm.get(APP_ADMIN_CREATEITEM);
    return w instanceof WndAdminCreateItem ? w : null;
  }
  indirectTalk(): WndIndirectTalk | null {
    const w = this.#wm.get(APP_ADMIN_INDIRECT_TALK);
    return w instanceof WndIndirectTalk ? w : null;
  }

  isOpen(app: number): boolean {
    return this.#wm.isOpen(app);
  }
  closeAll(): void {
    for (const app of GM_APPS) this.#wm.close(app);
  }

  state(): GmWindowState {
    const c = this.createItem();
    const t = this.indirectTalk();
    return {
      createItem: c ? { rows: c.rows.length, ...c.query() } : null,
      indirectTalk: t
        ? { objId: t.objEdit?.getString() ?? '', text: t.textEdit?.getString() ?? '' }
        : null,
    };
  }
}
