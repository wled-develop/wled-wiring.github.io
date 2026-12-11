import { expect, test, type Page } from '@playwright/test';

import {
  collectPageProblems,
  expectAllNodesVisible,
  isolate,
  readDomGeometry,
  readExample,
  restoreExampleAutosave,
  settle,
} from './helpers';

// I-15 (owner decision 2026-12-11): a loaded diagram keeps its stored viewport only when the whole diagram is
// visible in it; otherwise the view is fitted. The first component dropped onto an empty canvas is fitted too.

type Viewport = Awaited<ReturnType<typeof readDomGeometry>>['viewport'];

// The fit runs once, when React Flow first reports the nodes as measured (like the former fitView prop).
// Info text nodes can still adjust their width a few milliseconds later, so the position may differ from a
// later fit by a few pixels (example 1 on a phone: 5.5 px); the zoom is the same.
const POSITION_TOLERANCE_PX = 10;

const expectFittedView = async (page: Page, shown: Viewport, when: string) => {
  await page.locator('.react-flow__controls-fitview').click();
  await settle(page);
  const fitted = (await readDomGeometry(page)).viewport;
  expect(Math.abs(shown.x - fitted.x), `viewport x ${when}`).toBeLessThanOrEqual(POSITION_TOLERANCE_PX);
  expect(Math.abs(shown.y - fitted.y), `viewport y ${when}`).toBeLessThanOrEqual(POSITION_TOLERANCE_PX);
  expect(shown.zoom, `zoom ${when}`).toBeCloseTo(fitted.zoom, 2);
};

test('a diagram saved on a large screen is fitted on a phone', async ({ page, context }) => {
  await isolate(context);
  const problems = collectPageProblems(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await restoreExampleAutosave(page, 'example1.json');
  const stored = readExample('example1.json').viewport;
  const shown = (await readDomGeometry(page)).viewport;
  expect(shown.zoom, 'zoomed out').toBeLessThan(stored?.zoom ?? 1);
  // Same view as the fit button gives (React Flow's minimum zoom may still cut a large diagram on a phone).
  await expectFittedView(page, shown, 'on a phone');
  expect(problems).toEqual([]);
});

test('the first component dropped onto an empty canvas is fitted', async ({ page, context }) => {
  await isolate(context);
  const problems = collectPageProblems(page);
  await page.goto('/');
  // The components panel is open at start; open it only if it is not.
  const panel = page.locator('#sidebarDiv .ant-collapse-item').filter({
    has: page.locator('.ant-collapse-header', { hasText: /^Components$/ }),
  });
  await panel.waitFor({ state: 'visible', timeout: 30_000 });
  if (!(await panel.evaluate((element) => element.classList.contains('ant-collapse-item-active')))) {
    await panel.locator('.ant-collapse-header').click();
  }
  const source = page.getByTestId('flownode').first();
  await source.waitFor({ state: 'visible', timeout: 10_000 });
  const before = (await readDomGeometry(page)).viewport;
  // Near the top left corner, so the component would be partly outside without fitting.
  await source.dragTo(page.locator('.react-flow__pane'), { targetPosition: { x: 20, y: 20 } });
  await settle(page);
  const geometry = await readDomGeometry(page);
  expect(Object.keys(geometry.nodes), 'one component on the canvas').toHaveLength(1);
  expect(geometry.viewport, 'view changed').not.toEqual(before);
  await expectFittedView(page, geometry.viewport, 'after the first drop');
  await expectAllNodesVisible(page, 'after the first drop');
  expect(problems).toEqual([]);
});
