// The pixels of the world-map overlay (`CWorldMap::RenderWorldMap`, ref/99 §4.5, Plan/45 §7.7): a full-viewport layer UNDER the windows
// (the original draws it in the world window, the other windows stay above it). The background `0xff3B3D2F`, or black beside a letter-boxed
// 4:3 box; the map texture over the box; the nine continent buttons; the teleporter icons (16 x 16, 20 x 20 under the pointer); the arrows
// of the own character and of the party with their names; after the buttons the monster icons of the monster information (alpha 150, 255 under
// the pointer) and the rainbow-race markers (`RenderWorldMap`, `WorldMap.cpp:851-909`; WP-CFEAT-48). The layer takes no pointer events: the click
// arrives through the input hook (`InputHooks.worldMap.click`), the canvas below it receives the event; the monster tooltip is the shared `TooltipLayer`.

import { useCallback, useSyncExternalStore } from 'react';
import { useSprite } from '../../controls/useSprite';
import { FONT, fontStyle } from '../../text/fonts';
import type { WndEnv } from '../../wnd/env';
import type { ViewSource, WorldMapSprite, WorldMapView } from './ports';

const BG = '#3b3d2f';
/** The destination sprite: 16 x 16, `RenderScal( 0.6 )`; the alpha runs 0 -> 255 -> 0 at 800 per second (one cycle = 2 * 255 / 800 s). */
const DESTINATION_SIZE = 16;
const DESTINATION_SCALE = 0.6;
const DESTINATION_PERIOD_MS = Math.round((2 * 255 * 1000) / 800);
const DESTINATION_KEYFRAMES =
  '@keyframes wm-destination { 0% { opacity: 0 } 50% { opacity: 1 } 100% { opacity: 0 } }';
/** A monster icon that is not under the pointer is drawn at alpha 150 (`RenderScal( ..., 150, rate, rate )`), the hot one at 255. */
const MONSTER_DIM_OPACITY = 150 / 255;

function Image({
  env,
  path,
  style,
  testId,
}: {
  env: WndEnv;
  path: string | null;
  style: React.CSSProperties;
  testId: string;
}) {
  const sprite = useSprite(env, path);
  const url = typeof sprite === 'object' ? sprite.url : null;
  return (
    <div
      data-testid={testId}
      data-path={path ?? undefined}
      style={{
        position: 'absolute',
        ...style,
        ...(url
          ? {
              backgroundImage: `url("${url}")`,
              backgroundSize: '100% 100%',
              backgroundRepeat: 'no-repeat',
            }
          : {}),
      }}
    />
  );
}

/**
 * One cut of an atlas drawn into `rect` (the sprite scaled by `rect / cut`): a continent button, a monster icon, a rainbow marker. The element is rendered
 * without a picture when the cut is `null` (a missing atlas or sprite): it still takes its place.
 */
function Cut({
  env,
  testId,
  sprite,
  rect,
  data,
  opacity,
}: {
  env: WndEnv;
  testId: string;
  sprite: WorldMapSprite | null;
  rect: { l: number; t: number; r: number; b: number };
  data: Record<string, string | number>;
  opacity?: number;
}) {
  const state = useSprite(env, sprite?.path ?? null);
  const w = rect.r - rect.l;
  const h = rect.b - rect.t;
  const style: React.CSSProperties = {
    position: 'absolute',
    left: rect.l,
    top: rect.t,
    width: w,
    height: h,
    backgroundRepeat: 'no-repeat',
  };
  if (opacity !== undefined) style.opacity = opacity;
  if (sprite && typeof state === 'object') {
    const k = sprite.w > 0 ? w / sprite.w : 1;
    style.backgroundImage = `url("${state.url}")`;
    style.backgroundSize = `${String(state.width * k)}px ${String(state.height * k)}px`;
    style.backgroundPosition = `${String(-sprite.x * k)}px ${String(-sprite.y * k)}px`;
  }
  return <div data-testid={testId} {...data} style={style} />;
}

export function WorldMapLayer({ view, env }: { view: ViewSource<WorldMapView>; env: WndEnv }) {
  const subscribe = useCallback((fn: () => void) => view.subscribe(fn), [view]);
  const get = useCallback(() => view.get(), [view]);
  const v = useSyncExternalStore(subscribe, get);
  if (!v.open) return null;
  const box = v.box;
  const wide = box.l > 0 || box.t > 0;
  const arrow = Math.max(16, Math.round(v.viewH * 0.07));
  return (
    <div
      data-testid="worldmap"
      data-map={v.mapNo}
      data-teleporter={v.teleporter ? '1' : '0'}
      style={{
        position: 'absolute',
        inset: 0,
        background: wide ? '#000' : BG,
        pointerEvents: 'none',
        zIndex: 0,
      }}
    >
      <Image
        env={env}
        path={v.texture}
        testId="worldmap-texture"
        style={{ left: box.l, top: box.t, width: box.r - box.l, height: box.b - box.t }}
      />
      {v.icons.map((i) => (
        <Image
          key={`icon:${String(i.index)}`}
          env={env}
          path="theme/buttteleport.bmp"
          testId="worldmap-icon"
          style={{ left: i.x, top: i.y, width: i.w, height: i.h }}
        />
      ))}
      {v.destination && (
        <>
          <style>{DESTINATION_KEYFRAMES}</style>
          <Image
            env={env}
            path="theme/buttdestination.bmp"
            testId="worldmap-destination"
            style={{
              left: v.destination.x,
              top: v.destination.y,
              width: DESTINATION_SIZE * DESTINATION_SCALE,
              height: DESTINATION_SIZE * DESTINATION_SCALE,
              animation: `wm-destination ${String(DESTINATION_PERIOD_MS)}ms linear infinite`,
            }}
          />
        </>
      )}
      {v.arrows.map((a, i) => (
        <div key={`arrow:${String(i)}`} data-testid="worldmap-arrow" data-self={a.self ? '1' : '0'}>
          <Image
            env={env}
            path={a.self ? 'theme/imgmaparrow.bmp' : 'theme/imgmaparrowparty.bmp'}
            testId="worldmap-arrow-img"
            style={{
              left: a.x - arrow / 2,
              top: a.y - arrow / 2,
              width: arrow,
              height: arrow,
              transform: `rotate(${String(a.heading)}deg)`,
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: a.x,
              top: a.y - arrow * 0.9,
              transform: 'translate(-50%, -100%)',
              whiteSpace: 'nowrap',
              color: a.self ? '#7fff7f' : '#ffff7f',
              ...fontStyle(FONT.title),
            }}
          >
            {a.name}
          </div>
        </div>
      ))}
      {v.buttons.map((b, i) =>
        b.sprite ? (
          <Cut
            key={`button:${String(i)}`}
            env={env}
            testId="worldmap-button"
            sprite={b.sprite}
            rect={b.rect}
            data={{ 'data-index': i }}
          />
        ) : null,
      )}
      {v.monsters?.map((m) => (
        <Cut
          key={`monster:${String(m.index)}`}
          env={env}
          testId="worldmap-monster"
          sprite={m.sprite}
          rect={m.rect}
          data={{ 'data-index': m.index, 'data-hot': m.hot ? '1' : '0' }}
          opacity={m.hot ? 1 : MONSTER_DIM_OPACITY}
        />
      ))}
      {v.rainbow?.map((m) => (
        <Cut
          key={`rainbow:${String(m.frame)}`}
          env={env}
          testId="worldmap-rainbow"
          sprite={m.sprite}
          rect={m.rect}
          data={{ 'data-frame': m.frame }}
          opacity={1}
        />
      ))}
    </div>
  );
}
