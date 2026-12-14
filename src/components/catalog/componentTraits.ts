import type { ComponentDataType, ComponentTraits } from '../../types';

import AN_RGB_24V_120LPM from './core/AN_RGB_24V_120LPM.component';
import AN_RGB_CCT_48V_90LPM from './core/AN_RGB_CCT_48V_90LPM.component';
import AN_WHITE_24V_240LPM from './core/AN_WHITE_24V_240LPM.component';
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
    AN_RGB_24V_120LPM, AN_RGB_CCT_48V_90LPM, AN_WHITE_24V_240LPM, Elko, Kerko, Resistor,
    SolderJoint, WAGO_2X, WAGO_3X, WAGO_5X, miniOTOFuse,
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
