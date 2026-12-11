import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import {
  dragMouse,
  exampleFiles,
  findFreePins,
  findMainComponent,
  findWirePoint,
  isolate,
  openExample,
  readDomGeometry,
  readSavedDiagram,
  settle,
  type DomGeometry,
} from './helpers';

// Regression test for the diagram editor: every example from test_examples/ runs through the same
// interactions. After each step the saved diagram and the wire paths are compared with a stored reference
// (tests/e2e/golden). Refresh the reference only for intended changes: `npm run e2e:update`.

const GOLDEN_DIR = path.resolve('tests/e2e/golden');
const TOLERANCE = 0.25;
// Components whose size depends on text measurement (fonts differ between systems).
const TEXT_SIZED = new Set(['InfoNode', 'WireInfoNode', 'LineBoxNode']);
// Steps whose pin geometry is stored (it only changes on load and rotation).
const STEPS_WITH_HANDLES = new Set(['01-loaded', '04-rotated']);

type Step = {
  diagram: Awaited<ReturnType<typeof readSavedDiagram>>;
  edges: DomGeometry['edges'];
  handles?: DomGeometry['handles'];
  nodes: Record<string, { x: number; y: number; w?: number; h?: number }>;
};

const numberPattern = /-?\d+(\.\d+)?(e-?\d+)?/g;

const near = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= TOLERANCE;
  if (typeof a === 'string' && typeof b === 'string') {
    const na = (a.match(numberPattern) ?? []).map(Number);
    const nb = (b.match(numberPattern) ?? []).map(Number);
    return a.replace(numberPattern, '#') === b.replace(numberPattern, '#')
      && na.length === nb.length
      && na.every((value, index) => Math.abs(value - nb[index]) <= TOLERANCE);
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((key) => near((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
  }
  return false;
};

const differences = (expected: unknown, actual: unknown, at = ''): string[] => {
  if (near(expected, actual)) return [];
  if (expected && actual && typeof expected === 'object' && typeof actual === 'object') {
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    return [...keys].flatMap((key) => differences(
      (expected as Record<string, unknown>)[key],
      (actual as Record<string, unknown>)[key],
      at ? `${at}.${key}` : key,
    ));
  }
  return [`${at}: expected ${JSON.stringify(expected)?.slice(0, 200)}, got ${JSON.stringify(actual)?.slice(0, 200)}`];
};

// New solder joints get random ids. They are renamed by position so the reference stays stable.
const renameNewNodes = (step: Step, knownIds: Set<string>): Step => {
  const fresh = step.diagram.nodes
    .filter((node) => !knownIds.has(node.id))
    .sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y);
  if (fresh.length === 0) return step;
  const rename = new Map(fresh.map((node, index) => [node.id, `new-${index}`]));
  const id = (value: string) => rename.get(value) ?? value;
  const json = JSON.stringify(step).replace(/"([^"]*)"/g, (whole, inner: string) => {
    if (rename.has(inner)) return `"${id(inner)}"`;
    const [nodeId, handleId] = inner.split('|');
    return handleId !== undefined && rename.has(nodeId) ? `"${id(nodeId)}|${handleId}"` : whole;
  });
  return JSON.parse(json) as Step;
};

const capture = async (page: Page, name: string, knownIds: Set<string>): Promise<Step> => {
  await settle(page);
  const diagram = await readSavedDiagram(page);
  const dom = await readDomGeometry(page);
  const textSized = new Set(diagram.nodes.filter((node) => TEXT_SIZED.has(node.technicalID)).map((node) => node.id));
  const nodes = Object.fromEntries(Object.entries(dom.nodes).map(([id, rect]) => [
    id,
    textSized.has(id) ? { x: rect.x, y: rect.y } : rect,
  ]));
  return renameNewNodes({
    diagram: {
      ...diagram,
      nodes: diagram.nodes.map((node) => node),
    },
    edges: dom.edges,
    handles: STEPS_WITH_HANDLES.has(name) ? dom.handles : undefined,
    nodes,
  }, knownIds);
};

