import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import AdmZip from 'adm-zip';
import { TouchChatProcessor } from '../src/processors/touchchatProcessor';

describe('TouchChatProcessor embedded images', () => {
  it('loads embedded Images.c4s symbols onto buttons and pages', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'touchchat-images-test-'));
    const cePath = path.join(tempDir, 'images.ce');
    const vocabPath = path.join(tempDir, 'images.c4v');
    const imagesPath = path.join(tempDir, 'Images.c4s');

    try {
      const vocab = new Database(vocabPath);
      try {
        vocab.exec(`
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
        `);
      } finally {
        vocab.close();
      }

      const images = new Database(imagesPath);
      try {
        images.exec(`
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
        images
          .prepare(
            'INSERT INTO symbols (rid, compressed, type, width, height, data) VALUES (?, ?, ?, ?, ?, ?)'
          )
          .run(
            '{SYM_RID}',
            0,
            2,
            10,
            10,
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
          );
      } finally {
        images.close();
      }

      const zip = new AdmZip();
      zip.addFile('__MACOSX/._images.c4v', Buffer.from('not a sqlite database'));
      zip.addFile('__MACOSX/._Images.c4s', Buffer.from('not a sqlite database'));
      zip.addLocalFile(vocabPath, '', 'images.c4v');
      zip.addLocalFile(imagesPath, '', 'Images.c4s');
      zip.writeZip(cePath);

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
});
