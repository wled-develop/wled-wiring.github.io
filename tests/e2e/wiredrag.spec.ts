import { expect, test, type Page } from '@playwright/test';

import { collectPageProblems, dragMouse, findFreePins, isolate, openExample, readSavedDiagram, settle } from './helpers';

// TODO 101: with marked page content, a mouse press on a pin started a native browser drag; the release
// was lost and the connection stayed active. The connection must end with the mouse release, and a lost
// release must end it without creating a wire.

const connectionActive = (page: Page) => page.evaluate(() => document.querySelectorAll('.react-flow__connection').length > 0);
const edgeCount = async (page: Page) => (await readSavedDiagram(page)).edges.length;
const viewportTransform = (page: Page) => page.evaluate(() => (document.querySelector('.react-flow__viewport') as HTMLElement).style.transform);

const prepare = async (page: Page, context: Parameters<typeof isolate>[0]) => {
  await isolate(context);
  const problems = collectPageProblems(page);
  await openExample(page, 'example2.json');
  await settle(page);
  const pins = await findFreePins(page, []);
  expect(pins.length).toBeGreaterThan(1);
  const from = pins[0];
  const to = pins.find((pin) => pin.node !== from.node) ?? pins[1];
  return { problems, from, to };
};

test('wire drag: select-all before dragging a wire still creates the wire and ends the connection', async ({ page, context }) => {
  const { problems, from, to } = await prepare(page, context);
  const before = await edgeCount(page);
  await page.keyboard.press('Control+A');
  await dragMouse(page, from, to);
  expect(await connectionActive(page), 'no connection line after the release').toBe(false);
  expect(await edgeCount(page), 'the wire is created').toBeGreaterThan(before);
  expect(problems).toEqual([]);
});

test('wire drag: lost release or lost focus ends the connection without a wire', async ({ page, context }) => {
  const { problems, from, to } = await prepare(page, context);
  const session = await context.newCDPSession(page);
  const before = await edgeCount(page);

  for (const how of ['blur', 'moved without button']) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    expect(await connectionActive(page), `connection line while dragging (${how})`).toBe(true);
    if (how === 'blur') {
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    } else {
      await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: to.x, y: to.y, button: 'none', buttons: 0 });
    }
    await page.waitForTimeout(150);
    expect(await connectionActive(page), `connection ended (${how})`).toBe(false);
    await page.mouse.move(to.x + 2, to.y + 2);
    await page.mouse.up();
    await page.waitForTimeout(200);
    expect(await edgeCount(page), `no wire created (${how})`).toBe(before);
  }

  // The auto pan stops with the connection.
  const box = (await page.locator('.react-flow').boundingBox())!;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 4, { steps: 6 });
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(150);
  const still = await viewportTransform(page);
  await page.waitForTimeout(400);
  expect(await viewportTransform(page), 'no auto pan after the cancel').toBe(still);
  await page.mouse.up();
  expect(problems).toEqual([]);
});
