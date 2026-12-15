import zlib from 'node:zlib';

import { expect, test, type Page } from '@playwright/test';

import { collectPageProblems, isolate } from './helpers';

// TODO 102: component editor (image limit, saving, JSON view, pins in the preview, messages, labels, designer link).

const EDITOR = '/?componentEditor=1&mode=new';

// Random pixels do not compress: a 1500 x 1000 PNG is about 4.5 MB, far over the 256 kB limit.
const bigPng = (): Buffer => {
  const width = 1500;
  const height = 1000;
  const rows: Buffer[] = [];
  let seed = 12345;
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    for (let i = 1; i < row.length; i += 1) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      row[i] = seed >> 16;
    }
    rows.push(row);
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buffer: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows), { level: 0 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

const open = async (page: Page, context: Parameters<typeof isolate>[0], url = EDITOR) => {
  await isolate(context);
  const problems = collectPageProblems(page);
  await page.goto(url);
  await expect(page.getByText('Component editor')).toBeVisible();
  return problems;
};

// The default image path does not exist on purpose: a new component starts without a picture.
const realProblems = (problems: string[]) => problems.filter((problem) => !/my-component\.png/.test(problem));

const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name });
const toast = (page: Page) => page.locator('.ant-message-notice');
const mode = (page: Page, name: string) => page.locator('.ant-segmented-item', { hasText: new RegExp(`^${name}$`) });

test('a big image is scaled down to the limit, the size follows the picture, the preview shows it', async ({ page, context }) => {
  const problems = await open(page, context);
  await mode(page, 'Full').click();
  await tab(page, /^Geometry$/).click();
  const chooser = page.waitForEvent('filechooser');
  await page.locator('input[value="./my-component.png"]').locator('xpath=following::button[1]').click();
  await (await chooser).setFiles({ name: 'my photo.png', mimeType: 'image/png', buffer: bigPng() });

  await expect(toast(page).filter({ hasText: /scaled down to/ })).toBeVisible();
  await expect(page.getByText('No validation issues.')).toBeVisible();
  await expect(page.locator('.component-editor-flow img').first()).toBeVisible();
  // 3:2 picture, width kept at 120.
  await expect(page.getByLabel('Component height (px)')).toHaveValue('80');
  await expect(page.getByText('my-photo', { exact: true }).first()).toBeVisible();

  // The JSON view shows a placeholder instead of the image data and applies without losing the image.
  await mode(page, 'JSON').click();
  const text = await page.locator('textarea').first().inputValue();
  expect(text).toContain('@asset:my-photo');
  expect(text).not.toContain('base64');
  await page.getByRole('button', { name: 'Apply complete JSON' }).click();
  await mode(page, 'Full').click();
  await expect(page.locator('.component-editor-flow img').first()).toBeVisible();
  expect(realProblems(problems)).toEqual([]);
});

