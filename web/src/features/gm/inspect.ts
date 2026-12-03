// The GM inspection (Plan/45 §27.6, §29 row `gm`; WP-CFEAT-49; `DPClient.cpp:6296-6310, 12165-12212, 15786-15791`): the messages the server sends to a game master and the `MoverFocusReq` a game master sends.
//
//   getPlayerAddr{name, addr}   `/ip`    `"[IP] <name> : <addr>"`  0xff0000ff  (V15 uses the default style, a centre message; D13 keeps ONE chat line for all four so that the address stays readable)
//   getPlayerCount{count}       `/cnt`   `TID_ADMIN_WORLDCOUNT` ("[World CCU] %d") in the colour of the text
//   getCorePlayer{names}        `/ul`    one line per name  0xffffff80
//   snoop{text}                 `/snoop` the copy, white 0xffffffff (it already carries its `[w]` / `[c]` / `[p]` / `[g]` prefix)
//
// all through `ui.chat.putString( text, null, colour, CHATSTY.GENERAL )` (BFIX1 rule (c): lists go to the chat box, never to the six centre lines). Nothing is shown to a non-GM (the server sends nothing to one).
// `moverFocusNtf{idPlayer, gold, exp}` answers a `MoverFocusReq`; the replies are kept per character id (`gmInspectOf`) and cleared when the world is left; the target frame prints them (`playerInfoLine`).

import { create } from '@bufbuild/protobuf';
import type { ClientContext } from '../../app/context';
import { AUTH_GAMEMASTER } from '../../app/hosts';
import { inputProvidersOf } from '../../app/inputProviders';
import {
  TID_ADMIN_WORLDCOUNT,
  TID_GAME_SELECT_OBJECT_INFORMATION_PLAYER,
} from '../../gen/defs/text';
import { n64 } from '../../gen/proto/js_safe';
import { MoverFocusReqSchema } from '../../gen/proto/flyff/v1/gm_pb';
import { CHATSTY } from '../../ui/chat/styles';
import { type FeatureContext, fullUi } from '../common/module';
import { formatTid } from '../common/text';
import { gmAuthority } from './authority';

export const COLOR_GM_ADDR = 0xff0000ff;
export const COLOR_GM_LIST = 0xffffff80;
export const COLOR_GM_SNOOP = 0xffffffff;

/** What `MoverFocusNtf` told about one player. */
export interface FocusReply {
  readonly gold: number;
  readonly exp: number;
}

export interface GmInspect {
  reply(idPlayer: number): FocusReply | undefined;
  set(idPlayer: number, reply: FocusReply): void;
  clear(): void;
  /** The replies as `[idPlayer, gold, exp]` (the probe). */
  entries(): [number, number, number][];
}

const stores = new WeakMap<ClientContext, GmInspect>();

/** The inspection replies of a context. */
export function gmInspectOf(ctx: ClientContext): GmInspect {
  let s = stores.get(ctx);
  if (!s) {
    const map = new Map<number, FocusReply>();
    s = {
      reply: (id) => map.get(id),
      set: (id, r) => {
        map.set(id, r);
      },
      clear: () => {
        map.clear();
      },
      entries: () => [...map].map(([id, r]) => [id, r.gold, r.exp]),
    };
    stores.set(ctx, s);
  }
  return s;
}

/** `GetMaxExp1()`: the `exp1` column of `expCharacter` row `level + 1`; 0 for a level beyond the table. */
export function maxExpOf(
  character: readonly (readonly number[])[] | undefined,
  level: number,
): number {
  return character?.[level + 1]?.[0] ?? 0;
}

/** `GetExpPercent()`: `floor( exp * 10000 / maxExp ) / 100` with two decimals, as a STRING (`formatTemplate` does not apply `%.2f`); `"0.00"` for a `maxExp` of 0. */
export function expPercentText(exp: number, maxExp: number): string {
  if (!(maxExp > 0) || !Number.isFinite(exp)) return '0.00';
  const x100 = Number((BigInt(Math.trunc(exp)) * 10000n) / BigInt(Math.trunc(maxExp)));
  return (x100 / 100).toFixed(2);
}

/** The inputs of the player info line. */
export interface PlayerInfoInput {
  readonly hp: number;
  readonly maxHp: number;
  readonly level: number;
  readonly reply: FocusReply | undefined;
  readonly expTable: readonly (readonly number[])[] | undefined;
}

/**
 * `"Health: %d/%d - Penya: %d - EXP %.2f%% (%I64d/%I64d)"` (`TID_GAME_SELECT_OBJECT_INFORMATION_PLAYER`); EMPTY until a reply for that player arrived (V15 printed a false "Penya: 0").
 */
export function playerInfoLine(texts: { text(tid: number): string }, i: PlayerInfoInput): string {
  if (!i.reply) return '';
  const maxExp = maxExpOf(i.expTable, i.level);
  return formatTid(texts as never, TID_GAME_SELECT_OBJECT_INFORMATION_PLAYER, [
    i.hp,
    i.maxHp,
    i.reply.gold,
    expPercentText(i.reply.exp, maxExp),
    i.reply.exp,
    maxExp,
  ]);
}

/** Registers the four message handlers, the `MoverFocusNtf` store and the `gmFocus` provider. */
export function registerInspect(fc: FeatureContext): void {
  const ctx = fc.app;
  const put = (text: string, color: number): void => {
    fullUi(ctx)?.chat.putString(text, null, color, CHATSTY.GENERAL);
  };

  fc.net.on('getPlayerAddr', (m) => {
    put(`[IP] ${m.name} : ${m.addr}`, COLOR_GM_ADDR);
  });
  fc.net.on('getPlayerCount', (m) => {
    put(
      formatTid(fc.texts, TID_ADMIN_WORLDCOUNT, [m.count]),
      fc.texts.textColor(TID_ADMIN_WORLDCOUNT),
    );
  });
  fc.net.on('getCorePlayer', (m) => {
    for (const name of m.names) put(name, COLOR_GM_LIST);
  });
  fc.net.on('snoop', (m) => {
    put(m.text, COLOR_GM_SNOOP);
  });

  const store = gmInspectOf(ctx);
  fc.net.on('moverFocusNtf', (m) => {
    store.set(m.idPlayer, { gold: m.gold, exp: n64(m.exp) });
  });
  // the replies belong to the world they were asked in
  ctx.machine.subscribe((screen, previous) => {
    const reattach = previous.s === 'Reconnecting' || screen.s === 'Reconnecting';
    if (previous.s === 'InGame' && screen.s !== 'InGame' && !reattach) store.clear();
  });

  // `SendMoverFocus` (`CWorld::SetObjFocus`, `World.cpp:349-358`): a game master that focuses a player (also a re-click: it refreshes) asks for his purse and experience
  inputProvidersOf(ctx).gmFocus = (objId) => {
    if (gmAuthority(ctx) < AUTH_GAMEMASTER) return;
    const idPlayer = ctx.entities.get(objId)?.idPlayer;
    if (idPlayer === undefined || idPlayer === 0) return;
    // legacy-send: SendMoverFocus
    fc.net.send({ case: 'moverFocusReq', value: create(MoverFocusReqSchema, { idPlayer }) });
  };
}
