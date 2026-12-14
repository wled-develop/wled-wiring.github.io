import type { ComponentDataType, ComponentTraits } from '../../types';

import Elko from './core/Elko.component';
import Kerko from './core/Kerko.component';
import Resistor from './core/Resistor.component';
import SolderJoint from './core/SolderJoint.component';
import WAGO_2X from './core/WAGO_2X.component';
import WAGO_3X from './core/WAGO_3X.component';
import WAGO_5X from './core/WAGO_5X.component';
import miniOTOFuse from './core/miniOTOFuse.component';

// Core components that declare traits. Imported one by one so that the check also runs in plain bundles
// (regression scripts, worker) without the Vite based component registry. tests/unit/wr9.test.ts checks
// that no core definition with traits is missing here.
const CORE_TRAITS = new Map<string, ComponentTraits>(
  [
    Elko, Kerko, Resistor, SolderJoint, WAGO_2X, WAGO_3X, WAGO_5X, miniOTOFuse,
  ].flatMap((pkg) => (pkg.component.traits ? [[pkg.component.id, pkg.component.traits] as const] : [])),
);

const NO_TRAITS: ComponentTraits = {};

/**
 * Traits of a component. Own components carry them in their node data; core components take them from the
 * catalog definition, so diagrams saved before traits existed behave the same.
 */
export const getComponentTraits = (
  data: Pick<ComponentDataType, 'technicalID' | 'traits'>,
): ComponentTraits => data.traits ?? CORE_TRAITS.get(data.technicalID) ?? NO_TRAITS;

/** An analog LED strip is an LED component that is driven by PWM inputs instead of a data line. */
export const isAnalogLedStrip = (data: Pick<ComponentDataType, 'group' | 'handles'>) => (
  data.group === 'led' &&
  (data.handles ?? []).some((handle) => handle.functions?.some((fn) => fn.startsWith('pwm_in_')))
);
