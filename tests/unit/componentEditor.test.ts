import { describe, expect, it } from 'vitest';

import type { ComponentHandleDefinition, ComponentPackage } from '../../src/components/catalog/componentSchema.ts';
import {
  createAssetId,
  createCopyId,
  describeValidationPath,
  getSaveWarnings,
  findPackageShapeProblem,
  freeHandlePosition,
  handleDisplayLabel,
  maskAssetData,
  nextFreeHandleId,
  pinPositionDelta,
  restoreAssetData,
  staggeredHandlePosition,
} from '../../src/editor/editorHelpers.ts';
import { validateComponentPackage } from '../../src/components/catalog/validateComponent.ts';
import { MAX_ASSET_DATA_URL_LENGTH } from '../../src/editor/editorHelpers.ts';

const handle = (id: string, extra: Partial<ComponentHandleDefinition> = {}): ComponentHandleDefinition => ({
  id, name: { default: id }, type: 'source', x: 0, y: 0, xalign: 'start', yalign: 'start', width: 6, height: 6,
  postype: 'centered', position: 'left', ...extra,
} as ComponentHandleDefinition);

const basePackage = (): ComponentPackage => ({
  schemaVersion: 1,
  source: { type: 'local' },
  component: {
    id: 'MyComponent',
    version: 1,
    display: { name: { default: 'My component' }, descriptionShort: { default: 'x' }, group: 'others' },
    geometry: { image: { url: './my-component.png', width: 120, height: 80 }, rotation: 0, borderWidth: 2 },
    handles: [],
  },
} as ComponentPackage);

describe('pins', () => {
  it('new pin IDs never repeat after a pin was deleted', () => {
    expect(nextFreeHandleId([]).id).toBe('handle_1');
    expect(nextFreeHandleId([handle('handle_1'), handle('handle_2')]).id).toBe('handle_3');
    // handle_2 was deleted: the count-based name handle_3 is taken, so the next free one is handle_4
    expect(nextFreeHandleId([handle('handle_1'), handle('handle_3')]).id).toBe('handle_4');
  });

  it('places new pins next to each other, not on top of each other', () => {
    const positions = Array.from({ length: 12 }, (_, index) => staggeredHandlePosition(index));
    expect(new Set(positions.map((p) => `${p.x}/${p.y}`)).size).toBe(12);
  });

  it('labels a pin without ID by its name', () => {
    expect(handleDisplayLabel(handle(''), 'Unnamed')).toBe('Unnamed');
    expect(handleDisplayLabel(handle('', { name: { default: 'Handle 1' } }), 'Unnamed')).toBe('Handle 1');
    expect(handleDisplayLabel(handle('usb'), 'Unnamed')).toBe('usb');
  });

  it('turns a screen drag into a pin position change for every rotation and edge', () => {
    expect(pinPositionDelta(0, 'start', 'start', 5, 7)).toEqual({ x: 5, y: 7 });
    expect(pinPositionDelta(0, 'end', 'end', 5, 7)).toEqual({ x: -5, y: -7 });
    // 90°: screen right = image up (top decreases), screen down = image right (left increases)
    expect(pinPositionDelta(90, 'start', 'start', 5, 7)).toEqual({ x: 7, y: -5 });
    expect(pinPositionDelta(180, 'start', 'start', 5, 7)).toEqual({ x: -5, y: -7 });
    expect(pinPositionDelta(270, 'start', 'start', 5, 7)).toEqual({ x: -7, y: 5 });
  });
});

