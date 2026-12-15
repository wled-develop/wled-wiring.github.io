import type {ComponentAsset, ComponentHandleDefinition, ComponentPackage} from '../components/catalog/componentSchema';

// Pure helpers of the component editor (unit-tested in tests/unit/componentEditor.test.ts).

/** Same limit as the validation rule `Embedded assets are limited to 256 kB` (length of the data URL). */
export const MAX_ASSET_DATA_URL_LENGTH = 262144;

export const DEFAULT_COMPONENT_ID = 'MyComponent';
export const DEFAULT_IMAGE_URL = './my-component.png';
export const DEFAULT_COMPONENT_NAME = 'My component';

/** First `handle_N` that is not used yet (a deleted pin must not make the next one a duplicate). */
export const nextFreeHandleId = (handles: ComponentHandleDefinition[]): {id: string; number: number} => {
  const used = new Set(handles.map((handle) => handle.id));
  let number = handles.length + 1;
  while (used.has(`handle_${number}`)) number += 1;
  return {id: `handle_${number}`, number};
};

/** New pins are placed on a small grid so that several new pins do not lie on top of each other. */
export const staggeredHandlePosition = (index: number): {x: number; y: number} => ({
  x: (index % 10) * 12,
  y: Math.floor(index / 10) * 12,
});

/** First grid position that no pin uses yet (a pin deleted in between must not lead to a pile-up). */
export const freeHandlePosition = (handles: ComponentHandleDefinition[]): {x: number; y: number} => {
  const used = new Set(handles.map((handle) => `${handle.x}/${handle.y}`));
  for (let index = 0; index < 1000; index += 1) {
    const position = staggeredHandlePosition(index);
    if (!used.has(`${position.x}/${position.y}`)) return position;
  }
  return staggeredHandlePosition(handles.length);
};

/** Label of a pin in lists: ID, else its name, else the given fallback. */
export const handleDisplayLabel = (handle: ComponentHandleDefinition, fallback: string): string => {
  if (handle.id) return handle.id;
  const name = handle.name;
  const text = typeof name === 'string' ? name : (name?.default || name?.en || '');
  return text || fallback;
};

/**
 * Converts a drag distance on screen (flow units, rotation of the component already applied) into a change of
 * the stored pin position x/y, which is measured in the unrotated image and from the start or end edge.
 */
export const pinPositionDelta = (
  rotation: number,
  xalign: 'start' | 'end' | undefined,
  yalign: 'start' | 'end' | undefined,
  dx: number,
  dy: number,
): {x: number; y: number} => {
  const turns = ((Math.round(rotation / 90) % 4) + 4) % 4;
  let left = dx;
  let top = dy;
  if (turns === 1) { left = dy; top = -dx; }
  else if (turns === 2) { left = -dx; top = -dy; }
  else if (turns === 3) { left = -dy; top = dx; }
  return {
    x: xalign === 'end' ? -left : left,
    y: yalign === 'end' ? -top : top,
  };
};

const ASSET_PLACEHOLDER_PREFIX = '@asset:';

/** Copy for the JSON view: embedded image data is replaced by a short placeholder. */
export const maskAssetData = (pkg: ComponentPackage): ComponentPackage => {
  if (!pkg.assets?.some((asset) => asset.dataUrl)) return pkg;
  return {
    ...pkg,
    assets: pkg.assets.map((asset): ComponentAsset => (
      asset.dataUrl ? {...asset, dataUrl: `${ASSET_PLACEHOLDER_PREFIX}${asset.id}`} : asset
    )),
  };
};

/** Puts the image data back for every placeholder; placeholders without a known asset are reported. */
export const restoreAssetData = (
  pkg: ComponentPackage,
  knownAssets: ComponentAsset[] | undefined,
): {pkg: ComponentPackage; unknownPlaceholders: string[]} => {
  const unknownPlaceholders: string[] = [];
  if (!Array.isArray(pkg.assets)) return {pkg, unknownPlaceholders};
  const assets = pkg.assets.map((asset): ComponentAsset => {
    if (typeof asset !== 'object' || asset === null) return asset;
    if (typeof asset.dataUrl !== 'string' || !asset.dataUrl.startsWith(ASSET_PLACEHOLDER_PREFIX)) return asset;
    const id = asset.dataUrl.slice(ASSET_PLACEHOLDER_PREFIX.length);
    const known = knownAssets?.find((candidate) => candidate.id === id);
    if (!known?.dataUrl) {
      unknownPlaceholders.push(id);
      return asset;
    }
    return {...asset, dataUrl: known.dataUrl};
  });
  return {pkg: {...pkg, assets}, unknownPlaceholders};
};

