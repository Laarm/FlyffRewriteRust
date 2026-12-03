// `WndHelpHelp` (`CWndHelp`, `src:_Interface/WndHelp.cpp:51-72, 137-195`, Plan/42 §19.4 R, 45 §27.5; WP-UI-66): `APP_HELPER_HELP` (560 x 368, "Help"), the tree help. `WIDC_TREE1` holds `HelpBundle.tree` (nothing selected, every node
// closed), a click or a double click on a keyword sets `WIDC_TEXT2` (the heading strip, black) to the node key and `WIDC_TEXT1` (the topic, with a scroll bar) to the topic of that key (a node without a topic
// leaves it empty). The TS `TreeCtrl` sends `CLICKED` on the release over a keyword and `DBLCLK` on a double click, both from the control itself (no `SELCHANGED`): both are answered and `getCurSel()` is read.
// Web-only addition: the node "Keys the browser keeps" (from `ports.extraTopics()`) after the last node of the bundle.

import { APP_HELPER_HELP, WIDC_TEXT1, WIDC_TEXT2, WIDC_TREE1 } from '../../../gen/defs/resdata';
import type { TextCtrl } from '../../controls/TextCtrl';
import type { TreeCtrl, TreeNode } from '../../controls/TreeCtrl';
import type { Shortcut } from '../../dnd/shortcut';
import { rectOffset } from '../../layout/geometry';
import { WBS_NODRAWFRAME, WBS_NOFRAME, WBS_VSCROLL, Wnm } from '../../layout/styles';
import { DEF_CTRL_TEXT, opImages } from '../../skin/baker';
import type { WndBase } from '../../wnd/WndBase';
import { WndNeuz } from '../../wnd/WndNeuz';
import { type HelpPorts, type HelpTreeRow, NULL_HELP_PORTS, topicOf } from './ports';

/** The colour of the heading (`OnDraw` of the C++ draws it in black). */
export const HELP_HEADING_COLOR = 0xff000000;

export class WndHelpHelp extends WndNeuz {
  readonly appId = APP_HELPER_HELP;
  readonly #ports: () => HelpPorts;
  #selected: string | null = null;
  #raw = '';

  constructor(ports: () => HelpPorts = () => NULL_HELP_PORTS) {
    super();
    this.#ports = ports;
  }

  get tree(): TreeCtrl | null {
    return this.getDlgItem<TreeCtrl>(WIDC_TREE1);
  }
  get topic(): TextCtrl | null {
    return this.getDlgItem<TextCtrl>(WIDC_TEXT1);
  }
  get heading(): TextCtrl | null {
    return this.getDlgItem<TextCtrl>(WIDC_TEXT2);
  }
  /** The key of the selected node (`null` before a selection) and the raw topic shown (the probe's `help`). */
  get selected(): string | null {
    return this.#selected;
  }
  get rawText(): string {
    return this.#raw;
  }

  override onInitialUpdate(): void {
    super.onInitialUpdate();
    this.topic?.addWndStyle(WBS_VSCROLL);
    this.#installHeading();
    this.#fillTree();
    if (this.#ports().data() === null) {
      void this.#ports()
        .load()
        .then(() => {
          if (!this.destroyed) this.#fillTree();
        });
    }
    this.moveParentCenter();
  }

  /**
   * The heading strip: the C++ draws the key straight onto the control (`OnDraw`, 15 px from the left). A framed text control of 18 px keeps only 6 px of client, so the
   * strip is painted into the skin like a control skin and the text control sits frameless over it.
   */
  #installHeading(): void {
    const strip = this.getWndCtrl(WIDC_TEXT2)?.rect;
    const heading = this.heading;
    if (!strip || !heading) return;
    heading.addWndStyle(WBS_NOFRAME | WBS_NODRAWFRAME);
    heading.setLineSpace(0);
    heading.setWndRect({ l: strip.l + 12, t: strip.t, r: strip.r - 4, b: strip.b }, false);
    const op = { op: 'tile9', texture: DEF_CTRL_TEXT, rect: strip } as const;
    this.afterSkinImages = opImages(op);
    this.afterSkin = (ctx) => {
      const o = {
        x: this.rectClient.l - this.rectWindow.l,
        y: this.rectClient.t - this.rectWindow.t,
      };
      ctx.tile9(DEF_CTRL_TEXT, rectOffset(strip, o.x, o.y));
    };
    this.requestBake();
  }

  /** Builds the tree from the bundle (all nodes closed) and appends the web-only nodes; nothing is selected. */
  #fillTree(): void {
    const tree = this.tree;
    if (!tree) return;
    tree.deleteAllItems();
    this.#selected = null;
    this.#raw = '';
    this.heading?.setString('', HELP_HEADING_COLOR);
    this.topic?.setString('');
    const add = (parent: TreeNode | null, nodes: readonly HelpTreeRow[]): void => {
      for (const n of nodes) {
        const node = tree.insertItem(parent, n.key);
        add(node, n.children);
      }
    };
    add(null, this.#ports().data()?.tree ?? []);
    for (const extra of this.#ports().extraTopics()) tree.insertItem(null, extra.key);
  }

  override onChildNotify(msg: number, id: number, src: WndBase | Shortcut | null): boolean {
    if (id === WIDC_TREE1 && (msg === Wnm.CLICKED || msg === Wnm.DBLCLK)) {
      this.#select();
      return true;
    }
    return super.onChildNotify(msg, id, src);
  }

  /** `OnChildNotify( WIDC_TREE1 )`: the heading and the topic of the current element. */
  #select(): void {
    const node = this.tree?.getCurSel();
    if (!node) return;
    this.#selected = node.keyword;
    this.#raw = topicOf(this.#ports(), node.keyword) ?? '';
    this.heading?.setString(node.keyword, HELP_HEADING_COLOR);
    this.topic?.setString(this.#raw);
  }
}
