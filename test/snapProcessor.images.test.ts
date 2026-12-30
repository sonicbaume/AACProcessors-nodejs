import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { SnapProcessor } from '../src/processors/snapProcessor';

const SNAP_SCHEMA = `
  CREATE TABLE Page (
    Id INTEGER PRIMARY KEY,
    UniqueId TEXT UNIQUE,
    Title TEXT,
    Name TEXT,
    PageType INTEGER,
    Language TEXT,
    BackgroundColor INTEGER,
    GridDimension TEXT,
    LibrarySymbolId INTEGER,
    PageSetImageId INTEGER
  );
  CREATE TABLE PageLayout (
    Id INTEGER PRIMARY KEY,
    PageLayoutSetting TEXT,
    PageId INTEGER
  );
  CREATE TABLE ElementReference (
    Id INTEGER PRIMARY KEY,
    PageId INTEGER
  );
  CREATE TABLE ElementPlacement (
    Id INTEGER PRIMARY KEY,
    GridPosition TEXT,
    Visible INTEGER,
    ElementReferenceId INTEGER,
    PageLayoutId INTEGER,
    GridSpan TEXT
  );
  CREATE TABLE Button (
    Id INTEGER PRIMARY KEY,
    Label TEXT,
    Message TEXT,
    LibrarySymbolId INTEGER,
    PageSetImageId INTEGER,
    ElementReferenceId INTEGER,
    NavigatePageId INTEGER,
    ContentType INTEGER,
    SerializedContentTypeHandler TEXT
  );
  CREATE TABLE PageSetData (
    Id INTEGER PRIMARY KEY,
    Identifier TEXT UNIQUE,
    Data BLOB,
    RefCount INTEGER
  );
  CREATE TABLE PageSetProperties (
    Id INTEGER PRIMARY KEY,
    Name TEXT,
    Description TEXT,
    Author TEXT,
    Locale TEXT,
    DefaultHomePageUniqueId TEXT,
    DefaultKeyboardPageUniqueId TEXT,
    DashboardUniqueId TEXT,
    ToolBarUniqueId TEXT,
    GridDimension TEXT
  );
`;

const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lzV2AAAAAElFTkSuQmCC',
  'base64'
);

function createSnapDb(dbPath: string, inserts: string): void {
  const db = new Database(dbPath);
  try {
    db.exec(SNAP_SCHEMA);
    db.exec(inserts);
  } finally {
    db.close();
  }
}

describe('SnapProcessor grid sizing and images', () => {
  it('uses PageLayout dimensions and loads embedded images onto buttons and pages', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'snap-images-test-'));
    const dbPath = path.join(tempDir, 'grid.spb');
    try {
      const db = new Database(dbPath);
      db.exec(SNAP_SCHEMA);
      db.prepare(
        'INSERT INTO PageSetProperties (Id, Name, Locale, DefaultHomePageUniqueId, GridDimension) VALUES (1, ?, ?, ?, ?)'
      ).run('Test', 'en_US', 'page-home', '4,3');
      db.prepare(
        'INSERT INTO Page (Id, UniqueId, Title, PageType, GridDimension) VALUES (1, ?, ?, 1, ?)'
      ).run('page-home', 'Home', '4,3');
      db.prepare('INSERT INTO PageLayout (Id, PageLayoutSetting, PageId) VALUES (1, ?, 1)').run(
        '4,3,False,0'
      );
      db.prepare(
        'INSERT INTO PageSetData (Id, Identifier, Data, RefCount) VALUES (1, ?, ?, 1)'
      ).run('IMG:test=', PNG_BYTES);
      db.prepare('INSERT INTO ElementReference (Id, PageId) VALUES (1, 1)').run();
      db.prepare(
        'INSERT INTO Button (Id, Label, Message, LibrarySymbolId, PageSetImageId, ElementReferenceId, ContentType) VALUES (1, ?, ?, 0, 1, 1, 6)'
      ).run('Apple', 'Apple');
      db.prepare(
        'INSERT INTO ElementPlacement (Id, GridPosition, Visible, ElementReferenceId, PageLayoutId, GridSpan) VALUES (1, ?, 1, 1, 1, ?)'
      ).run('3,1', '1,2');
      db.close();

      const processor = new SnapProcessor(null);
      const tree = await processor.loadIntoTree(dbPath);
      const page = tree.getPage('page-home');
      expect(page).toBeDefined();
      expect(page?.grid).toHaveLength(3);
      expect(page?.grid[0]).toHaveLength(4);
      expect(page?.grid[2][3]?.label).toBe('Apple');
      expect(page?.grid[1][3]?.label).toBe('Apple');

      const button = page?.buttons[0];
      expect(button?.x).toBe(3);
      expect(button?.y).toBe(1);
      expect(button?.rowSpan).toBe(2);
      expect(button?.image).toMatch(/^data:image\/png;base64,/);
      expect(button?.parameters?.image_id).toBe('IMG:test=');
      expect(page?.images).toHaveLength(1);
      expect(page?.images?.[0]).toMatchObject({
        id: 'IMG:test=',
        content_type: 'image/png',
        width: 1,
        height: 1,
        data: button?.image,
      });
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('resolves referenced LibrarySymbolId images via a symbol resolver', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'snap-images-ref-test-'));
    const dbPath = path.join(tempDir, 'ref.spb');
    try {
      createSnapDb(
        dbPath,
        `
        INSERT INTO PageSetProperties (Id, Name, Locale, DefaultHomePageUniqueId) VALUES (1, 'Refs', 'en_US', 'page-home');
        INSERT INTO Page (Id, UniqueId, Title, PageType, GridDimension) VALUES (1, 'page-home', 'Home', 1, '2,2');
        INSERT INTO PageLayout (Id, PageLayoutSetting, PageId) VALUES (1, '2,2,False,0', 1);
        INSERT INTO ElementReference (Id, PageId) VALUES (1, 1);
        INSERT INTO Button (Id, Label, Message, LibrarySymbolId, PageSetImageId, ElementReferenceId, ContentType)
          VALUES (1, 'Apple', 'Apple', 12345, 0, 1, 6);
        INSERT INTO ElementPlacement (Id, GridPosition, Visible, ElementReferenceId, PageLayoutId, GridSpan)
          VALUES (1, '0,0', 1, 1, 1, '1,1');
        `
      );

      const resolver = {
        resolveSymbol: jest.fn(async () => `data:image/png;base64,${PNG_BYTES.toString('base64')}`),
      };
      const processor = new SnapProcessor(resolver);
      const tree = await processor.loadIntoTree(dbPath);
      const page = tree.getPage('page-home');
      const button = page?.buttons[0];

      expect(resolver.resolveSymbol).toHaveBeenCalledWith('12345', expect.anything());
      expect(button?.image).toMatch(/^data:image\/png;base64,/);
      expect(button?.parameters?.image_id).toBe('SYM:12345');
      expect(page?.images?.[0]).toMatchObject({
        id: 'SYM:12345',
        content_type: 'image/png',
      });
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
