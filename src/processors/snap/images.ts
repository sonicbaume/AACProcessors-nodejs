import {
  coerceToUint8Array,
  encodeBase64,
  encodeText,
  toUint8Array,
  FileAdapter,
} from '../../utils/io';
import { detectImageType, readImageDimensions } from '../../utils/image';

export interface SnapImageAsset {
  id: string;
  dataUrl: string;
  contentType: string;
  extension: string;
  width?: number;
  height?: number;
}

export function buildSnapSvgAsset(id: string, markup: string): SnapImageAsset | null {
  const trimmed = markup.trim();
  if (!trimmed.startsWith('<svg') && !(trimmed.startsWith('<?xml') && trimmed.includes('<svg'))) {
    return null;
  }
  const bytes = encodeText(trimmed);
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return {
    id,
    dataUrl: `data:image/svg+xml;base64,${encodeBase64(data)}`,
    contentType: 'image/svg+xml',
    extension: 'svg',
  };
}

export function buildSnapImageAsset(id: string, data: Uint8Array): SnapImageAsset | null {
  const detected = detectImageType(data);
  if (!detected) return null;
  const dimensions = readImageDimensions(data, detected.contentType);
  return {
    id,
    dataUrl: `data:${detected.contentType};base64,${encodeBase64(data)}`,
    contentType: detected.contentType,
    extension: detected.extension,
    ...dimensions,
  };
}

export function parseSnapImageDataUrl(id: string, value: string): SnapImageAsset | null {
  const trimmed = value.trim();
  const match = /^data:(image\/[^;,]+)((?:;[^,]*)?),(.*)$/is.exec(trimmed);
  if (!match) return buildSnapSvgAsset(id, trimmed);
  const contentType = match[1].toLowerCase();
  const meta = match[2] || '';
  const payload = match[3] || '';
  const isBase64 = /;base64/i.test(meta);
  let bytes: Uint8Array | null = null;
  if (isBase64) {
    try {
      if (typeof Buffer !== 'undefined') {
        bytes = new Uint8Array(Buffer.from(payload, 'base64'));
      } else {
        const binary = atob(payload);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      }
    } catch {
      bytes = null;
    }
  } else {
    const encoded = encodeText(decodeURIComponent(payload));
    bytes = encoded instanceof Uint8Array ? encoded : new Uint8Array(encoded);
  }
  const detected = bytes ? detectImageType(bytes) : null;
  const dimensions =
    bytes && detected?.contentType === contentType ? readImageDimensions(bytes, contentType) : {};
  return {
    id,
    dataUrl: trimmed,
    contentType: detected?.contentType || contentType,
    extension: detected?.extension || contentType.split('/')[1]?.replace(/\+xml$/, '') || 'img',
    ...dimensions,
  };
}

/**
 * Coerce an external resolver result into a Snap image asset without performing
 * any downloading. Supports data URLs, SVG markup, raw bytes, or local file paths.
 */
export async function coerceSnapImageAsset(
  id: string,
  value: unknown,
  fileAdapter?: FileAdapter
): Promise<SnapImageAsset | null> {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^data:image\//i.test(trimmed)) return parseSnapImageDataUrl(id, trimmed);
    if (trimmed.startsWith('<svg') || (trimmed.startsWith('<?xml') && trimmed.includes('<svg'))) {
      return buildSnapSvgAsset(id, trimmed);
    }
    const bytes = coerceToUint8Array(trimmed);
    const asset = bytes ? buildSnapImageAsset(id, bytes) : null;
    if (asset) return asset;
    if (fileAdapter) {
      try {
        const fileBytes = await fileAdapter.readBinaryFromInput(trimmed);
        return buildSnapImageAsset(id, toUint8Array(fileBytes));
      } catch {
        return null;
      }
    }
    return null;
  }
  const bytes = coerceToUint8Array(value);
  if (bytes) return buildSnapImageAsset(id, bytes);
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of ['dataUrl', 'image', 'data', 'buffer', 'bytes', 'content']) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        const nested = await coerceSnapImageAsset(id, obj[key], fileAdapter);
        if (nested) return nested;
      }
    }
  }
  return null;
}
