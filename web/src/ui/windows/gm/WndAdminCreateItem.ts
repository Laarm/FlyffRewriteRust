// `WndAdminCreateItem` (`CWndAdminCreateItem`, `src:_Interface/WndAdminCreateItem.cpp:15-203`, Plan/42 §19.4 S, 45 §27.6; WP-UI-67): `APP_ADMIN_CREATEITEM` (256 x 368, "Create Item"), the GM's item list. Three combo boxes (type, sex,
// job), a level edit and a list box filter the items of the `items` bundle (`itemFilter.ts`); OK or a double click on a row issues `/ci "<name>" <n>` through the chat command path and the window STAYS open (V15's close is commented
// out); Close destroys. The window exists only for an authority >= the `createitem` row's `minAuth` (`ui.gm.openCreateItem()`).

import {
  APP_ADMIN_CREATEITEM,
  WIDC_CANCEL,
  WIDC_CONTROL1,
  WIDC_ITEM_JOB,
  WIDC_ITEM_KIND,
  WIDC_ITEM_NAME,
  WIDC_ITEM_NUM,
  WIDC_ITEM_SEX,
  WIDC_LEVEL,
  WIDC_OK,
} from '../../../gen/defs/resdata';
import type { ComboBox } from '../../controls/ComboBox';
import type { EditCtrl } from '../../controls/EditCtrl';
import type { ListBox } from '../../controls/ListBox';
import type { Shortcut } from '../../dnd/shortcut';
import { Wnm } from '../../layout/styles';
import type { WndBase } from '../../wnd/WndBase';
import { WndNeuz } from '../../wnd/WndNeuz';
import {
  type ComboChoice,
  createItemLine,
  filterItems,
  itemLabel,
  type ItemQuery,
  jobChoices,
  kindChoices,
  NULL_ID,
  parseLevel,
  sexChoices,
} from './itemFilter';
import { type GmItemRow, type GmPorts, NULL_GM_PORTS } from './ports';

export class WndAdminCreateItem extends WndNeuz {
  readonly appId = APP_ADMIN_CREATEITEM;
  readonly #ports: () => GmPorts;
  /** The rows the list shows now, in list order. */
  #shown: GmItemRow[] = [];
  /** The items of the bundle read at open (the rows of a bundle do not change). */
  #rows: readonly GmItemRow[] = [];

  constructor(ports: () => GmPorts = () => NULL_GM_PORTS) {
    super();
    this.#ports = ports;
  }

  get kindCombo(): ComboBox | null {
    return this.getDlgItem<ComboBox>(WIDC_ITEM_KIND);
  }
  get sexCombo(): ComboBox | null {
    return this.getDlgItem<ComboBox>(WIDC_ITEM_SEX);
  }
  get jobCombo(): ComboBox | null {
    return this.getDlgItem<ComboBox>(WIDC_ITEM_JOB);
  }
  get levelEdit(): EditCtrl | null {
    return this.getDlgItem<EditCtrl>(WIDC_LEVEL);
  }
  get nameEdit(): EditCtrl | null {
    return this.getDlgItem<EditCtrl>(WIDC_ITEM_NAME);
  }
  get numEdit(): EditCtrl | null {
    return this.getDlgItem<EditCtrl>(WIDC_ITEM_NUM);
  }
  get list(): ListBox | null {
    return this.getDlgItem<ListBox>(WIDC_CONTROL1);
  }
  /** The rows of the list now (the probe and the tests). */
  get rows(): readonly GmItemRow[] {
    return this.#shown;
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    this.#rows = this.#ports().items();
    const fill = (
      combo: ComboBox | null,
      choices: readonly ComboChoice[],
      selected: number,
    ): void => {
      if (!combo) return;
      for (const c of choices) combo.setItemData(combo.addString(c.label), c.value);
      combo.setCurSel(selected);
    };
    const kinds = kindChoices();
    const jobs = jobChoices();
    fill(
      this.kindCombo,
      kinds,
      kinds.findIndex((c) => c.value === NULL_ID),
    );
    // the sex combo has no ALL: it selects SEX_SEXLESS (index 2), which means "all"
    fill(this.sexCombo, sexChoices(), 2);
    fill(
      this.jobCombo,
      jobs,
      jobs.findIndex((c) => c.value === NULL_ID),
    );
    this.#rebuild();
    this.moveParentCenter();
  }

  /** The three combo boxes and the level edit as one query. */
  query(): ItemQuery {
    const data = (c: ComboBox | null, fallback: number): number => {
      if (!c || c.getCurSel() < 0) return fallback;
      return c.getItemData(c.getCurSel());
    };
    return {
      kind: data(this.kindCombo, NULL_ID),
      sex: data(this.sexCombo, 2),
      job: data(this.jobCombo, NULL_ID),
      level: parseLevel(this.levelEdit?.getString() ?? ''),
    };
  }

  /** `OnChildNotify`: the list is built again from the items that pass the filter. */
  #rebuild(): void {
    const list = this.list;
    if (!list) return;
    this.#shown = filterItems(this.#rows, this.query());
    list.resetContent();
    for (const row of this.#shown) list.addString(itemLabel(row));
  }

  /** OK or a double click on a row: issues the `/ci` line; nothing happens without a name and without a selection. */
  #create(): void {
    const sel = this.list?.getCurSel() ?? -1;
    const line = createItemLine(
      this.nameEdit?.getString() ?? '',
      sel >= 0 ? (this.#shown[sel] ?? null) : null,
      this.numEdit?.getString() ?? '',
    );
    if (line !== null) this.#ports().submit(line);
  }

  override onChildNotify(msg: number, id: number, src: WndBase | Shortcut | null): boolean {
    const filterChanged =
      ((id === WIDC_ITEM_KIND || id === WIDC_ITEM_SEX || id === WIDC_ITEM_JOB) &&
        msg === Wnm.SELCHANGE) ||
      (id === WIDC_LEVEL && msg === Wnm.EN_CHANGE);
    if (filterChanged) {
      this.#rebuild();
      return true;
    }
    if ((id === WIDC_OK && msg === Wnm.CLICKED) || (id === WIDC_CONTROL1 && msg === Wnm.DBLCLK)) {
      this.#create();
      return true;
    }
    if (id === WIDC_CANCEL && msg === Wnm.CLICKED) {
      this.destroy();
      return true;
    }
    return super.onChildNotify(msg, id, src);
  }
}
