import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import AdmZip from 'adm-zip';
import { TouchChatProcessor } from '../src/processors/touchchatProcessor';

const VOCAB_SCHEMA = `
  CREATE TABLE resources (
    id INTEGER PRIMARY KEY,
    rid TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    type INTEGER NOT NULL
  );
  CREATE TABLE pages (
    id INTEGER PRIMARY KEY,
    resource_id INTEGER,
    name TEXT,
    page_style_id INTEGER,
    button_style_id INTEGER
  );
  CREATE TABLE buttons (
    id INTEGER PRIMARY KEY,
    resource_id INTEGER,
    label TEXT,
    message TEXT,
    symbol_link_id INTEGER,
    visible INTEGER,
    button_style_id INTEGER
  );
  CREATE TABLE symbol_links (
    id INTEGER PRIMARY KEY,
    rid TEXT NOT NULL,
    feature INTEGER NOT NULL
  );
  CREATE TABLE button_styles (
    id INTEGER PRIMARY KEY,
    body_color INTEGER,
    border_color INTEGER,
    border_width INTEGER,
    font_color INTEGER,
    font_height INTEGER,
    font_name TEXT,
    font_bold INTEGER,
    font_italic INTEGER,
    font_underline INTEGER,
    transparent INTEGER,
    label_on_top INTEGER
  );
  CREATE TABLE page_styles (id INTEGER PRIMARY KEY, bg_color INTEGER);
  CREATE TABLE button_boxes (
    id INTEGER PRIMARY KEY,
    resource_id INTEGER,
    layout_x INTEGER DEFAULT 10,
    layout_y INTEGER DEFAULT 6
  );
  CREATE TABLE button_box_cells (
    id INTEGER PRIMARY KEY,
    button_box_id INTEGER,
    resource_id INTEGER,
    location INTEGER,
    span_x INTEGER,
    span_y INTEGER,
    button_style_id INTEGER,
    label TEXT,
    message TEXT,
    box_id INTEGER
  );
  CREATE TABLE button_box_instances (
    id INTEGER PRIMARY KEY,
    page_id INTEGER,
    button_box_id INTEGER,
    position_x INTEGER DEFAULT 0,
    position_y INTEGER DEFAULT 0,
    size_x INTEGER DEFAULT 1,
    size_y INTEGER DEFAULT 1
  );
`;

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'touchchat-images-test-'));
}

function createVocabDb(dbPath: string, insertSql: string): void {
  const db = new Database(dbPath);
  try {
    db.exec(VOCAB_SCHEMA);
    db.exec(insertSql);
  } finally {
    db.close();
  }
}

function createImagesDb(
  dbPath: string,
  rows: Array<{ rid: string; compressed?: number; width?: number; height?: number; data: Buffer }>
): void {
  const db = new Database(dbPath);
  try {
    db.exec(`
      CREATE TABLE symbols (
        id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
        rid TEXT UNIQUE NOT NULL,
        compressed INTEGER NOT NULL,
        type INTEGER NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        data BLOB NOT NULL
      );
    `);
    const insert = db.prepare(
      'INSERT INTO symbols (rid, compressed, type, width, height, data) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const row of rows) {
      insert.run(row.rid, row.compressed ?? 0, 2, row.width ?? 10, row.height ?? 10, row.data);
    }
  } finally {
    db.close();
  }
}

function buildCeArchive(
  cePath: string,
  vocabPath: string,
  imagesPath?: string,
  prefixEntries: Array<{ name: string; data: Buffer }> = []
): void {
  const zip = new AdmZip();
  for (const entry of prefixEntries) {
    zip.addFile(entry.name, entry.data);
  }
  zip.addLocalFile(vocabPath, '', 'images.c4v');
  if (imagesPath) {
    zip.addLocalFile(imagesPath, '', 'Images.c4s');
  }
  zip.writeZip(cePath);
}

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

