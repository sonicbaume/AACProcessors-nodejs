import { coerceToUint8Array, FileAdapter } from '../../utils/io';
import { buildImageAsset, ImageAsset } from '../../utils/image';
import {
  closeSqliteDatabase,
  openSqliteDatabase,
  sqliteAll,
  SqliteAdapter,
} from '../../utils/sqlite';
import { ZipAdapter } from '../../utils/zip';

export type TouchChatSymbolImage = ImageAsset;

export interface TouchChatImageRow {
  rid: string;
  compressed?: number | null;
  width?: number | null;
  height?: number | null;
  data?: Uint8Array | Buffer | null;
}

export function loadTouchChatSymbolImages(
  imageRows: TouchChatImageRow[],
  allowedRids?: Set<string>
): Map<string, TouchChatSymbolImage> {
  const images = new Map<string, TouchChatSymbolImage>();

  for (const row of imageRows) {
    if (!row.rid || !row.data) continue;
    const normalizedRid = row.rid.trim().toLowerCase();
    if (allowedRids && !allowedRids.has(normalizedRid)) continue;
    // Compressed TouchChat symbol blobs (compressed != 0) are not supported yet.
    if (row.compressed) continue;
    const bytes = coerceToUint8Array(row.data);
    if (!bytes) continue;
    const image = buildImageAsset(row.rid, bytes, {
      width: row.width ?? undefined,
      height: row.height ?? undefined,
    });
    if (!image) continue;
    images.set(normalizedRid, image);
  }

  return images;
}

export function getTouchChatSymbolImage(
  images: Map<string, TouchChatSymbolImage>,
  rid: string | undefined
): TouchChatSymbolImage | undefined {
  if (!rid) return undefined;
  return images.get(rid.trim().toLowerCase());
}

/**
 * Load embedded TouchChat symbol images from an archive's Images.c4s database.
 * Missing/invalid archives are handled gracefully by returning an empty map.
 */
export async function loadTouchChatEmbeddedImages(params: {
  zip: ZipAdapter;
  zipFiles: string[];
  symbolLinkRids: Map<number, string>;
  fileAdapter: FileAdapter;
  sqliteAdapter: SqliteAdapter;
}): Promise<Map<string, TouchChatSymbolImage>> {
  const { zip, zipFiles, symbolLinkRids, fileAdapter, sqliteAdapter } = params;
  const symbolImages = new Map<string, TouchChatSymbolImage>();
  const referencedRids = new Set(
    Array.from(symbolLinkRids.values())
      .map((rid) => rid.trim().toLowerCase())
      .filter((rid) => rid.length > 0)
  );
  const imagesEntry =
    zipFiles.find(
      (name) => (name.replace(/\\/g, '/').split('/').pop() ?? '').toLowerCase() === 'images.c4s'
    ) ?? zipFiles.find((name) => name.toLowerCase().endsWith('.c4s'));
  if (!imagesEntry || referencedRids.size === 0) return symbolImages;

  let imagesOpenResult = null;
  try {
    const imagesBuffer = await zip.readFile(imagesEntry);
    imagesOpenResult = await openSqliteDatabase(imagesBuffer, {
      readonly: true,
      fileAdapter,
      sqliteAdapter,
    });
    const referencedList = Array.from(referencedRids);
    const imageRows: TouchChatImageRow[] = [];
    const CHUNK_SIZE = 500;
    for (let i = 0; i < referencedList.length; i += CHUNK_SIZE) {
      const chunk = referencedList.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const rows = await sqliteAll<TouchChatImageRow>(
        imagesOpenResult.db,
        `SELECT rid, compressed, width, height, data FROM symbols WHERE lower(trim(rid)) IN (${placeholders})`,
        ...chunk
      );
      imageRows.push(...rows);
    }
    for (const [rid, image] of loadTouchChatSymbolImages(imageRows, referencedRids)) {
      symbolImages.set(rid, image);
    }
  } catch (_e) {
    // Ignore missing or invalid image database and continue loading structure
  } finally {
    if (imagesOpenResult) {
      await closeSqliteDatabase(imagesOpenResult);
    }
  }
  return symbolImages;
}
