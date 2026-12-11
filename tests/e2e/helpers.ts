import fs from 'node:fs';
import path from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';

export const EXAMPLES_DIR = path.resolve('test_examples');
export const AUTOSAVE_KEY = 'wled-wiring.diagram.autosave';

export type Example = {
  nodes: Array<{ id: string; position: { x: number; y: number }; data: Record<string, unknown> }>;
  edges: Array<{ id: string; source: string; target: string; data: Record<string, unknown> }>;
  viewport?: { x: number; y: number; zoom: number };
  checkSettings?: unknown;
};

export const exampleFiles = () => fs.readdirSync(EXAMPLES_DIR)
  .filter((file) => /^example\d+\.json$/.test(file))
  .sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]));

export const readExample = (file: string): Example => (
  JSON.parse(fs.readFileSync(path.join(EXAMPLES_DIR, file), 'utf8').replace(/^\uFEFF/, '')) as Example
);

// Blocks every request that does not go to the local preview server (visitor counter, share store, fonts).
export const isolate = async (context: BrowserContext) => {
  await context.route((url) => !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url.href), (route) => route.abort());
};

const answerUpdateDialogs = async (page: Page) => {
  const modal = page.locator('.ant-modal-confirm:visible');
  for (let round = 0; round < 5; round += 1) {
    try {
      await modal.first().waitFor({ timeout: round === 0 ? 3000 : 1200 });
    } catch {
      return;
    }
    await page.waitForTimeout(400);
    if (await modal.count() === 0) continue;
    // "Do not update": keep the diagram exactly as stored.
    await modal.first().locator('.ant-btn:not(.ant-btn-primary)').click({ timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(400);
  }
};

export const settle = async (page: Page) => {
  await page.evaluate(() => Promise.all([...document.images].map((image) => (
    image.complete ? null : new Promise((resolve) => { image.onload = resolve; image.onerror = resolve; })
  ))));
  await page.waitForTimeout(500);
};

// Opens the app with an example. The first load goes through the autosave restore (React Flow fits the view
// on its first nodes). The second load through "Open model..." applies the viewport stored in the file, so
// the screen geometry is independent of fonts and window details.
export const openExample = async (page: Page, file: string) => {
  const example = readExample(file);
  const seed = {
    version: 1,
    savedAt: '2026-01-01T00:00:00.000Z',
    diagram: {
      nodes: example.nodes,
      edges: example.edges,
      viewport: example.viewport ?? { x: 0, y: 0, zoom: 1 },
      checkSettings: example.checkSettings ?? {},
    },
  };
  await page.addInitScript(([key, value]) => {
    // The file picker API cannot be driven headless; the app falls back to <input type="file">.
    delete (window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker;
    if (!sessionStorage.getItem('e2e-seeded')) {
      localStorage.setItem(key, JSON.stringify(value));
      sessionStorage.setItem('e2e-seeded', '1');
    }
  }, [AUTOSAVE_KEY, seed] as const);
  await page.goto('/');
  await page.getByRole('button', { name: 'Continue autosave' }).click({ timeout: 30_000 });
  await answerUpdateDialogs(page);

  const openButton = page.getByRole('button', { name: 'Open model...' });
  if (!(await openButton.isVisible())) {
    // The import/export panel is the first sidebar panel.
    await page.locator('#sidebarDiv .ant-collapse-header').first().click();
    await openButton.waitFor({ state: 'visible', timeout: 10_000 });
  }
  const chooserPromise = page.waitForEvent('filechooser');
  await openButton.click();
  const chooser = await chooserPromise;
  await chooser.setFiles(path.join(EXAMPLES_DIR, file));
  await answerUpdateDialogs(page);
  await settle(page);
  await page.evaluate(() => document.querySelectorAll('.ant-notification, .ant-message').forEach((element) => {
    (element as HTMLElement).style.display = 'none';
  }));
};

export type SavedNode = { id: string; technicalID: string; position: { x: number; y: number }; rotation: unknown; nodeLength: unknown; physLengths: unknown };
export type SavedEdge = {
  id: string; source: string; target: string; sourceHandle: unknown; targetHandle: unknown; zIndex: unknown;
  edgePoints: unknown; startXY: unknown; endXY: unknown; color: unknown; physCrosssection: unknown; physLength: unknown;
};

// The diagram as the app saves it (autosave is written on pagehide).
export const readSavedDiagram = async (page: Page) => {
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const raw = await page.evaluate((key) => localStorage.getItem(key), AUTOSAVE_KEY);
  const diagram = JSON.parse(raw ?? '{}').diagram as Example;
  return {
    nodes: diagram.nodes.map((node): SavedNode => ({
      id: node.id,
      technicalID: String(node.data.technicalID),
      position: node.position,
      rotation: node.data.rotation,
      nodeLength: node.data.nodeLength,
      physLengths: node.data.physLengths,
    })),
    edges: diagram.edges.map((edge): SavedEdge => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: (edge as Record<string, unknown>).sourceHandle,
      targetHandle: (edge as Record<string, unknown>).targetHandle,
      zIndex: (edge as Record<string, unknown>).zIndex,
      edgePoints: (edge.data.edgePoints as Array<{ x: number; y: number }> | undefined)?.map((point) => ({ x: point.x, y: point.y })),
      startXY: edge.data.startXY,
      endXY: edge.data.endXY,
      color: edge.data.color,
      physCrosssection: edge.data.physCrosssection,
      physLength: edge.data.physLength,
    })),
  };
};

// Node, handle and wire geometry in flow coordinates, read from the DOM.
export const readDomGeometry = async (page: Page) => page.evaluate(() => {
  const viewportElement = document.querySelector('.react-flow__viewport') as HTMLElement;
  const match = /translate\(([-\d.e]+)px,\s*([-\d.e]+)px\)\s*scale\(([-\d.e]+)\)/.exec(viewportElement.style.transform);
  const [tx, ty, scale] = match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 1];
  const root = (document.querySelector('.react-flow') as HTMLElement).getBoundingClientRect();
  const round = (value: number) => Math.round(value * 100) / 100;
  const toFlow = (rect: DOMRect) => ({
    x: round((rect.left - root.left - tx) / scale),
    y: round((rect.top - root.top - ty) / scale),
    w: round(rect.width / scale),
    h: round(rect.height / scale),
  });
  const handles: Record<string, ReturnType<typeof toFlow>> = {};
  document.querySelectorAll<HTMLElement>('.react-flow__handle[data-nodeid]').forEach((handle) => {
    handles[`${handle.dataset.nodeid}|${handle.dataset.handleid}`] = toFlow(handle.getBoundingClientRect());
  });
  const nodes: Record<string, ReturnType<typeof toFlow>> = {};
  document.querySelectorAll<HTMLElement>('.react-flow__node[data-id]').forEach((node) => {
    nodes[node.dataset.id as string] = toFlow(node.getBoundingClientRect());
  });
  const edges: Record<string, string> = {};
  document.querySelectorAll<SVGGElement>('.react-flow__edge[data-id]').forEach((edge) => {
    edges[edge.dataset.id as string] = [...edge.querySelectorAll('path.react-flow__edge-path')]
      .map((path) => path.getAttribute('d') ?? '')
      .join(' | ');
  });
  return { handles, nodes, edges, viewport: { x: round(tx), y: round(ty), zoom: round(scale) } };
});

