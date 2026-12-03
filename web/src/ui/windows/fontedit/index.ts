// `FontEditService` (`ui.fontEdit`, Plan/42 §19.4 S, 45 §27.7; WP-UI-67): the font editor and the menu that opens it.
//
//   ui.fontEdit.setPorts(ports)        45 (`features/gm`): `available()` = the player has the Font Edit buff (`II_SYS_SYS_SCR_FONTEDIT`); the text of the menu entry
//   ui.fontEdit.open(target)           APP_FONTEDIT bound to an `EditCtrl`: ONE editor, a new one replaces the old (V15: `SAFE_DELETE( m_pWndFontEdit ); new ...; m_pWndText = this`)
//   wm.fontEditMenu                    the hook `EditCtrl.domContextMenu` reads: `available( control )` and `show( control )` = a one-item menu at the pointer with `TID_GAME_FONT_EDIT` ("Letter Edit")
//   ui.fontEdit.window() / state() / closeAll()
//
// The editor is not an applet (V15 builds it with `new`): `/open` cannot reach it.

import { APP_FONTEDIT } from '../../../gen/defs/resdata';
import type { EditCtrl } from '../../controls/EditCtrl';
import { Menu } from '../../controls/Menu';
import type { WindowManager } from '../../wm/WindowManager';
import { WndFontEdit } from './WndFontEdit';

export * from './sliders';
export * from './letterMarkup';
export { WndFontEdit, KNOB_FILE } from './WndFontEdit';

export interface FontEditPorts {
  /** `IsBuffedItem( II_SYS_SYS_SCR_FONTEDIT )`. */
  available(): boolean;
  /** `TID_GAME_FONT_EDIT`. */
  menuText(): string;
}

export const NULL_FONT_EDIT_PORTS: FontEditPorts = {
  available: () => false,
  menuText: () => 'Letter Edit',
};

export interface FontEditDeps {
  readonly wm: WindowManager;
}

const MENU_LETTER_EDIT = 0;

/** The popup of the one item: choosing it opens the editor on `target`. */
class LetterEditMenu extends Menu {
  constructor(private readonly onPick: () => void) {
    super();
  }
  override onCommand(): boolean {
    this.onPick();
    this.setVisibleAllMenu(false);
    this.destroy();
    return true;
  }
}

export class FontEditService {
  readonly #wm: WindowManager;
  #ports: FontEditPorts = NULL_FONT_EDIT_PORTS;
  #menu: LetterEditMenu | null = null;
  /** The stable ports the menu reads: delegates to the installed ones. */
  readonly ports: FontEditPorts;

  constructor(deps: FontEditDeps) {
    this.#wm = deps.wm;
    this.ports = {
      available: () => this.#ports.available(),
      menuText: () => this.#ports.menuText(),
    };
    deps.wm.fontEditMenu = {
      available: () => this.#ports.available(),
      show: (control) => {
        this.showMenu(control as EditCtrl);
      },
    };
  }

  setPorts(ports: FontEditPorts): void {
    this.#ports = ports;
  }

  /** The one-item menu at the pointer (`CWndText::OnRButtonUp`: the menu opens on the button UP). */
  showMenu(target: EditCtrl): void {
    this.#dropMenu();
    const menu = new LetterEditMenu(() => {
      this.open(target);
    });
    menu.createMenu(this.#wm.root);
    menu.appendMenu(this.#ports.menuText(), MENU_LETTER_EDIT);
    const at = this.#wm.lastPointer ?? { x: 0, y: 0 };
    menu.move(at);
    menu.setVisible(true);
    menu.setFocus();
    this.#menu = menu;
  }

  #dropMenu(): void {
    this.#menu?.destroy();
    this.#menu = null;
  }

  /** Opens the editor on a control; an editor that is open is replaced. */
  open(target: EditCtrl): WndFontEdit | null {
    const old = this.#wm.get(APP_FONTEDIT);
    if (old) {
      old.destroy();
      this.#wm.flushDestroyed();
    }
    return this.#wm.open(APP_FONTEDIT, () => new WndFontEdit(target));
  }

  window(): WndFontEdit | null {
    const w = this.#wm.get(APP_FONTEDIT);
    return w instanceof WndFontEdit ? w : null;
  }

  closeAll(): void {
    this.#dropMenu();
    this.#wm.close(APP_FONTEDIT);
  }

  state(): {
    open: boolean;
    checks: Record<string, boolean>;
    color: number;
    values: readonly number[];
  } | null {
    const w = this.window();
    if (!w) return null;
    const checked = (s: 'bold' | 'underline' | 'strike' | 'color'): boolean =>
      (w.check(s)?.getCheck() ?? 0) !== 0;
    return {
      open: true,
      checks: {
        bold: checked('bold'),
        underline: checked('underline'),
        strike: checked('strike'),
        color: checked('color'),
      },
      color: w.swatch,
      values: w.sliders.values,
    };
  }
}