test('an image that cannot be reduced gives a clear message', async ({ page, context }) => {
  const problems = await open(page, context);
  await tab(page, /^Geometry$/).click();
  const chooser = page.waitForEvent('filechooser');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><!-- ${'x'.repeat(300_000)} --></svg>`;
  await page.locator('input[value="./my-component.png"]').locator('xpath=following::button[1]').click();
  await (await chooser).setFiles({ name: 'huge.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await expect(toast(page).filter({ hasText: /too large/ })).toBeVisible();
  expect(realProblems(problems)).toEqual([]);
});

test('saving: the untouched new component asks first, errors name their reason, full storage is reported', async ({ page, context }) => {
  const problems = await open(page, context);
  await page.getByRole('button', { name: /Save as Local Component/ }).click();
  const dialog = page.locator('.ant-modal-confirm');
  await expect(dialog).toContainText('no pins');
  await expect(dialog).toContainText('MyComponent');
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('wled-wiring-local-components-v1'))).toBeNull();

  // Invalid package: the first error is named.
  await page.getByLabel('Component ID').fill('Sensor1');
  await tab(page, /^Pins$/).click();
  await page.getByRole('button', { name: 'Add pin' }).click();
  await page.getByLabel('Pin ID').fill('');
  await page.getByRole('button', { name: /Save as Local Component/ }).click();
  await expect(toast(page).filter({ hasText: /1 error/ })).toBeVisible();
  await page.getByLabel('Pin ID').fill('p1');

  // Storage full: the draft reports it and nothing breaks.
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (/drafts/.test(key)) throw new DOMException('full', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(toast(page).filter({ hasText: /storage is full/ }).first()).toBeVisible();
  expect(realProblems(problems)).toEqual([]);
});

test('JSON view: unapplied valid changes are applied on leaving, invalid ones ask first', async ({ page, context }) => {
  const problems = await open(page, context);
  await mode(page, 'JSON').click();
  const area = page.locator('textarea').first();
  const original = await area.inputValue();

  await area.fill(original.replace('"My component"', '"Renamed part"'));
  await expect(page.getByText('JSON not applied yet')).toBeVisible();
  await mode(page, 'Simple').click();
  await expect(page.getByLabel('Name').first()).toHaveValue('Renamed part');

  await mode(page, 'JSON').click();
  await area.fill('{ broken');
  await expect(page.getByText('JSON has errors')).toBeVisible();
  await expect(page.locator('.ant-alert-error')).toBeVisible();
  await mode(page, 'Simple').click();
  const dialog = page.locator('.ant-modal-confirm');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(area).toHaveValue('{ broken');
  await mode(page, 'Simple').click();
  await dialog.getByRole('button', { name: 'Discard JSON changes' }).click();
  await expect(page.getByLabel('Name').first()).toHaveValue('Renamed part');
  expect(realProblems(problems)).toEqual([]);
});

test('pins: new pins do not overlap, can be dragged in the preview (with undo), and keep a readable label', async ({ page, context }) => {
  const problems = await open(page, context);
  await mode(page, 'Full').click();
  await tab(page, /^Pins$/).click();
  await page.getByRole('button', { name: 'Add pin' }).click();
  await page.getByRole('button', { name: 'Add pin' }).click();
  const handles = page.locator('.component-editor-flow .react-flow__handle');
  await expect(handles).toHaveCount(2);
  const [a, b] = await Promise.all([handles.nth(0).boundingBox(), handles.nth(1).boundingBox()]);
  expect(Math.abs(a!.x - b!.x) + Math.abs(a!.y - b!.y), 'pins apart').toBeGreaterThan(4);

  // Drag the second pin 40 px to the right and 20 px down on screen.
  const x0 = Number(await page.getByLabel('Position X').inputValue());
  const y0 = Number(await page.getByLabel('Position Y').inputValue());
  const zoom = await page.evaluate(() => {
    const viewport = document.querySelector('.component-editor-flow .react-flow__viewport') as HTMLElement;
    return Number(/scale\(([\d.]+)\)/.exec(viewport.style.transform)?.[1] ?? 1);
  });
  const box = (await handles.nth(1).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 20, { steps: 8 });
  await page.mouse.up();
  const x1 = Number(await page.getByLabel('Position X').inputValue());
  const y1 = Number(await page.getByLabel('Position Y').inputValue());
  expect(x1 - x0).toBeCloseTo(40 / zoom, 0);
  expect(y1 - y0).toBeCloseTo(20 / zoom, 0);

  await page.getByRole('button', { name: /^Undo/ }).click();
  expect(Number(await page.getByLabel('Position X').inputValue())).toBe(x0);

  // A pin without an ID is listed by its name.
  await page.getByLabel('Pin ID').fill('');
  await expect(page.locator('.component-editor-form .ant-card-head-title').first()).toContainText('Handle 2');
  await expect(page.getByTitle(/Handle 2/).first()).toBeVisible();

  // The sections of the pin form fold; the validation message of a folded section opens it.
  await expect(page.getByText('Electrical Limits')).toBeVisible();
  expect(realProblems(problems)).toEqual([]);
});

test('messages stay clear of the header buttons, fields have names, validation paths are readable', async ({ page, context }) => {
  const problems = await open(page, context);
  await page.getByRole('button', { name: /Save as draft/ }).click();
  await expect(toast(page).first()).toBeVisible();
  const header = (await page.locator('.component-editor-header').boundingBox())!;
  // The message slides in; it ends at the bottom of the window, not over the header.
  await expect.poll(async () => (await page.locator('.ant-message-notice').first().boundingBox())?.y ?? -1, { message: 'message below the header' })
    .toBeGreaterThan(header.y + header.height);

  for (const name of ['Component ID', 'Version', 'Group']) {
    await expect(page.getByLabel(name).first(), name).toBeVisible();
  }
  await expect(page.getByRole('button', { name: /^Undo/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Redo/ })).toBeVisible();

  await page.getByLabel('Component ID').fill('Sensor1');
  await mode(page, 'Full').click();
  await tab(page, /^Pins$/).click();
  await page.getByRole('button', { name: 'Add pin' }).click();
  await page.getByLabel('Pin ID').fill('');
  await expect(page.locator('.ant-table-tbody')).toContainText('Pin 1');
  await expect(page.locator('.ant-table-tbody')).not.toContainText('component.handles');
  await expect(page.getByRole('button', { name: 'Move pin up' })).toBeVisible();
  expect(realProblems(problems)).toEqual([]);
});

test('a copy of a built-in component gets its own ID and can be saved; the designer then shows it', async ({ page, context }) => {
  const problems = await open(page, context);
  await page.locator('.ant-select').filter({ hasText: 'Open built-in component' }).click();
  await page.locator('.ant-select-item-option', { hasText: /^ESP32D1mini$/ }).click();
  await expect(page.getByLabel('Component ID')).toHaveValue('ESP32D1mini_copy');
  await page.getByLabel('Name').first().fill('My copy of the board');
  await page.getByRole('button', { name: /Save as Local Component/ }).click();
  await expect(toast(page).filter({ hasText: 'Local component saved.' })).toBeVisible();

  await page.getByRole('link', { name: 'Back to designer' }).click();
  // The "Custom Components" panel is open (the sidebar shows one panel at a time) ...
  await expect(page.getByRole('tab', { name: /Custom Components/ })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('My copy of the board').first()).toBeVisible();
  // ... and the search of the "Components" panel finds the component too.
  await page.getByRole('tab', { name: /^expanded Components|^collapsed Components/ }).click();
  await page.getByPlaceholder('Search components...').fill('copy of the board');
  await expect(page.locator('#componentPageDiv').getByText('My copy of the board').first()).toBeVisible();
  expect(realProblems(problems)).toEqual([]);
});

test('phone: the preview is on top and stays while the form scrolls', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const problems = await open(page, context);
  await mode(page, 'Full').click();
  await tab(page, /^Pins$/).click();
  await page.getByRole('button', { name: 'Add pin' }).click();
  const flow = page.locator('.component-editor-flow');
  const form = page.locator('.component-editor-form');
  const before = (await flow.boundingBox())!;
  const formBox = (await form.boundingBox())!;
  expect(before.y, 'preview above the form').toBeLessThan(formBox.y);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(300);
  const after = (await flow.boundingBox())!;
  expect(after.y, 'preview still in view').toBeGreaterThanOrEqual(0);
  expect(after.y + after.height).toBeLessThan(844);
  expect(realProblems(problems)).toEqual([]);
});

test('JSON view: incomplete or odd JSON is reported while typing and never breaks the editor', async ({ page, context }) => {
  const problems = await open(page, context);
  await mode(page, 'JSON').click();
  const area = page.locator('textarea').first();
  for (const text of ['{}', '{"component": {}}', '{"assets": {}, "component": {}}', '{"assets": [null]}', '[]', 'null']) {
    await area.fill(text);
    await expect(page.getByText('JSON has errors')).toBeVisible();
    await expect(page.getByText('Component editor')).toBeVisible();
  }
  // Leaving with such text asks first and does not crash.
  await mode(page, 'Simple').click();
  await expect(page.locator('.ant-modal-confirm')).toBeVisible();
  expect(realProblems(problems)).toEqual([]);
});

test('pins: touch on a pin does not start a connection or scroll the preview', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  const problems = await open(page, context);
  await mode(page, 'Full').click();
  await tab(page, /^Pins$/).click();
  await page.getByRole('button', { name: 'Add pin' }).click();
  const transform = () => page.locator('.component-editor-flow .react-flow__viewport').evaluate((el) => (el as HTMLElement).style.transform);
  const before = await transform();
  const box = (await page.locator('.component-editor-flow .react-flow__handle').first().boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const session = await context.newCDPSession(page);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 6; step += 1) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + step * 8, y }] });
  }
  await page.waitForTimeout(300);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  expect(await transform(), 'preview did not scroll').toBe(before);
  expect(realProblems(problems)).toEqual([]);
  await context.close();
});

test('a failed overwrite of a saved local component keeps the earlier version', async ({ page, context }) => {
  const problems = await open(page, context);
  await page.getByLabel('Component ID').fill('Sensor1');
  await page.getByLabel('Name').first().fill('Sensor');
  await tab(page, /^Pins$/).click();
  await page.getByRole('button', { name: 'Add pin' }).click();
  const save = async () => {
    await page.getByRole('button', { name: /Save as Local Component/ }).click();
    await page.locator('.ant-modal-confirm').getByRole('button', { name: 'Save anyway' }).click();
  };
  await save();
  await expect(toast(page).filter({ hasText: 'Local component saved.' })).toBeVisible();
  const stored = () => page.evaluate(() => Object.keys(localStorage).filter((key) => /^wled-wiring-component-local-/.test(key)));
  const keys = await stored();
  expect(keys.length).toBe(1);
  const before = await page.evaluate((key) => localStorage.getItem(key), keys[0]);

  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (/^wled-wiring-component-local-/.test(key)) throw new DOMException('full', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await tab(page, /^Basics$/).click();
  await page.getByLabel('Name').first().fill('Sensor changed');
  await save();
  await expect(toast(page).filter({ hasText: /storage is full/ })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), keys[0]), 'earlier version kept').toBe(before);
  expect(realProblems(problems)).toEqual([]);
});