export type DomGeometry = Awaited<ReturnType<typeof readDomGeometry>>;

// Screen position of the middle of the longest visible wire segment, preferring low wire ids.
export const findWirePoint = (page: Page) => page.evaluate(() => {
  const found: Array<{ id: string; x: number; y: number; length: number }> = [];
  document.querySelectorAll<SVGGElement>('.react-flow__edge[data-id]').forEach((edge) => {
    edge.querySelectorAll<SVGPathElement>('path.react-flow__edge-interaction').forEach((path) => {
      const length = path.getTotalLength();
      if (length < 60) return;
      const point = path.getPointAtLength(length / 2);
      const matrix = path.getScreenCTM();
      if (!matrix) return;
      const x = point.x * matrix.a + point.y * matrix.c + matrix.e;
      const y = point.x * matrix.b + point.y * matrix.d + matrix.f;
      if (document.elementFromPoint(x, y) === path) found.push({ id: edge.dataset.id as string, x, y, length });
    });
  });
  found.sort((a, b) => Number(a.id) - Number(b.id) || b.length - a.length);
  return found[0] ?? null;
});

// Visible handles that have no wire yet, sorted by key.
export const findFreePins = async (page: Page, usedKeys: string[]) => page.evaluate((used) => {
  const usedSet = new Set(used);
  const root = (document.querySelector('.react-flow') as HTMLElement).getBoundingClientRect();
  const pins: Array<{ key: string; node: string; x: number; y: number }> = [];
  document.querySelectorAll<HTMLElement>('.react-flow__handle[data-nodeid]').forEach((handle) => {
    const key = `${handle.dataset.nodeid}|${handle.dataset.handleid}`;
    if (usedSet.has(key)) return;
    const rect = handle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    if (x < root.left + 70 || x > root.right - 40 || y < root.top + 20 || y > root.bottom - 40) return;
    if (document.elementFromPoint(x, y) !== handle) return;
    pins.push({ key, node: handle.dataset.nodeid as string, x, y });
  });
  pins.sort((a, b) => a.key.localeCompare(b.key));
  return pins;
}, usedKeys);

export const nextFrame = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

export const dragMouse = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
    await nextFrame(page);
  }
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(300);
};

// Picks the component with the most pins (no solder joint) whose centre is well inside the canvas.
export const findMainComponent = (page: Page) => page.evaluate(() => {
  const root = (document.querySelector('.react-flow') as HTMLElement).getBoundingClientRect();
  const candidates = [...document.querySelectorAll<HTMLElement>('.react-flow__node[data-id]')]
    .filter((node) => !node.querySelector('.node-type_solderjoint') && node.querySelectorAll('.react-flow__handle').length > 3)
    .map((node) => ({ id: node.dataset.id as string, rect: node.getBoundingClientRect() }))
    .filter(({ rect }) => (
      rect.left + rect.width / 2 > root.left + 80 && rect.left + rect.width / 2 < root.right - 200 &&
      rect.top + rect.height / 2 > root.top + 80 && rect.top + rect.height / 2 < root.bottom - 150
    ))
    .sort((a, b) => a.id.localeCompare(b.id));
  const pick = candidates[0];
  return pick ? { id: pick.id, x: pick.rect.left + pick.rect.width / 2, y: pick.rect.top + pick.rect.height / 2 } : null;
});