describe('TouchChatProcessor embedded images', () => {
  it('loads embedded Images.c4s symbols onto buttons and pages', async () => {
    const tempDir = createTempDir();
    const cePath = path.join(tempDir, 'images.ce');
    const vocabPath = path.join(tempDir, 'images.c4v');
    const imagesPath = path.join(tempDir, 'Images.c4s');

    try {
      createVocabDb(
        vocabPath,
        `
        INSERT INTO resources (id, rid, name, type) VALUES (1, '{PAGE_RID}', 'Home', 7);
        INSERT INTO resources (id, rid, name, type) VALUES (2, '{BUTTON_RID}', 'Apple', 4);
        INSERT INTO resources (id, rid, name, type) VALUES (3, '{BOX_RID}', 'Box', 4);
        INSERT INTO pages (id, resource_id, name, page_style_id, button_style_id)
          VALUES (1, 1, 'Home', 1, 1);
        INSERT INTO button_styles (id, body_color) VALUES (1, 30960);
        INSERT INTO page_styles (id) VALUES (1);
        INSERT INTO symbol_links (id, rid, feature) VALUES (1, '{sym_rid}', 145);
        INSERT INTO buttons (id, resource_id, label, message, symbol_link_id, visible, button_style_id)
          VALUES (1, 2, 'Apple', 'Apple', 1, 1, 1);
        INSERT INTO button_boxes (id, resource_id, layout_x, layout_y) VALUES (1, 3, 4, 2);
        INSERT INTO button_box_cells (
          id, button_box_id, resource_id, location, span_x, span_y, button_style_id, label, message
        ) VALUES (1, 1, 2, 0, 1, 1, 1, 'Apple', 'Apple');
        INSERT INTO button_box_instances (
          id, page_id, button_box_id, position_x, position_y, size_x, size_y
        ) VALUES (1, 1, 1, 5000, 5000, 10000, 10000);
        `
      );
      createImagesDb(imagesPath, [{ rid: '{SYM_RID}', data: PNG_BYTES }]);
      buildCeArchive(cePath, vocabPath, imagesPath, [
        { name: '__MACOSX/._images.c4v', data: Buffer.from('not a sqlite database') },
        { name: '__MACOSX/._Images.c4s', data: Buffer.from('not a sqlite database') },
      ]);

      const processor = new TouchChatProcessor();
      const tree = await processor.loadIntoTree(cePath);
      const page = Object.values(tree.pages)[0];
      const button = page.buttons.find((candidate) => candidate.label === 'Apple');

      expect(button).toBeDefined();
      expect(button?.style?.backgroundColor).toBe('#f07800');
      expect(button?.x).toBe(2);
      expect(button?.y).toBe(1);
      expect(page.grid).toHaveLength(3);
      expect(page.grid[0]).toHaveLength(6);
      expect(button?.image).toMatch(/^data:image\/png;base64,/);
      expect(button?.parameters?.image_id).toBe('{SYM_RID}');
      expect(page.images).toHaveLength(1);
      expect(page.images?.[0]).toMatchObject({
        id: '{SYM_RID}',
        content_type: 'image/png',
        width: 10,
        height: 10,
        data: button?.image,
      });
      expect(page.images?.[0].url).toBeUndefined();

      const roundTripPath = path.join(tempDir, 'roundtrip.ce');
      await processor.saveFromTree(tree, roundTripPath);
      const reloaded = await new TouchChatProcessor().loadIntoTree(roundTripPath);
      const reloadedButton = Object.values(reloaded.pages)
        .flatMap((reloadedPage) => reloadedPage.buttons)
        .find((candidate) => candidate.label === 'Apple');
      expect(reloadedButton?.style?.backgroundColor).toBe('#f07800');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('falls back cleanly when Images.c4s is missing or invalid', async () => {
    for (const imagesMode of ['missing', 'invalid'] as const) {
      const tempDir = createTempDir();
      const cePath = path.join(tempDir, `${imagesMode}.ce`);
      const vocabPath = path.join(tempDir, 'images.c4v');
      const imagesPath = path.join(tempDir, 'Images.c4s');

      try {
        createVocabDb(
          vocabPath,
          `
          INSERT INTO resources (id, rid, name, type) VALUES (1, '{PAGE_RID}', 'Home', 7);
          INSERT INTO resources (id, rid, name, type) VALUES (2, '{BUTTON_RID}', 'Apple', 4);
          INSERT INTO resources (id, rid, name, type) VALUES (3, '{BOX_RID}', 'Box', 4);
          INSERT INTO pages (id, resource_id, name, page_style_id, button_style_id)
            VALUES (1, 1, 'Home', 1, 1);
          INSERT INTO button_styles (id) VALUES (1);
          INSERT INTO page_styles (id) VALUES (1);
          INSERT INTO symbol_links (id, rid, feature) VALUES (1, '{SYM_RID}', 145);
          INSERT INTO buttons (id, resource_id, label, message, symbol_link_id, visible, button_style_id)
            VALUES (1, 2, 'Apple', 'Apple', 1, 1, 1);
          INSERT INTO button_boxes (id, resource_id, layout_x, layout_y) VALUES (1, 3, 4, 2);
          INSERT INTO button_box_cells (
            id, button_box_id, resource_id, location, span_x, span_y, button_style_id, label, message
          ) VALUES (1, 1, 2, 0, 1, 1, 1, 'Apple', 'Apple');
          INSERT INTO button_box_instances (
            id, page_id, button_box_id, position_x, position_y, size_x, size_y
          ) VALUES (1, 1, 1, 0, 0, 10000, 10000);
          `
        );

        let imagesArg: string | undefined;
        if (imagesMode === 'invalid') {
          fs.writeFileSync(imagesPath, 'not a sqlite database');
          imagesArg = imagesPath;
        }
        buildCeArchive(cePath, vocabPath, imagesArg);

        const tree = await new TouchChatProcessor().loadIntoTree(cePath);
        const page = Object.values(tree.pages)[0];
        const button = page.buttons.find((candidate) => candidate.label === 'Apple');

        expect(button).toBeDefined();
        expect(button?.image).toBeUndefined();
        expect(page.images).toBeUndefined();
        expect(page.grid).toHaveLength(2);
        expect(page.grid[0]).toHaveLength(4);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    }
  });

  it('handles multiple boxes, >10 columns, button spans, and internal-unit offsets', async () => {
    const tempDir = createTempDir();
    const cePath = path.join(tempDir, 'multi-box.ce');
    const vocabPath = path.join(tempDir, 'images.c4v');

    try {
      createVocabDb(
        vocabPath,
        `
        INSERT INTO resources (id, rid, name, type) VALUES (1, '{PAGE_RID}', 'Home', 7);
        INSERT INTO resources (id, rid, name, type) VALUES (2, '{BUTTON_A_RID}', 'A', 4);
        INSERT INTO resources (id, rid, name, type) VALUES (3, '{BOX_A_RID}', 'BoxA', 4);
        INSERT INTO resources (id, rid, name, type) VALUES (4, '{BUTTON_B_RID}', 'B', 4);
        INSERT INTO resources (id, rid, name, type) VALUES (5, '{BOX_B_RID}', 'BoxB', 4);
        INSERT INTO pages (id, resource_id, name, page_style_id, button_style_id)
          VALUES (1, 1, 'Home', 1, 1);
        INSERT INTO button_styles (id) VALUES (1);
        INSERT INTO page_styles (id) VALUES (1);
        INSERT INTO buttons (id, resource_id, label, message, symbol_link_id, visible, button_style_id)
          VALUES (1, 2, 'A', 'A', NULL, 1, 1);
        INSERT INTO buttons (id, resource_id, label, message, symbol_link_id, visible, button_style_id)
          VALUES (2, 4, 'B', 'B', NULL, 1, 1);
        INSERT INTO button_boxes (id, resource_id, layout_x, layout_y) VALUES (1, 3, 12, 3);
        INSERT INTO button_boxes (id, resource_id, layout_x, layout_y) VALUES (2, 5, 4, 2);
        INSERT INTO button_box_cells (
          id, button_box_id, resource_id, location, span_x, span_y, button_style_id, label, message
        ) VALUES (1, 1, 2, 0, 2, 2, 1, 'A', 'A');
        INSERT INTO button_box_cells (
          id, button_box_id, resource_id, location, span_x, span_y, button_style_id, label, message
        ) VALUES (2, 2, 4, 1, 1, 1, 1, 'B', 'B');
        INSERT INTO button_box_instances (
          id, page_id, button_box_id, position_x, position_y, size_x, size_y
        ) VALUES (1, 1, 1, 0, 0, 10000, 10000);
        INSERT INTO button_box_instances (
          id, page_id, button_box_id, position_x, position_y, size_x, size_y
        ) VALUES (2, 1, 2, 5000, 5000, 10000, 10000);
        `
      );
      buildCeArchive(cePath, vocabPath);

      const tree = await new TouchChatProcessor().loadIntoTree(cePath);
      const page = Object.values(tree.pages)[0];
      const buttonA = page.buttons.find((candidate) => candidate.label === 'A');
      const buttonB = page.buttons.find((candidate) => candidate.label === 'B');

      expect(page.grid).toHaveLength(3);
      expect(page.grid[0]).toHaveLength(12);
      expect(page.grid[0][0]?.label).toBe('A');
      expect(page.grid[0][1]?.label).toBe('A');
      expect(page.grid[1][0]?.label).toBe('A');
      expect(page.grid[1][1]?.label).toBe('A');
      expect(page.grid[0][2]).toBeNull();
      expect(page.grid[1][3]?.label).toBe('B');
      expect(buttonA?.x).toBe(0);
      expect(buttonA?.y).toBe(0);
      expect(buttonB?.x).toBe(3);
      expect(buttonB?.y).toBe(1);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