const isPlainObject = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null && !Array.isArray(value)
);

/** Minimum structure the validation and the preview rely on; returns the first problem found, else undefined. */
export const findPackageShapeProblem = (value: unknown): string | undefined => {
  if (!isPlainObject(value)) return 'package';
  if (value.assets !== undefined && (!Array.isArray(value.assets) || value.assets.some((asset) => !isPlainObject(asset)))) return 'assets';
  const component = value.component;
  if (!isPlainObject(component)) return 'component';
  if (typeof component.id !== 'string') return 'component.id';
  if (!isPlainObject(component.display)) return 'component.display';
  if (!isPlainObject(component.geometry)) return 'component.geometry';
  if (!Array.isArray(component.handles) || component.handles.some((handle) => !isPlainObject(handle))) return 'component.handles';
  return undefined;
};

export type SaveWarning = 'noPins' | 'noImage' | 'defaultId' | 'defaultName';

/** Things that are valid for the schema but almost certainly not intended for a finished component. */
export const getSaveWarnings = (pkg: ComponentPackage): SaveWarning[] => {
  const warnings: SaveWarning[] = [];
  const component = pkg.component;
  if (component.handles.length === 0) warnings.push('noPins');
  const image = component.geometry.image;
  const url = image?.url?.trim();
  const hasImage = Boolean(image?.assetId) || (Boolean(url) && url !== DEFAULT_IMAGE_URL);
  if (!hasImage && !component.geometry.noBackgroundImage) warnings.push('noImage');
  if (component.id.trim() === DEFAULT_COMPONENT_ID) warnings.push('defaultId');
  const name = component.display.name;
  const nameText = typeof name === 'string' ? name : (name?.default ?? '');
  if (nameText.trim() === DEFAULT_COMPONENT_NAME) warnings.push('defaultName');
  return warnings;
};

/** Readable ID for an uploaded image: file name without extension, made unique among the assets. */
export const createAssetId = (fileName: string | undefined, existingIds: string[], prefix: string): string => {
  const base = (fileName ?? '')
    .replace(/\.[^.]*$/, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || prefix;
  if (!existingIds.includes(base)) return base;
  let counter = 2;
  while (existingIds.includes(`${base}-${counter}`)) counter += 1;
  return `${base}-${counter}`;
};

/** ID of a copy of a built-in component, free among the given IDs. */
export const createCopyId = (id: string, existingIds: string[]): string => {
  const taken = new Set(existingIds);
  let candidate = `${id}_copy`;
  let counter = 2;
  while (taken.has(candidate)) {
    candidate = `${id}_copy${counter}`;
    counter += 1;
  }
  return candidate;
};

/**
 * Readable form of a validation path: `component.handles[0].width` becomes `Pin 1 › width`.
 * `labels` provides the words for the parts (translated by the caller).
 */
export const describeValidationPath = (
  path: string,
  labels: {handle: string; field: string; connection: string; simulationElement: string; simulationPort: string; asset: string; component: string},
): string => {
  const trimmed = path.replace(/^component\./, '');
  const parts = trimmed.split('.');
  const out: string[] = [];
  for (const part of parts) {
    const match = /^(\w+)\[(\d+)\]$/.exec(part);
    if (match) {
      const index = Number(match[2]) + 1;
      const word = ({
        handles: labels.handle,
        fields: labels.field,
        internalConnections: labels.connection,
        elements: labels.simulationElement,
        ports: labels.simulationPort,
        assets: labels.asset,
      } as Record<string, string | undefined>)[match[1]];
      out.push(word ? `${word} ${index}` : part);
    } else {
      out.push(part);
    }
  }
  if (out.length === 0 || (out.length === 1 && out[0] === 'component')) return labels.component;
  return out.join(' › ');
};
