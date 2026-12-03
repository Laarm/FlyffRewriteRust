// The views of the ten content panels, registered at module load (the Content tab imports this file for its side effect): once a panel has a view
// here, the tab draws it instead of the "not available yet" state. A panel whose GET answers `501 needs_feature` falls back to that state itself.
import { registerPanelView } from '../../../content/registry';
import { createElement } from 'react';
import { EventsPanel } from './EventsPanel';
import { Gc1to1Panel } from './Gc1to1Panel';
import { HousingPanel } from './HousingPanel';
import { InstancesPanel } from './InstancesPanel';
import { LordPanel } from './LordPanel';
import { QuizPanel } from './QuizPanel';
import { RainbowPanel } from './RainbowPanel';
import { SecretRoomPanel } from './SecretRoomPanel';
import { SiegePanel } from './SiegePanel';
import { TaxPanel } from './TaxPanel';

/** Registers (or re-registers) the ten views. */
export function registerContentPanels(): void {
  registerPanelView('events', () => createElement(EventsPanel));
  registerPanelView('lord', () => createElement(LordPanel));
  registerPanelView('tax', () => createElement(TaxPanel));
  registerPanelView('secret-room', () => createElement(SecretRoomPanel));
  registerPanelView('guild-siege', () => createElement(SiegePanel));
  registerPanelView('gc1to1', () => createElement(Gc1to1Panel));
  registerPanelView('rainbow-race', () => createElement(RainbowPanel));
  registerPanelView('quiz', () => createElement(QuizPanel));
  registerPanelView('instances', () => createElement(InstancesPanel));
  registerPanelView('housing', () => createElement(HousingPanel));
}

registerContentPanels();
