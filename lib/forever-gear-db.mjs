/**
 * Last-seen Forever gear per guild character, plus upgrades found on later pulls.
 * The first snapshot is a baseline: nothing is recorded as new until a later pull
 * contains an item id that was not already saved.
 */

import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DB_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "forever-gear.sqlite");

/** @type {Database.Database | null} */
let dbInstance = null;

function openDb() {
  if (dbInstance) return dbInstance;
  mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS gear_slot (
      slug TEXT NOT NULL,
      slot TEXT NOT NULL,
      item_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      quality TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT '',
      icon_proxy TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (slug, slot)
    );

    CREATE TABLE IF NOT EXISTS gear_gain (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL,
      slot TEXT NOT NULL,
      item_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      quality TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT '',
      icon_proxy TEXT NOT NULL DEFAULT '',
      obtained_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_gear_gain_slug
      ON gear_gain(slug, obtained_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS bis_cache (
      spec_key TEXT PRIMARY KEY,
      fetched_at INTEGER NOT NULL,
      source_url TEXT NOT NULL,
      rows_json TEXT NOT NULL
    );
  `);
  dbInstance = db;
  return db;
}

function gainRow(row) {
  return {
    itemId: Number(row.item_id) || 0,
    name: String(row.name || ""),
    slot: String(row.slot || ""),
    quality: String(row.quality || ""),
    icon: String(row.icon || ""),
    iconProxy: String(row.icon_proxy || ""),
    obtainedAt: Number(row.obtained_at) || 0,
  };
}

/**
 * Compare this pull with the saved loadout. New item ids become gains.
 * @param {string} slug
 * @param {Array<object>} items
 * @returns {Array<object>} the 5 most recent gains, newest first
 */
export function recordForeverGearSnapshot(slug, items) {
  const nameSlug = String(slug || "").trim().toLowerCase();
  const list = (Array.isArray(items) ? items : []).filter((item) => item && Number(item.itemId) > 0 && item.slot);
  if (!nameSlug || !list.length) return recentForeverGear(nameSlug);
  const db = openDb();
  const now = Date.now();
  const insertGain = db.prepare(`
    INSERT INTO gear_gain (slug, slot, item_id, name, quality, icon, icon_proxy, obtained_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertSlot = db.prepare(`
    INSERT INTO gear_slot (slug, slot, item_id, name, quality, icon, icon_proxy, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    const prev = db.prepare(`SELECT item_id FROM gear_slot WHERE slug = ?`).all(nameSlug);
    const prevIds = new Set(prev.map((row) => Number(row.item_id)));
    const baseline = prev.length === 0;
    const seen = new Set();
    if (!baseline) {
      for (const item of list) {
        const itemId = Number(item.itemId);
        if (prevIds.has(itemId) || seen.has(itemId)) continue;
        seen.add(itemId);
        insertGain.run(
          nameSlug,
          String(item.slot),
          itemId,
          String(item.name || ""),
          String(item.quality || ""),
          String(item.icon || ""),
          String(item.iconProxy || ""),
          now
        );
      }
    }
    db.prepare(`DELETE FROM gear_slot WHERE slug = ?`).run(nameSlug);
    for (const item of list) {
      insertSlot.run(
        nameSlug,
        String(item.slot),
        Number(item.itemId),
        String(item.name || ""),
        String(item.quality || ""),
        String(item.icon || ""),
        String(item.iconProxy || ""),
        now
      );
    }
  });
  tx();
  return recentForeverGear(nameSlug);
}

export function readForeverGearSnapshot(slug) {
  const nameSlug = String(slug || "").trim().toLowerCase();
  if (!nameSlug) return [];
  return openDb()
    .prepare(`SELECT item_id, name, slot, quality FROM gear_slot WHERE slug = ?`)
    .all(nameSlug)
    .map((row) => ({
      itemId: Number(row.item_id) || 0,
      name: String(row.name || ""),
      slot: String(row.slot || ""),
      quality: String(row.quality || ""),
    }));
}

/** Distinct character slugs that have at least one saved gear slot. */
export function listForeverGearSlugs() {
  return openDb()
    .prepare(`SELECT DISTINCT slug FROM gear_slot ORDER BY slug`)
    .all()
    .map((row) => String(row.slug || ""))
    .filter(Boolean);
}

/** All cached BiS/Pre-BiS lists keyed by spec_key (e.g. warrior:arms). */
export function listForeverBisCaches() {
  return openDb()
    .prepare(`SELECT spec_key, rows_json FROM bis_cache`)
    .all()
    .map((row) => {
      let rows = [];
      try {
        const parsed = JSON.parse(String(row.rows_json || "[]"));
        rows = Array.isArray(parsed) ? parsed : [];
      } catch {
        rows = [];
      }
      return { specKey: String(row.spec_key || ""), rows };
    })
    .filter((entry) => entry.specKey && entry.rows.length);
}

export function recentForeverGear(slug, limit = 5) {
  const nameSlug = String(slug || "").trim().toLowerCase();
  if (!nameSlug) return [];
  const rows = openDb()
    .prepare(
      `SELECT item_id, name, slot, quality, icon, icon_proxy, obtained_at
       FROM gear_gain WHERE slug = ? ORDER BY obtained_at DESC, id DESC LIMIT ?`
    )
    .all(nameSlug, Math.max(1, Math.min(20, Number(limit) || 5)));
  return rows.map(gainRow);
}

export function readForeverBisCache(specKey) {
  const key = String(specKey || "").trim();
  if (!key) return null;
  const row = openDb().prepare(`SELECT fetched_at, source_url, rows_json FROM bis_cache WHERE spec_key = ?`).get(key);
  if (!row) return null;
  let rows = [];
  try {
    const parsed = JSON.parse(String(row.rows_json || "[]"));
    rows = Array.isArray(parsed) ? parsed : [];
  } catch {
    rows = [];
  }
  return {
    fetchedAt: Number(row.fetched_at) || 0,
    sourceUrl: String(row.source_url || ""),
    rows,
  };
}

export function writeForeverBisCache(specKey, sourceUrl, rows) {
  const key = String(specKey || "").trim();
  if (!key) return;
  openDb()
    .prepare(
      `INSERT INTO bis_cache (spec_key, fetched_at, source_url, rows_json)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(spec_key) DO UPDATE SET
         fetched_at = excluded.fetched_at,
         source_url = excluded.source_url,
         rows_json = excluded.rows_json`
    )
    .run(key, Date.now(), String(sourceUrl || ""), JSON.stringify(Array.isArray(rows) ? rows : []));
}
