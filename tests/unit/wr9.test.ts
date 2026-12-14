import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { runDiagramCheck } from '../../src/check/runDiagramCheck';
import { componentCatalog } from '../../src/components/catalog/componentRegistry';
import { getComponentTraits, isAnalogLedStrip } from '../../src/components/catalog/componentTraits';
import { runSimulation } from '../../src/simulation/runSimulation';
import type { SimulationSettings } from '../../src/simulation/simulationTypes';
import type { ComponentDataType } from '../../src/types';
import { getComponentUpdateChanges } from '../../src/utils/componentTemplateUpdates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Model = { nodes: any[]; edges: any[] };

const load = (): Model => JSON.parse(fs.readFileSync(path.resolve('test_examples/example2.json'), 'utf8'));
const EXAMPLE = load();
const nodeId = (technicalID: string) => EXAMPLE.nodes.find((node) => node.data.technicalID === technicalID).id as string;
const PSU = nodeId('PSU_HP');
const CONTROLLER = nodeId('MHC_V43');
const SETTINGS: SimulationSettings = { ledColorMode: 'RGB_WHITE', brightnessPercent: 100 };

/** Independent copies of example 2; node and wire ids of copy n end in "#n". */
const copies = (count: number): Model => {
  const parts = Array.from({ length: count }, (_unused, index) => {
    const model = load();
    return {
      nodes: model.nodes.map((node) => ({
        ...node,
        id: `${node.id}#${index}`,
        position: { x: node.position.x + index * 2000, y: node.position.y },
      })),
      edges: model.edges.map((edge) => ({
        ...edge,
        id: `${edge.id}#${index}`,
        source: `${edge.source}#${index}`,
        target: `${edge.target}#${index}`,
      })),
    };
  });
  return { nodes: parts.flatMap((part) => part.nodes), edges: parts.flatMap((part) => part.edges) };
};

/** Controller of copy `from` also drives the data input of the strip of copy `to`: one circuit, two ground nets. */
const joinDataWithoutGround = (model: Model, from: number, to: number) => {
  const data = model.edges.find((edge) => edge.source === `${CONTROLLER}#${to}` && edge.sourceHandle === 'DAT');
  data.source = `${CONTROLLER}#${from}`;
};

const check = (model: Model) => runDiagramCheck(JSON.stringify(model));
const simulate = (model: Model) => runSimulation(model.nodes, model.edges, SETTINGS);

const pinVoltages = (model: Model, suffix: string) => {
  const simulation = simulate(model);
  if (!simulation.ok) throw new Error(simulation.issues.map((issue) => issue.id).join(', '));
  return Object.fromEntries(simulation.result.pinResults
    .filter((pin) => pin.nodeId.endsWith(suffix) && pin.voltageV !== undefined)
    .map((pin) => [`${pin.nodeId.slice(0, pin.nodeId.length - suffix.length)} ${pin.handleId}`, pin.voltageV!.toFixed(6)]));
};