describe('JSON view', () => {
  const withAsset = (): ComponentPackage => ({
    ...basePackage(),
    assets: [{ id: 'photo', kind: 'image', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAAA', fileName: 'photo.png' }],
  });

  it('hides embedded image data behind a placeholder and restores it', () => {
    const pkg = withAsset();
    const masked = maskAssetData(pkg);
    expect(masked.assets?.[0].dataUrl).toBe('@asset:photo');
    expect(pkg.assets?.[0].dataUrl).toBe('data:image/png;base64,AAAA');
    const restored = restoreAssetData(JSON.parse(JSON.stringify(masked)), pkg.assets);
    expect(restored.unknownPlaceholders).toEqual([]);
    expect(restored.pkg.assets?.[0].dataUrl).toBe('data:image/png;base64,AAAA');
  });

  it('reports a placeholder without a matching asset instead of storing it', () => {
    const edited = maskAssetData(withAsset());
    edited.assets![0].id = 'other';
    edited.assets![0].dataUrl = '@asset:gone';
    expect(restoreAssetData(edited, withAsset().assets).unknownPlaceholders).toEqual(['gone']);
  });

  it('keeps real data URLs that were pasted in', () => {
    const pasted = withAsset();
    pasted.assets![0].dataUrl = 'data:image/png;base64,BBBB';
    expect(restoreAssetData(pasted, undefined).pkg.assets?.[0].dataUrl).toBe('data:image/png;base64,BBBB');
  });
});

describe('save warnings', () => {
  it('warns about the untouched new component', () => {
    expect(getSaveWarnings(basePackage())).toEqual(['noPins', 'noImage', 'defaultId', 'defaultName']);
  });

  it('is quiet for a finished component', () => {
    const pkg = basePackage();
    pkg.component.id = 'Sensor1';
    pkg.component.display.name = { default: 'Sensor' };
    pkg.component.handles = [handle('a')];
    pkg.component.geometry.image = { assetId: 'photo', width: 120, height: 80 };
    expect(getSaveWarnings(pkg)).toEqual([]);
  });
});

describe('IDs', () => {
  it('derives readable asset IDs from the file name and keeps them unique', () => {
    expect(createAssetId('My Photo (1).png', [], 'image')).toBe('My-Photo-1');
    expect(createAssetId('photo.png', ['photo'], 'image')).toBe('photo-2');
    expect(createAssetId('photo.png', ['photo', 'photo-2'], 'image')).toBe('photo-3');
    expect(createAssetId(undefined, [], 'image')).toBe('image');
    expect(createAssetId('äöü.png', [], 'asset')).toBe('asset');
  });

  it('gives a copy of a built-in component a free ID', () => {
    expect(createCopyId('ESP32D1mini', ['ESP32D1mini'])).toBe('ESP32D1mini_copy');
    expect(createCopyId('ESP32D1mini', ['ESP32D1mini', 'ESP32D1mini_copy'])).toBe('ESP32D1mini_copy2');
  });
});

describe('validation paths', () => {
  const labels = { handle: 'Pin', field: 'Field', connection: 'Connection', simulationElement: 'Sim element', simulationPort: 'Sim port', asset: 'Asset', component: 'Component' };
  it('reads like a sentence', () => {
    expect(describeValidationPath('component.handles[0]', labels)).toBe('Pin 1');
    expect(describeValidationPath('component.handles[2].width', labels)).toBe('Pin 3 › width');
    expect(describeValidationPath('component.simulation.elements[1].terminals', labels)).toBe('simulation › Sim element 2 › terminals');
    expect(describeValidationPath('assets[0].dataUrl', labels)).toBe('Asset 1 › dataUrl');
    expect(describeValidationPath('component', labels)).toBe('Component');
  });
});

describe('image size limit', () => {
  it('matches the validation rule', () => {
    const pkg = basePackage();
    pkg.assets = [{ id: 'a', kind: 'image', mimeType: 'image/png', dataUrl: 'x'.repeat(MAX_ASSET_DATA_URL_LENGTH) }];
    expect(validateComponentPackage(pkg).issues.some((i) => i.path === 'assets[0].dataUrl')).toBe(false);
    pkg.assets[0].dataUrl += 'x';
    expect(validateComponentPackage(pkg).issues.some((i) => i.path === 'assets[0].dataUrl')).toBe(true);
  });
});

describe('robustness against odd JSON', () => {
  it('names the first missing part', () => {
    expect(findPackageShapeProblem(null)).toBe('package');
    expect(findPackageShapeProblem([])).toBe('package');
    expect(findPackageShapeProblem({})).toBe('component');
    expect(findPackageShapeProblem({ component: {} })).toBe('component.id');
    expect(findPackageShapeProblem({ assets: {}, component: {} })).toBe('assets');
    expect(findPackageShapeProblem({ assets: [null], component: {} })).toBe('assets');
    expect(findPackageShapeProblem({ component: { id: 'a', display: {}, geometry: {}, handles: [null] } })).toBe('component.handles');
    expect(findPackageShapeProblem(basePackage())).toBeUndefined();
  });

  it('restoreAssetData does not throw on odd assets', () => {
    expect(() => restoreAssetData({ ...basePackage(), assets: {} as never }, undefined)).not.toThrow();
    expect(() => restoreAssetData({ ...basePackage(), assets: [null] as never }, undefined)).not.toThrow();
  });

  it('a new pin takes the first free grid position', () => {
    const pins = [handle('a', { x: 0, y: 0 }), handle('b', { x: 12, y: 0 }), handle('c', { x: 36, y: 0 })];
    expect(freeHandlePosition(pins)).toEqual({ x: 24, y: 0 });
  });
});
