import { describe, expect, it } from 'vitest';

import { componentCatalog } from '../../src/components/catalog/componentRegistry';

// Every core component that can sit on a simulated net (supply, GND, PWM) needs simulation data; otherwise
// the simulation stops with "Component has no simulation model" as soon as the component is wired.
// Components the simulation handles without own data are listed in buildSimulationModel.ts
// (isPassiveJoinNode, isDcIgnoredNoElementNode).
const HANDLED_WITHOUT_DATA = new Set(['SolderJoint', 'WAGO_2X', 'WAGO_3X', 'WAGO_5X', 'Kerko', 'Elko']);

// Known gaps, owner decision E-W7 (2026-12-11): no simulation data for now. Remove an entry once the
// component gets simulation data; the test fails if a listed component no longer needs the exception.
const KNOWN_GAPS = new Set(['AN_RGB_24V_120LPM', 'IRLZ44N']);

const SIMULATED_FUNCTIONS = /^(suppl_in|suppl_out|gnd|pwm_out|pwm_in_.+|usb_power_out|usb_full)$/;

const componentsOnSimulatedNets = componentCatalog.core.filter((component) => (
  component.templateData.handles.some((handle) => (handle.functions ?? []).some((fn) => SIMULATED_FUNCTIONS.test(fn)))
));

describe('simulation data in the core catalog', () => {
  it('covers every component on supply, GND or PWM nets', () => {
    const missing = componentsOnSimulatedNets
      .filter((component) => !HANDLED_WITHOUT_DATA.has(component.componentId))
      .filter((component) => component.templateData.simdata === undefined)
      .map((component) => component.componentId)
      .filter((id) => !KNOWN_GAPS.has(id));
    expect(missing).toEqual([]);
  });

  it('lists only real gaps as known gaps', () => {
    const stale = [...KNOWN_GAPS].filter((id) => {
      const component = componentCatalog.core.find((candidate) => candidate.componentId === id);
      return !component || component.templateData.simdata !== undefined;
    });
    expect(stale).toEqual([]);
  });
});