// Invariant independent of the reference: both ends of every wire lie on their pins.
const wireEndsOnPins = async (page: Page) => {
  const diagram = await readSavedDiagram(page);
  const dom = await readDomGeometry(page);
  const problems: string[] = [];
  const onRect = (point: unknown, key: string) => {
    const rect = dom.handles[key];
    if (!rect || !point) return true;
    const { x, y } = point as { x: number; y: number };
    const margin = 2;
    return x >= rect.x - margin && x <= rect.x + rect.w + margin && y >= rect.y - margin && y <= rect.y + rect.h + margin;
  };
  diagram.edges.forEach((edge) => {
    if (!onRect(edge.startXY, `${edge.source}|${String(edge.sourceHandle)}`)) problems.push(`wire ${edge.id} start ${JSON.stringify(edge.startXY)} not on ${edge.source}|${String(edge.sourceHandle)}`);
    if (!onRect(edge.endXY, `${edge.target}|${String(edge.targetHandle)}`)) problems.push(`wire ${edge.id} end ${JSON.stringify(edge.endXY)} not on ${edge.target}|${String(edge.targetHandle)}`);
  });
  return problems;
};

for (const file of exampleFiles()) {
  test(`diagram interactions: ${file}`, async ({ page, context }, testInfo) => {
    await isolate(context);
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));

    await openExample(page, file);
    const loaded = await readSavedDiagram(page);
    const knownIds = new Set(loaded.nodes.map((node) => node.id));
    const steps: Record<string, Step> = {};
    const invariantProblems: string[] = [];
    const record = async (name: string) => {
      steps[name] = await capture(page, name, knownIds);
      invariantProblems.push(...(await wireEndsOnPins(page)).map((problem) => `${name}: ${problem}`));
    };

    await record('01-loaded');

    const component = await findMainComponent(page);
    expect(component, 'a component to drag').not.toBeNull();
    if (!component) return;
    await dragMouse(page, component, { x: component.x + 60, y: component.y + 45 }, 30);
    await record('02-dragged');

    await page.keyboard.press('Control+z');
    await record('03-undo-drag');

    await page.mouse.click(component.x, component.y);
    await page.waitForTimeout(300);
    const rotateRight = page.locator('.component-node-toolbar button').nth(1);
    if (await rotateRight.count()) await rotateRight.click();
    await page.mouse.click(60, 400);
    await record('04-rotated');

    await page.keyboard.press('Control+z');
    await record('05-undo-rotate');

    const wire = await findWirePoint(page);
    if (wire) {
      await page.mouse.click(wire.x, wire.y);
      await page.waitForTimeout(400);
      await record('06-wire-selected');
      await page.keyboard.press('Backspace');
      await record('07-wire-deleted');
      await page.keyboard.press('Control+z');
      await record('08-undo-delete');
    }

    await page.mouse.click(60, 400);
    const used = (diagram: Awaited<ReturnType<typeof readSavedDiagram>>) => diagram.edges.flatMap((edge) => [
      `${edge.source}|${String(edge.sourceHandle)}`,
      `${edge.target}|${String(edge.targetHandle)}`,
    ]);
    let pins = await findFreePins(page, used(await readSavedDiagram(page)));
    const first = pins[0];
    const second = [...pins].reverse().find((pin) => first && pin.node !== first.node);
    if (first && second) {
      await dragMouse(page, first, second);
      await record('09-connected-pins');
    }

    pins = await findFreePins(page, used(await readSavedDiagram(page)));
    const target = await findWirePoint(page);
    if (pins[0] && target) {
      await dragMouse(page, pins[0], target);
      await record('10-connected-to-wire');
      await page.keyboard.press('Control+z');
      await record('11-undo-connect-to-wire');
    }

    expect(pageErrors, 'page errors').toEqual([]);
    expect(invariantProblems, 'wire ends on their pins').toEqual([]);

    const goldenFile = path.join(GOLDEN_DIR, file);
    const update = testInfo.config.updateSnapshots === 'all' || testInfo.config.updateSnapshots === 'changed';
    if (update || !fs.existsSync(goldenFile)) {
      fs.mkdirSync(GOLDEN_DIR, { recursive: true });
      fs.writeFileSync(goldenFile, `${JSON.stringify({ steps }, null, 1)}\n`);
      expect(update, `reference ${goldenFile} was missing and has been written; check it and run again`).toBe(true);
      return;
    }
    const golden = JSON.parse(fs.readFileSync(goldenFile, 'utf8')) as { steps: Record<string, Step> };
    expect(Object.keys(steps), 'steps').toEqual(Object.keys(golden.steps));
    for (const name of Object.keys(golden.steps)) {
      const diff = differences(golden.steps[name], steps[name]);
      expect(diff, `step ${name}`).toEqual([]);
    }
  });
}
