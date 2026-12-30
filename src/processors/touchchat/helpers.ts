import { AACTree } from '../../core/treeStructure';

export function isTouchChatZipMetadataEntry(name: string): boolean {
  const normalized = name.replace(/\\/g, '/');
  const basename = normalized.split('/').pop() ?? normalized;
  return (
    normalized === '__MACOSX' ||
    normalized.startsWith('__MACOSX/') ||
    normalized.includes('/__MACOSX/') ||
    basename.startsWith('._')
  );
}

// Minimal TouchChat helpers to align with processors/<engine>/helpers pattern
// NOTE: TouchChat buttons populate resolvedImageEntry with the embedded image RID
// from Images.c4s when available.

/**
 * Build a map of button IDs to resolved image entry strings for a page.
 * Returns an empty map when no images are present.
 */
export function getPageTokenImageMap(tree: AACTree, pageId: string): Map<string, string> {
  const map = new Map<string, string>();
  const page = tree.getPage(pageId);
  if (!page) return map;
  for (const btn of page.buttons) {
    if (btn.resolvedImageEntry) map.set(btn.id, String(btn.resolvedImageEntry));
  }
  return map;
}

/**
 * Collect all referenced image entries/identifiers across the tree.
 */
export function getAllowedImageEntries(tree: AACTree): Set<string> {
  const out = new Set<string>();
  for (const page of Object.values(tree.pages)) {
    for (const button of page.buttons) {
      if (button.resolvedImageEntry) out.add(String(button.resolvedImageEntry));
    }
  }
  return out;
}

/**
 * Read a binary asset from a .ce file.
 * Embedded symbols are exposed via button.image and page.images; this helper remains
 * a placeholder for API symmetry with other processors.
 */
export function openImage(_ceFile: string | Buffer, _entryPath: string): Buffer | null {
  return null;
}