describe('independent circuits (R-02, S-05)', () => {
  it('accepts two separate circuits in the check and the simulation', () => {
    expect(check(copies(2))).toEqual([]);
    const simulation = simulate(copies(2));
    expect(simulation.issues.map((issue) => issue.id)).toEqual(simulate(copies(1)).issues.map((issue) => issue.id));
    expect(simulation.ok).toBe(true);
  });

  it('gives every circuit the voltages it has on its own', () => {
    const alone = pinVoltages(copies(1), '#0');
    expect(Object.keys(alone).length).toBeGreaterThan(5);
    expect(pinVoltages(copies(2), '#0')).toEqual(alone);
    expect(pinVoltages(copies(2), '#1')).toEqual(alone);
  });

  it('still reports two ground nets within one circuit', () => {
    const model = copies(2);
    joinDataWithoutGround(model, 0, 1);
    const found = check(model).filter((issue) => issue.fingerprint?.problem === 'ground-multiple');
    expect(found.map((issue) => issue.id)).toEqual(['network-ground-multiple']);
    const simulation = simulate(model);
    expect(simulation.ok).toBe(false);
    expect(simulation.issues.map((issue) => issue.id)).toContain('simulation-gnd-reference:multiple-islands');
  });

  it('reports every circuit with split grounds separately', () => {
    const model = copies(4);
    joinDataWithoutGround(model, 0, 1);
    joinDataWithoutGround(model, 2, 3);
    const found = check(model).filter((issue) => issue.fingerprint?.problem === 'ground-multiple');
    expect(found.map((issue) => issue.id).sort()).toEqual(['network-ground-multiple', 'network-ground-multiple-2']);
    expect(simulate(model).issues.map((issue) => issue.id).filter((id) => id.includes('multiple-islands'))).toEqual([
      'simulation-gnd-reference:multiple-islands',
      'simulation-gnd-reference:multiple-islands-2',
    ]);
  });
});

const template = (componentId: string) => structuredClone(
  componentCatalog.core.find((component) => component.componentId === componentId)!.templateData,
) as ComponentDataType;

/** Example 2 with the ground wire PSU -> controller led through a passive connector. */
const groundThroughConnector = (data: ComponentDataType, branchMm2: number): Model => {
  const model = load();
  const wire = model.edges.find((edge) => edge.source === PSU && edge.sourceHandle === 'GND1');
  // A solder joint has one pin for all wires, a terminal block one per wire.
  const [first, second = first] = data.handles!.map((handle) => handle.hid);
  model.nodes.push({ id: 'joint', type: 'general-component-type', position: { x: 0, y: 0 }, data });
  model.edges.push({
    ...structuredClone(wire),
    id: 'branch',
    source: 'joint',
    sourceHandle: second,
    data: { ...wire.data, physCrosssection: branchMm2 },
  });
  wire.target = 'joint';
  wire.targetHandle = first;
  return model;
};

const sourceWireFindings = (model: Model) => check(model)
  .filter((issue) => issue.fingerprint?.problem.startsWith('source-ground-wire'))
  .map((issue) => `${issue.severity} ${issue.id}`);

describe('ground wires behind passive connectors (TODO 79)', () => {
  it.each(['SolderJoint', 'WAGO_2X'])('judges a thin branch behind %s like a wire at the source', (componentId) => {
    expect(sourceWireFindings(groundThroughConnector(template(componentId), 0.14)))
      .toEqual(['warning source-wire-cross-section-too-small-branch']);
    expect(sourceWireFindings(groundThroughConnector(template(componentId), 1.5))).toEqual([]);
  });
});

describe('input ground of a DC/DC converter', () => {
  it('judges only its own wire, not the branches behind a connector', () => {
    // PSU ground and DC/DC input ground meet at a solder joint, the DC/DC has a source current of its own.
    const model = groundThroughConnector(template('SolderJoint'), 0.14);
    const dcdc = template('DCDC_mini');
    dcdc.inputFields!.find((field) => field.technicalID === 'source_current')!.value = 30;
    model.nodes.push({ id: 'dcdc', type: 'general-component-type', position: { x: 0, y: 0 }, data: dcdc });
    const thick = model.edges.find((edge) => edge.id === 'branch');
    model.edges.push({
      ...structuredClone(thick), id: 'dcdc-in', source: 'dcdc', sourceHandle: 'GND1', target: 'joint', targetHandle: 'hid1',
      data: { ...thick.data, physCrosssection: 6 },
    });
    thick.data = { ...thick.data, physCrosssection: 1.5 };
    expect(sourceWireFindings(model)).toEqual([]);
  });
});

const addSource = (model: Model, id: string, componentId: string, currentA: number) => {
  const data = template(componentId);
  data.inputFields!.find((field) => field.technicalID === 'source_current')!.value = currentA;
  model.nodes.push({ id, type: 'general-component-type', position: { x: 0, y: 0 }, data });
};

