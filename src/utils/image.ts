import { decodeText, encodeBase64 } from './io';

export interface ImageTypeInfo {
  contentType: string;
  extension: string;
}

export interface ImageAsset {
  id: string;
  dataUrl: string;
  contentType: string;
  extension: string;
  width?: number;
  height?: number;
}

/**
 * Detect common browser-displayable image formats from magic bytes (or SVG markup).
 * Snap's proprietary vector format (D7 CDC6 9A) is intentionally not treated as an image.
 */
export function detectImageType(data: Uint8Array): ImageTypeInfo | null {
  if (!data || data.length < 2) return null;

  if (
    data.length >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  ) {
    return { contentType: 'image/png', extension: 'png' };
  }

  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return { contentType: 'image/jpeg', extension: 'jpg' };
  }

  if (
    data.length >= 6 &&
    data[0] === 0x47 &&
    data[1] === 0x49 &&
    data[2] === 0x46 &&
    data[3] === 0x38
  ) {
    return { contentType: 'image/gif', extension: 'gif' };
  }

  if (
    data.length >= 12 &&
    data[0] === 0x52 &&
    data[1] === 0x49 &&
    data[2] === 0x46 &&
    data[3] === 0x46 &&
    data[8] === 0x57 &&
    data[9] === 0x45 &&
    data[10] === 0x42 &&
    data[11] === 0x50
  ) {
    return { contentType: 'image/webp', extension: 'webp' };
  }

  if (data.length >= 2 && data[0] === 0x42 && data[1] === 0x4d) {
    return { contentType: 'image/bmp', extension: 'bmp' };
  }

  if (
    (data[0] === 0x49 && data[1] === 0x49 && data[2] === 0x2a && data[3] === 0x00) ||
    (data[0] === 0x4d && data[1] === 0x4d && data[2] === 0x00 && data[3] === 0x2a)
  ) {
    return { contentType: 'image/tiff', extension: 'tiff' };
  }

  // SVG is text-based. Inspect a bounded prefix so large blobs remain cheap.
  const prefix = decodeText(data.slice(0, Math.min(data.length, 512))).trimStart();
  if (prefix.startsWith('<svg') || (prefix.startsWith('<?xml') && prefix.includes('<svg'))) {
    return { contentType: 'image/svg+xml', extension: 'svg' };
  }

  return null;
}

function readUint16BE(data: Uint8Array, offset: number): number | undefined {
  if (offset + 1 >= data.length) return undefined;
  return (data[offset] << 8) | data[offset + 1];
}

function readUint16LE(data: Uint8Array, offset: number): number | undefined {
  if (offset + 1 >= data.length) return undefined;
  return data[offset] | (data[offset + 1] << 8);
}

function readUint32BE(data: Uint8Array, offset: number): number | undefined {
  if (offset + 3 >= data.length) return undefined;
  return (
    ((data[offset] << 24) >>> 0) +
    (data[offset + 1] << 16) +
    (data[offset + 2] << 8) +
    data[offset + 3]
  );
}

function readUint32LE(data: Uint8Array, offset: number): number | undefined {
  if (offset + 3 >= data.length) return undefined;
  return (
    data[offset] +
    (data[offset + 1] << 8) +
    (data[offset + 2] << 16) +
    ((data[offset + 3] << 24) >>> 0)
  );
}

export function readImageDimensions(
  data: Uint8Array,
  contentType: string
): { width?: number; height?: number } {
  if (contentType === 'image/png' && data.length >= 24) {
    return { width: readUint32BE(data, 16), height: readUint32BE(data, 20) };
  }
  if (contentType === 'image/gif' && data.length >= 10) {
    return { width: readUint16LE(data, 6), height: readUint16LE(data, 8) };
  }
  if (contentType === 'image/bmp' && data.length >= 26) {
    const width = readUint32LE(data, 18);
    const rawHeight = readUint32LE(data, 22);
    return {
      width,
      height: rawHeight === undefined ? undefined : Math.abs((rawHeight << 16) >> 16),
    };
  }
  if (contentType === 'image/jpeg') {
    let offset = 2;
    while (offset + 9 < data.length) {
      if (data[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = data[offset + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const segmentLength = readUint16BE(data, offset + 2);
      if (!segmentLength || segmentLength < 2) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof) {
        return {
          height: readUint16BE(data, offset + 5),
          width: readUint16BE(data, offset + 7),
        };
      }
      offset += 2 + segmentLength;
    }
  }
  return {};
}

export function buildImageAsset(
  id: string,
  data: Uint8Array,
  dimensions?: { width?: number; height?: number }
): ImageAsset | null {
  const detected = detectImageType(data);
  if (!detected) return null;
  const parsedDimensions = readImageDimensions(data, detected.contentType);
  const width = dimensions?.width ?? parsedDimensions.width;
  const height = dimensions?.height ?? parsedDimensions.height;
  return {
    id,
    dataUrl: `data:${detected.contentType};base64,${encodeBase64(data)}`,
    contentType: detected.contentType,
    extension: detected.extension,
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
  };
}