/** Appends a ground wire with the given cross section between two pins. */
const addWire = (model: Model, id: string, from: [string, string], to: [string, string], mm2: number) => {
  const base = model.edges.find((edge) => edge.id === 'branch');
  model.edges.push({
    ...structuredClone(base), id, source: from[0], sourceHandle: from[1], target: to[0], targetHandle: to[1],
    data: { ...base.data, physCrosssection: mm2 },
  });
};

describe('common ground of several sources', () => {
  it('judges the ground wire of a small source with that source only', () => {
    const model = groundThroughConnector(template('SolderJoint'), 1.5);
    addSource(model, 'small', 'PSU_USB_WIRES', 1);
    addWire(model, 'small-gnd', ['small', 'GND'], ['joint', 'hid1'], 0.25);
    expect(sourceWireFindings(model)).toEqual([]);
  });

  it('leaves the connector backbone rule unchanged for wires at a source ground pin', () => {
    // Two ground pins of one PSU meet at a solder joint, a thinner wire leads on to a second joint.
    const model = groundThroughConnector(template('SolderJoint'), 2.5);
    model.nodes.push({ id: 'joint2', type: 'general-component-type', position: { x: 0, y: 0 }, data: template('SolderJoint') });
    const branch = model.edges.find((edge) => edge.id === 'branch');
    branch.target = 'joint2';
    branch.targetHandle = 'hid1';
    model.edges.find((edge) => edge.target === 'joint' && edge.source === PSU).data.physCrosssection = 6;
    addWire(model, 'second-pin', [PSU, 'GND2'], ['joint', 'hid1'], 6);
    addWire(model, 'onward', ['joint2', 'hid1'], [CONTROLLER, 'GND1'], 2.5);
    expect(check(model).filter((issue) => issue.fingerprint?.problem.startsWith('connector-ground'))).toEqual([]);
  });
});

describe('analog LED strips', () => {
  it('are recognised by their PWM pins, whatever their id', () => {
    componentCatalog.core.forEach((component) => {
      expect(isAnalogLedStrip(component.templateData), component.componentId)
        .toBe(component.componentId.startsWith('AN_'));
    });
    expect(isAnalogLedStrip({ ...template('AN_RGB_24V_120LPM') })).toBe(true);
  });
});

describe('component traits (R-01)', () => {
  it('knows the traits of every core component that declares them', () => {
    componentCatalog.core.forEach((component) => {
      expect(getComponentTraits({ technicalID: component.componentId }), component.componentId)
        .toEqual(component.package.component.traits ?? {});
    });
  });

  it('keeps core traits in the catalog and puts own traits into the node data', () => {
    expect(template('WAGO_2X')).not.toHaveProperty('traits');
  });

  it('offers traits added to an own component as an update of placed ones, never for catalog components', () => {
    const placed = { ...template('WAGO_2X'), technicalID: 'MyTerminal' };
    const changed = { ...structuredClone(placed), traits: { passiveJoin: true } };
    expect(getComponentUpdateChanges(placed, changed, '-').map((change) => change.path)).toEqual(['traits']);
    expect(getComponentUpdateChanges(placed, template('WAGO_2X'), '-').map((change) => change.path))
      .not.toContain('traits');
  });

  it('treats an own component with the trait like a catalog connector', () => {
    const own = { ...template('WAGO_2X'), technicalID: 'MyTerminal', traits: { passiveJoin: true } };
    expect(sourceWireFindings(groundThroughConnector(own, 0.14)))
      .toEqual(['warning source-wire-cross-section-too-small-branch']);
  });

  it('does not treat an own component without the trait as a connector', () => {
    const own = { ...template('WAGO_2X'), technicalID: 'MyTerminal' };
    expect(sourceWireFindings(groundThroughConnector(own, 0.14))).toEqual([]);
  });
});
