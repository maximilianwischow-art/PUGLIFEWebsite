/**
 * Item Need Submissions database (SQLite via better-sqlite3).
 *
 * Stores the current state and full append-only history for:
 *   - Nether Vortex needs per Discord user (`nv_needs_*` tables)
 *   - Heart of Darkness needs per Discord user (`hod_needs_*` tables)
 *   - Phase 2 raid materials (`p2_materials_*` tables)
 *
 * The first time the database is opened it migrates the legacy JSON files
 * (`data/nether-vortex-needs.json`, `data/p2-materials.json`) into the new
 * tables so existing submissions are preserved.
 */

import Database from "better-sqlite3";
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeForeverNameKey } from "./wow-forever-guild.mjs";

const ITEM_NEEDS_DB_DIR = path.dirname(fileURLToPath(import.meta.url));
const FOREVER_LEVEL_MILESTONES_SEED_PATH = path.join(
  ITEM_NEEDS_DB_DIR,
  "..",
  "data",
  "forever-level-milestones-seed.json"
);
const FOREVER_DISCORD_AUTOLINKS_PATH = path.join(
  ITEM_NEEDS_DB_DIR,
  "..",
  "data",
  "forever-discord-autolinks.json"
);

const SCHEMA_VERSION = "6";

/** @type {Database.Database | null} */
let dbInstance = null;
/** @type {string | null} */
let dbPath = null;

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- ============================================================
-- Nether Vortex needs (per Discord user)
-- ============================================================
CREATE TABLE IF NOT EXISTS nv_needs_current (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  needed_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS nv_needs_current_items (
  user_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  item_id INTEGER NOT NULL DEFAULT 0,
  item_name TEXT NOT NULL DEFAULT '',
  profession TEXT NOT NULL DEFAULT '',
  vortex_needed INTEGER NOT NULL DEFAULT 1,
  request_character_name TEXT NOT NULL DEFAULT '',
  request_character_role TEXT NOT NULL DEFAULT 'main',
  PRIMARY KEY (user_id, position),
  FOREIGN KEY (user_id) REFERENCES nv_needs_current(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS nv_needs_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('upsert', 'delete', 'migrate')),
  needed_count INTEGER NOT NULL DEFAULT 0,
  submitted_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nv_history_user
  ON nv_needs_history(user_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_nv_history_time
  ON nv_needs_history(submitted_at DESC);

CREATE TABLE IF NOT EXISTS nv_needs_history_items (
  history_id INTEGER NOT NULL,
  position INTEGER NOT NULL,
  item_id INTEGER NOT NULL DEFAULT 0,
  item_name TEXT NOT NULL DEFAULT '',
  profession TEXT NOT NULL DEFAULT '',
  vortex_needed INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (history_id, position),
  FOREIGN KEY (history_id) REFERENCES nv_needs_history(id) ON DELETE CASCADE
);

-- ============================================================
-- Heart of Darkness needs (per Discord user, Phase 3 prep)
-- ============================================================
CREATE TABLE IF NOT EXISTS hod_needs_current (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  needed_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  request_character_name TEXT NOT NULL DEFAULT '',
  request_character_role TEXT NOT NULL DEFAULT 'main'
);

CREATE TABLE IF NOT EXISTS hod_needs_current_items (
  user_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  item_id INTEGER NOT NULL DEFAULT 0,
  item_name TEXT NOT NULL DEFAULT '',
  profession TEXT NOT NULL DEFAULT '',
  hod_needed INTEGER NOT NULL DEFAULT 1,
  request_character_name TEXT NOT NULL DEFAULT '',
  request_character_role TEXT NOT NULL DEFAULT 'main',
  PRIMARY KEY (user_id, position),
  FOREIGN KEY (user_id) REFERENCES hod_needs_current(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS hod_needs_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('upsert', 'delete', 'migrate')),
  needed_count INTEGER NOT NULL DEFAULT 0,
  submitted_at INTEGER NOT NULL,
  request_character_name TEXT NOT NULL DEFAULT '',
  request_character_role TEXT NOT NULL DEFAULT 'main'
);

CREATE INDEX IF NOT EXISTS idx_hod_history_user
  ON hod_needs_history(user_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_hod_history_time
  ON hod_needs_history(submitted_at DESC);

CREATE TABLE IF NOT EXISTS hod_needs_history_items (
  history_id INTEGER NOT NULL,
  position INTEGER NOT NULL,
  item_id INTEGER NOT NULL DEFAULT 0,
  item_name TEXT NOT NULL DEFAULT '',
  profession TEXT NOT NULL DEFAULT '',
  hod_needed INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (history_id, position),
  FOREIGN KEY (history_id) REFERENCES hod_needs_history(id) ON DELETE CASCADE
);

-- ============================================================
-- Phase 2 raid materials
-- ============================================================
CREATE TABLE IF NOT EXISTS p2_materials_current (
  material_id TEXT PRIMARY KEY,
  current_value INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  updated_by_user_id TEXT,
  updated_by_display_name TEXT
);

CREATE TABLE IF NOT EXISTS p2_materials_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  material_id TEXT NOT NULL,
  current_value INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by_user_id TEXT,
  updated_by_display_name TEXT
);

CREATE INDEX IF NOT EXISTS idx_p2_history_mat
  ON p2_materials_history(material_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_p2_history_time
  ON p2_materials_history(updated_at DESC);

-- ============================================================
-- User profiles (per Discord account)
-- One row per Discord user. Picture bytes live on disk under
-- data/profile-pictures/<userId>.<ext>; this table only stores
-- metadata + the chosen "main" character so we can render the
-- right portrait everywhere on the site.
-- ============================================================
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT '',
  main_character_name TEXT,
  picture_filename TEXT,
  picture_mime TEXT,
  picture_size_bytes INTEGER,
  picture_etag TEXT,
  picture_updated_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_profile_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL CHECK (action IN ('upsert', 'delete-picture', 'set-main', 'migrate')),
  main_character_name TEXT,
  picture_filename TEXT,
  picture_mime TEXT,
  picture_size_bytes INTEGER,
  picture_etag TEXT,
  submitted_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profile_history_user
  ON user_profile_history(user_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_profile_history_time
  ON user_profile_history(submitted_at DESC);

-- ============================================================
-- World of Warcraft: Forever (Classic+) character picks
-- One planned roll per Discord account for The WoW Forever Squad.
-- ============================================================
CREATE TABLE IF NOT EXISTS wow_forever_picks (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  character_name TEXT NOT NULL DEFAULT '',
  race TEXT NOT NULL,
  faction TEXT NOT NULL CHECK (faction IN ('alliance', 'horde')),
  gender TEXT NOT NULL CHECK (gender IN ('male', 'female')),
  class TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  spec TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wow_forever_picks_faction
  ON wow_forever_picks(faction, class, updated_at DESC);

-- Shared 20-man Forever raid roster (slot board). One document row.
CREATE TABLE IF NOT EXISTS wow_forever_raid_roster (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  slots_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL DEFAULT ''
);

INSERT OR IGNORE INTO wow_forever_raid_roster (id, slots_json, updated_at, updated_by)
VALUES (1, '[]', 0, '');

-- Forever guild character claims (Main + Twinks). One Discord user can own
-- many characters; each Blizzard roster name_key can be claimed once.
CREATE TABLE IF NOT EXISTS wow_forever_character_claims (
  name_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  character_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('main', 'twink')),
  class_id TEXT NOT NULL DEFAULT '',
  race_id TEXT NOT NULL DEFAULT '',
  level INTEGER NOT NULL DEFAULT 0,
  display_name TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  claimed_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_forever_claims_user
  ON wow_forever_character_claims(user_id, role, claimed_at DESC);

-- Forever craft Market Hall (sellers, offers, requests, recipe reagent cache).
CREATE TABLE IF NOT EXISTS craft_market_sellers (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT '',
  store_name TEXT NOT NULL DEFAULT '',
  store_character_name TEXT NOT NULL DEFAULT '',
  store_profession TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS craft_market_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  character_name TEXT NOT NULL DEFAULT '',
  name_key TEXT NOT NULL DEFAULT '',
  profession TEXT NOT NULL DEFAULT '',
  recipe_id INTEGER NOT NULL,
  recipe_name TEXT NOT NULL DEFAULT '',
  crafted_item_id INTEGER,
  crafted_item_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, recipe_id)
);

CREATE INDEX IF NOT EXISTS idx_craft_market_offers_user
  ON craft_market_offers(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_craft_market_offers_recipe
  ON craft_market_offers(recipe_id);

CREATE TABLE IF NOT EXISTS craft_market_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  offer_id INTEGER NOT NULL,
  recipe_id INTEGER NOT NULL,
  crafter_user_id TEXT NOT NULL,
  buyer_user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled', 'cancelled')),
  buyer_note TEXT NOT NULL DEFAULT '',
  discord_message_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_craft_market_requests_status
  ON craft_market_requests(status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_craft_market_requests_open_buyer_offer
  ON craft_market_requests(buyer_user_id, offer_id)
  WHERE status = 'open';

-- Open Demand board: buyers post needs; crafters claim with Provide.
CREATE TABLE IF NOT EXISTS craft_market_demands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  buyer_user_id TEXT NOT NULL,
  recipe_id INTEGER NOT NULL,
  recipe_name TEXT NOT NULL DEFAULT '',
  crafted_item_id INTEGER,
  crafted_item_name TEXT NOT NULL DEFAULT '',
  profession TEXT NOT NULL DEFAULT '',
  buyer_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'claimed', 'fulfilled', 'cancelled')),
  crafter_user_id TEXT NOT NULL DEFAULT '',
  offer_id INTEGER,
  request_id INTEGER,
  discord_message_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_craft_market_demands_status
  ON craft_market_demands(status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_craft_market_demands_open_buyer_recipe
  ON craft_market_demands(buyer_user_id, recipe_id)
  WHERE status = 'open';

CREATE TABLE IF NOT EXISTS craft_recipe_cache (
  recipe_id INTEGER PRIMARY KEY,
  recipe_name TEXT NOT NULL DEFAULT '',
  profession TEXT NOT NULL DEFAULT '',
  crafted_item_id INTEGER,
  crafted_item_name TEXT NOT NULL DEFAULT '',
  reagents_json TEXT NOT NULL DEFAULT '[]',
  namespace TEXT NOT NULL DEFAULT '',
  fetched_at INTEGER NOT NULL DEFAULT 0
);

-- Forever Guild LB: first observed hit at a level threshold (e.g. 60).
CREATE TABLE IF NOT EXISTS forever_level_milestones (
  name_key TEXT NOT NULL,
  character_name TEXT NOT NULL DEFAULT '',
  character_id INTEGER,
  level INTEGER NOT NULL,
  hit_at INTEGER NOT NULL,
  user_id TEXT NOT NULL DEFAULT '',
  class_id TEXT NOT NULL DEFAULT '',
  class_name TEXT NOT NULL DEFAULT '',
  race_id TEXT NOT NULL DEFAULT '',
  race_name TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (name_key, level)
);

CREATE INDEX IF NOT EXISTS idx_forever_level_milestones_hit
  ON forever_level_milestones(level, hit_at ASC);

-- ============================================================
-- Canonical identity layer (Phase 1 of the canonical-user DB plan).
--
-- One row per raider we have ever seen, keyed by an internal
-- autoincrement id. discord_user_id is nullable so raiders we
-- only know via Raid Helper / Warcraft Logs get a stable row from
-- day one; when they log in via Discord, we just set their
-- discord_user_id and every existing FK keeps working.
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_user_id TEXT UNIQUE,
  raid_helper_name TEXT,
  raid_helper_name_key TEXT,
  display_name TEXT,
  guild_role TEXT,
  main_character_id INTEGER,
  picture_filename TEXT,
  picture_mime TEXT,
  picture_size_bytes INTEGER,
  picture_etag TEXT,
  picture_updated_at INTEGER,
  is_authenticated INTEGER NOT NULL DEFAULT 0,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_discord
  ON users(discord_user_id) WHERE discord_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_users_rh_key
  ON users(raid_helper_name_key) WHERE raid_helper_name_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS users_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN (
    'create',
    'update',
    'set-main',
    'set-picture',
    'clear-picture',
    'set-guild-role',
    'set-discord-id',
    'set-rh-name',
    'merge'
  )),
  discord_user_id TEXT,
  raid_helper_name TEXT,
  display_name TEXT,
  guild_role TEXT,
  main_character_id INTEGER,
  picture_filename TEXT,
  picture_etag TEXT,
  is_authenticated INTEGER,
  submitted_at INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_users_history_user
  ON users_history(user_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_users_history_time
  ON users_history(submitted_at DESC);

-- One row per (user, character). character_name_key is the
-- normalised lookup key (rhNameKey, mirror of server.js
-- normalizeRaidHelperDisplayKey) so name-based lookups are
-- O(1) instead of O(N) heuristics.
CREATE TABLE IF NOT EXISTS user_characters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  character_name TEXT NOT NULL,
  character_name_key TEXT NOT NULL,
  wow_class TEXT,
  wow_spec TEXT,
  realm TEXT,
  gear_score REAL,
  gear_score_at INTEGER,
  gear_score_source TEXT,
  is_main INTEGER NOT NULL DEFAULT 0,
  discovered_via TEXT NOT NULL DEFAULT 'manual',
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  UNIQUE (user_id, character_name_key)
);

CREATE INDEX IF NOT EXISTS idx_chars_name_key
  ON user_characters(character_name_key);

CREATE INDEX IF NOT EXISTS idx_chars_user
  ON user_characters(user_id);

CREATE TABLE IF NOT EXISTS identity_proposals (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL DEFAULT 'pending',
  discord_user_id TEXT,
  character_name TEXT,
  character_name_key TEXT,
  realm TEXT,
  wow_class TEXT,
  wow_spec TEXT,
  source TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_identity_proposals_status
  ON identity_proposals(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_identity_proposals_discord
  ON identity_proposals(discord_user_id) WHERE discord_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_characters_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  character_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN (
    'create',
    'update',
    'set-main',
    'unset-main',
    'set-class-spec',
    'remove'
  )),
  character_name TEXT,
  wow_class TEXT,
  wow_spec TEXT,
  realm TEXT,
  is_main INTEGER,
  discovered_via TEXT,
  submitted_at INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_chars_history_char
  ON user_characters_history(character_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_chars_history_user
  ON user_characters_history(user_id, submitted_at DESC);

-- ============================================================
-- Phase 3 — small JSON stores migrated to SQLite
-- ============================================================

-- MVP votes (one row per round + voter; the candidate is the voted-for name).
CREATE TABLE IF NOT EXISTS mvp_votes (
  round_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  candidate_name TEXT NOT NULL,
  raid_code TEXT NOT NULL DEFAULT '',
  raid_start_time INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (round_key, user_id)
);
CREATE INDEX IF NOT EXISTS idx_mvp_votes_round ON mvp_votes(round_key);
CREATE INDEX IF NOT EXISTS idx_mvp_votes_candidate ON mvp_votes(candidate_name);

-- MVP-awarded winners. One row per (closed-round, canonical user). Materialised
-- from mvp_votes whenever votes change so the leaderboard can resolve the
-- "MVP hall of fame" achievement badge without ever calling the live HoF
-- pipeline. user_id is nullable because some legacy winner names may not
-- yet resolve to a canonical users row; the leaderboard checks userId, but
-- character_name remains useful for diagnostics / future name-based matching.
CREATE TABLE IF NOT EXISTS mvp_awards (
  round_key TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  character_name TEXT NOT NULL,
  raid_code TEXT,
  raid_start_time INTEGER,
  winner_votes INTEGER NOT NULL DEFAULT 0,
  awarded_at INTEGER NOT NULL,
  PRIMARY KEY (round_key)
);
CREATE INDEX IF NOT EXISTS idx_mvp_awards_user ON mvp_awards(user_id);
CREATE INDEX IF NOT EXISTS idx_mvp_awards_name ON mvp_awards(character_name);

-- Discord DM subscribers (per-user opt-in row).
CREATE TABLE IF NOT EXISTS dm_subscribers (
  user_id TEXT PRIMARY KEY,
  username TEXT NOT NULL DEFAULT '',
  global_name TEXT NOT NULL DEFAULT '',
  subscribed INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- Notified-events log (dedupe so we don't DM the same person twice for the
-- same event reminder).
CREATE TABLE IF NOT EXISTS dm_notified_events (
  event_id TEXT PRIMARY KEY,
  notified_at INTEGER NOT NULL
);

-- Role-alert DM send log: one row per (event, user) recording the send time.
CREATE TABLE IF NOT EXISTS role_alert_log (
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_role_alert_event ON role_alert_log(event_id);
CREATE INDEX IF NOT EXISTS idx_role_alert_user ON role_alert_log(user_id);

-- Hall of Fame editorial notes.
CREATE TABLE IF NOT EXISTS hof_notes (
  winner_raid_key TEXT PRIMARY KEY,
  quote TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL DEFAULT ''
);

-- ============================================================
-- Phase 4 — sync framework + materialized stat tables
-- ============================================================

CREATE TABLE IF NOT EXISTS sync_state (
  task_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'running', 'failed')),
  last_started_at INTEGER,
  last_completed_at INTEGER,
  last_duration_ms INTEGER,
  last_error TEXT,
  next_due_at INTEGER,
  rows_changed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS raid_attendance (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  window_label TEXT NOT NULL,
  raids_attended INTEGER NOT NULL DEFAULT 0,
  raids_considered INTEGER NOT NULL DEFAULT 0,
  attendance_rate REAL NOT NULL DEFAULT 0,
  attendance_history TEXT NOT NULL DEFAULT '[]',
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, window_label)
);

CREATE TABLE IF NOT EXISTS death_totals (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  window_label TEXT NOT NULL,
  death_count INTEGER NOT NULL DEFAULT 0,
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, window_label)
);

CREATE TABLE IF NOT EXISTS first_clear_participants (
  raid_name TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  character_id INTEGER REFERENCES user_characters(id) ON DELETE SET NULL,
  character_name TEXT NOT NULL,
  report_code TEXT,
  fight_id INTEGER,
  cleared_at INTEGER,
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (raid_name, character_name)
);
CREATE INDEX IF NOT EXISTS idx_fc_user ON first_clear_participants(user_id);

CREATE TABLE IF NOT EXISTS best_time_roster (
  encounter_id INTEGER NOT NULL,
  encounter_name TEXT NOT NULL DEFAULT '',
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  character_id INTEGER REFERENCES user_characters(id) ON DELETE SET NULL,
  character_name TEXT NOT NULL,
  report_code TEXT,
  fight_id INTEGER,
  duration_ms INTEGER,
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (encounter_id, character_name)
);

CREATE TABLE IF NOT EXISTS parse_summary (
  character_id INTEGER NOT NULL REFERENCES user_characters(id) ON DELETE CASCADE,
  bracket TEXT NOT NULL,
  best_value REAL,
  best_encounter TEXT,
  best_report_code TEXT,
  best_fight_id INTEGER,
  best_metric TEXT,
  best_at INTEGER,
  raids_in_bracket INTEGER NOT NULL DEFAULT 0,
  encounter_top_in_bracket INTEGER NOT NULL DEFAULT 0,
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (character_id, bracket)
);

CREATE TABLE IF NOT EXISTS latest_raid_parse_summary (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  character_id INTEGER REFERENCES user_characters(id) ON DELETE SET NULL,
  character_name TEXT NOT NULL DEFAULT '',
  report_code TEXT NOT NULL DEFAULT '',
  report_started_at INTEGER,
  bracket TEXT NOT NULL DEFAULT '',
  best_value REAL,
  best_encounter TEXT,
  best_fight_id INTEGER,
  best_metric TEXT,
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id)
);

CREATE TABLE IF NOT EXISTS encounter_top_parse (
  character_id INTEGER NOT NULL REFERENCES user_characters(id) ON DELETE CASCADE,
  encounter_id INTEGER NOT NULL,
  bracket TEXT NOT NULL,
  best_value REAL,
  best_report_code TEXT,
  best_fight_id INTEGER,
  best_at INTEGER,
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (character_id, encounter_id, bracket)
);

CREATE TABLE IF NOT EXISTS badge_state (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge_id TEXT NOT NULL,
  earned INTEGER NOT NULL DEFAULT 0,
  first_earned_at INTEGER,
  last_verified_at INTEGER NOT NULL,
  evidence_json TEXT,
  PRIMARY KEY (user_id, badge_id)
);

-- Per-(canonical-user, WCL report) appearance log. Counts the number of
-- distinct admin-curated guild raid events a user has actually shown up
-- to according to Warcraft Logs. The leaderboard "Events" KPI and the
-- 5/10/25/50/100 raid milestone badges read from this table; Attendance %
-- still uses the rolling raid_attendance window.
CREATE TABLE IF NOT EXISTS raid_appearances (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  report_code TEXT NOT NULL,
  report_started_at INTEGER,
  character_name TEXT NOT NULL DEFAULT '',
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, report_code)
);
CREATE INDEX IF NOT EXISTS idx_raid_appearances_report ON raid_appearances(report_code);
CREATE INDEX IF NOT EXISTS idx_raid_appearances_user ON raid_appearances(user_id);

CREATE TABLE IF NOT EXISTS loot_awards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  character_id INTEGER REFERENCES user_characters(id) ON DELETE SET NULL,
  character_name TEXT NOT NULL,
  item_id INTEGER NOT NULL,
  item_name TEXT,
  awarded_at INTEGER NOT NULL,
  source TEXT NOT NULL,
  source_ref TEXT,
  report_code TEXT,
  report_title TEXT,
  report_raid_name TEXT,
  report_uploader TEXT,
  raw_type TEXT,
  UNIQUE (source, source_ref, item_id, character_name)
);
CREATE INDEX IF NOT EXISTS idx_loot_user ON loot_awards(user_id);
CREATE INDEX IF NOT EXISTS idx_loot_char ON loot_awards(character_id);
CREATE INDEX IF NOT EXISTS idx_loot_awarded_at ON loot_awards(awarded_at);
-- idx_loot_report_code is created by applyAdditiveColumnMigrations after the
-- column ALTER lands; doing it here would crash on old DBs that don't yet
-- have the report_code column.
`;

/**
 * Open (and lazily initialize) the singleton item-needs database. Safe to call
 * many times — the schema is created with `IF NOT EXISTS`. Pass an explicit
 * `dataDir` so we share the same directory the JSON stores already use.
 *
 * @param {string} dataDir Absolute path to the persistent data directory.
 * @returns {Database.Database}
 */
export function openItemNeedsDb(dataDir) {
  if (dbInstance) return dbInstance;
  if (!dataDir || typeof dataDir !== "string") {
    throw new Error("openItemNeedsDb requires an absolute dataDir path");
  }
  mkdirSync(dataDir, { recursive: true });
  dbPath = path.join(dataDir, "item-needs.sqlite");
  const db = new Database(dbPath);
  db.exec(SCHEMA_SQL);
  applyAdditiveColumnMigrations(db);
  db.prepare(
    `INSERT INTO schema_meta (key, value) VALUES ('version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(SCHEMA_VERSION);
  dbInstance = db;

  try {
    migrateLegacyJson(dataDir);
  } catch (error) {
    console.warn("[item-needs-db] legacy JSON migration skipped:", error?.message || error);
  }

  try {
    migrateForeverPicksToClaims(db);
  } catch (error) {
    console.warn("[item-needs-db] forever picks→claims migration skipped:", error?.message || error);
  }

  try {
    applyForeverDiscordAutolinks(db);
  } catch (error) {
    console.warn("[item-needs-db] forever discord autolinks skipped:", error?.message || error);
  }

  try {
    hydrateForeverLevelMilestones(dataDir);
  } catch (error) {
    console.warn("[item-needs-db] forever level milestones hydrate skipped:", error?.message || error);
  }

  return db;
}

/**
 * One-shot: copy non-empty wow_forever_picks.character_name into claims as main.
 * Skips name_key conflicts so the first claimer wins.
 */
function migrateForeverPicksToClaims(db) {
  const done = db.prepare(`SELECT value FROM schema_meta WHERE key = ?`).get("forever_claims_migrated_v1");
  if (done?.value === "1") return;
  const picks = db
    .prepare(
      `SELECT user_id, display_name, avatar, character_name, race, class, updated_at
       FROM wow_forever_picks
       WHERE TRIM(character_name) != ''`
    )
    .all();
  const insert = db.prepare(
    `INSERT OR IGNORE INTO wow_forever_character_claims
       (name_key, user_id, character_name, role, class_id, race_id, level, display_name, avatar, claimed_at)
     VALUES (?, ?, ?, 'main', ?, ?, 0, ?, ?, ?)`
  );
  const tx = db.transaction((rows) => {
    for (const row of rows) {
      const characterName = String(row.character_name || "").trim();
      const nameKey = normalizeForeverNameKey(characterName);
      const uid = String(row.user_id || "").trim();
      if (!nameKey || !uid) continue;
      insert.run(
        nameKey,
        uid,
        characterName,
        String(row.class || "").trim(),
        String(row.race || "").trim(),
        String(row.display_name || "").trim(),
        String(row.avatar || "").trim(),
        Number(row.updated_at) || Date.now()
      );
    }
  });
  tx(picks);
  db.prepare(
    `INSERT INTO schema_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run("forever_claims_migrated_v1", "1");
}

/**
 * One-shot: attach guild characters to Discord profiles when the name match
 * is unique. Skips a character that is already claimed. A new main is stored
 * as a twink when that Discord user already has a main.
 */
function applyForeverDiscordAutolinks(db) {
  const done = db.prepare(`SELECT value FROM schema_meta WHERE key = ?`).get("forever_discord_autolink_v1");
  if (done?.value === "1") return;
  if (!existsSync(FOREVER_DISCORD_AUTOLINKS_PATH)) return;
  const parsed = JSON.parse(readFileSync(FOREVER_DISCORD_AUTOLINKS_PATH, "utf8"));
  const rows = Array.isArray(parsed) ? parsed : [];
  const existing = db.prepare(`SELECT name_key, user_id, role FROM wow_forever_character_claims`).all();
  const claimed = new Set(existing.map((row) => String(row.name_key || "")));
  const hasMain = new Set(
    existing.filter((row) => String(row.role) === "main").map((row) => String(row.user_id || ""))
  );
  const insert = db.prepare(
    `INSERT OR IGNORE INTO wow_forever_character_claims
       (name_key, user_id, character_name, role, class_id, race_id, level, display_name, avatar, claimed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const now = Date.now();
  const tx = db.transaction((links) => {
    for (const link of links) {
      const characterName = String(link?.characterName || "").trim();
      const nameKey = normalizeForeverNameKey(characterName);
      const userId = String(link?.userId || "").trim();
      if (!nameKey || !userId || claimed.has(nameKey)) continue;
      let role = String(link?.role || "") === "main" ? "main" : "twink";
      if (role === "main" && hasMain.has(userId)) role = "twink";
      const info = insert.run(
        nameKey,
        userId,
        characterName,
        role,
        String(link?.classId || "").trim(),
        String(link?.raceId || "").trim(),
        Number(link?.level) || 0,
        String(link?.displayName || "").trim(),
        String(link?.avatar || "").trim(),
        now
      );
      if (Number(info?.changes) > 0) {
        claimed.add(nameKey);
        if (role === "main") hasMain.add(userId);
      }
    }
  });
  tx(rows);
  db.prepare(
    `INSERT INTO schema_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run("forever_discord_autolink_v1", "1");
}

/**
 * Idempotent additive column migrations. SQLite's `CREATE TABLE IF NOT EXISTS`
 * leaves an existing table's columns alone, so any column we add to a table
 * after the first deploy needs an explicit `ALTER TABLE … ADD COLUMN`. We
 * scan `PRAGMA table_info(<table>)` and only run the ALTER when the column
 * is missing, so re-running on an already-migrated DB is a no-op.
 */
function applyAdditiveColumnMigrations(db) {
  const additions = [
    { table: "loot_awards", column: "item_name", type: "TEXT" },
    { table: "loot_awards", column: "report_code", type: "TEXT" },
    { table: "loot_awards", column: "report_title", type: "TEXT" },
    { table: "loot_awards", column: "report_raid_name", type: "TEXT" },
    { table: "loot_awards", column: "report_uploader", type: "TEXT" },
    { table: "loot_awards", column: "raw_type", type: "TEXT" },
    { table: "user_characters", column: "gear_score", type: "REAL" },
    { table: "user_characters", column: "gear_score_at", type: "INTEGER" },
    { table: "user_characters", column: "gear_score_source", type: "TEXT" },
    { table: "nv_needs_current", column: "request_character_name", type: "TEXT NOT NULL DEFAULT ''" },
    { table: "nv_needs_current", column: "request_character_role", type: "TEXT NOT NULL DEFAULT 'main'" },
    { table: "nv_needs_history", column: "request_character_name", type: "TEXT NOT NULL DEFAULT ''" },
    { table: "nv_needs_history", column: "request_character_role", type: "TEXT NOT NULL DEFAULT 'main'" },
    // Per-item character tags let a single Discord user hold separate craftable
    // lists per character (Main vs Alt) inside one submission — see nvUpsertCurrent.
    { table: "nv_needs_current_items", column: "request_character_name", type: "TEXT NOT NULL DEFAULT ''" },
    { table: "nv_needs_current_items", column: "request_character_role", type: "TEXT NOT NULL DEFAULT 'main'" },
    { table: "wow_forever_picks", column: "role", type: "TEXT NOT NULL DEFAULT ''" },
    { table: "wow_forever_picks", column: "spec", type: "TEXT NOT NULL DEFAULT ''" },
    { table: "craft_market_sellers", column: "store_name", type: "TEXT NOT NULL DEFAULT ''" },
    { table: "craft_market_sellers", column: "store_character_name", type: "TEXT NOT NULL DEFAULT ''" },
    { table: "craft_market_sellers", column: "store_profession", type: "TEXT NOT NULL DEFAULT ''" },
  ];
  for (const { table, column, type } of additions) {
    try {
      const existing = db.prepare(`PRAGMA table_info(${table})`).all();
      if (existing.some((r) => String(r?.name) === column)) continue;
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    } catch (error) {
      console.warn(
        `[item-needs-db] additive migration failed for ${table}.${column}:`,
        error?.message || error
      );
    }
  }
  try {
    db.exec(`CREATE INDEX IF NOT EXISTS idx_loot_report_code ON loot_awards(report_code)`);
  } catch (error) {
    console.warn("[item-needs-db] idx_loot_report_code create failed:", error?.message || error);
  }
  // One-shot backfill: legacy item rows predate the per-item character tag, so
  // inherit the character from their parent submission header. Guarded by a
  // schema_meta flag so it never rewrites already-tagged rows.
  try {
    const flag = db.prepare(`SELECT value FROM schema_meta WHERE key = ?`).get("nv_items_char_backfilled");
    if (flag?.value !== "1") {
      db.exec(`
        UPDATE nv_needs_current_items
        SET request_character_name = COALESCE(
              (SELECT h.request_character_name FROM nv_needs_current h WHERE h.user_id = nv_needs_current_items.user_id),
              ''
            ),
            request_character_role = COALESCE(
              (SELECT h.request_character_role FROM nv_needs_current h WHERE h.user_id = nv_needs_current_items.user_id),
              'main'
            )
        WHERE request_character_name IS NULL OR request_character_name = '';
      `);
      db.prepare(`INSERT INTO schema_meta (key, value) VALUES ('nv_items_char_backfilled', '1')
                  ON CONFLICT(key) DO UPDATE SET value = '1'`).run();
    }
  } catch (error) {
    console.warn("[item-needs-db] nv item character backfill failed:", error?.message || error);
  }
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS identity_proposals (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL DEFAULT 'manual',
        status TEXT NOT NULL DEFAULT 'pending',
        discord_user_id TEXT,
        character_name TEXT,
        character_name_key TEXT,
        realm TEXT,
        wow_class TEXT,
        wow_spec TEXT,
        source TEXT NOT NULL DEFAULT '',
        payload_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        decided_at INTEGER,
        decided_by TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_identity_proposals_status
        ON identity_proposals(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_identity_proposals_discord
        ON identity_proposals(discord_user_id) WHERE discord_user_id IS NOT NULL;
    `);
  } catch (error) {
    console.warn("[item-needs-db] identity_proposals migration failed:", error?.message || error);
  }
}

/** @returns {Database.Database} */
function db() {
  if (!dbInstance) throw new Error("openItemNeedsDb has not been called yet");
  return dbInstance;
}

export function getItemNeedsDbPath() {
  return dbPath;
}

/**
 * Take a point-in-time copy of the SQLite database to `targetPath` using
 * `VACUUM INTO`. Atomic on success, leaves `targetPath` absent on failure.
 * Returns `{ targetPath, sizeBytes }`.
 */
export function backupItemNeedsDb(targetPath) {
  const dest = String(targetPath || "").trim();
  if (!dest) throw new Error("backupItemNeedsDb requires a targetPath");
  const file = db();
  const escaped = dest.replace(/'/g, "''");
  file.exec(`VACUUM INTO '${escaped}'`);
  let sizeBytes = 0;
  try {
    sizeBytes = Number(statSync(dest).size) || 0;
  } catch {
    /* size is informational only */
  }
  return { targetPath: dest, sizeBytes };
}

// ============================================================
// Sanitization helpers (mirror server-side rules)
// ============================================================

function sanitizeItemRow(row) {
  if (!row || typeof row !== "object") return null;
  const itemID = Number(row.itemID || row.itemId || 0);
  const itemName = String(row.itemName || row.name || "").trim();
  const profession = String(row.profession || "").trim();
  const vortexRaw = Number(row.vortexNeeded || row.vortexCount || row.count || 1);
  const vortexNeeded = Number.isFinite(vortexRaw)
    ? Math.max(1, Math.min(20, Math.floor(vortexRaw)))
    : 1;
  const safeId = Number.isFinite(itemID) ? Math.max(0, Math.floor(itemID)) : 0;
  if (!itemName && safeId <= 0) return null;
  return { itemID: safeId, itemName, profession, vortexNeeded };
}

function sanitizeItemsArray(items) {
  return (Array.isArray(items) ? items : []).map(sanitizeItemRow).filter(Boolean).slice(0, 30);
}

// ============================================================
// Nether Vortex needs — public API
// ============================================================

/**
 * Replace the user's current submission with the provided items, **and** append
 * a row to the audit history. Pass `items: []` to clear the user's submission.
 *
 * @param {{
 *   userId: string,
 *   displayName: string,
 *   items: Array<{ itemID?: number, itemName?: string, profession?: string, vortexNeeded?: number }>,
 *   neededCount?: number,
 *   updatedAt?: number,
 *   requestCharacterName?: string,
 *   requestCharacterRole?: 'main' | 'alt' | string,
 * }} input
 * @returns {{ historyId: number, action: 'upsert'|'delete', items: ReturnType<typeof sanitizeItemRow>[] }}
 */
export function sanitizeNvRequestCharacterRole(raw) {
  const role = String(raw || "").trim().toLowerCase();
  return role === "alt" ? "alt" : "main";
}

export function sanitizeNvRequestCharacterName(raw) {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 64);
}

/** Normalized (case-insensitive) key used to group a user's items per character. */
export function nvRequestCharacterKey(raw) {
  return sanitizeNvRequestCharacterName(raw).toLowerCase();
}

/**
 * Stable identifier for one craftable list = a Discord user's submission for a
 * single character. `main` and `alt` (or any two distinct character names) each
 * get their own entry so the same item can be reserved on both.
 */
export function nvEntryKey(userId, requestCharacterName) {
  return `${String(userId || "").trim()}::${nvRequestCharacterKey(requestCharacterName)}`;
}

/**
 * Replace the current craftable list **for one character** of a Discord user,
 * leaving that user's other characters' lists untouched. All of the user's item
 * rows live in `nv_needs_current_items` tagged with `request_character_name`;
 * this call rewrites only the rows whose character key matches
 * `requestCharacterName`, then re-numbers positions so the (user_id, position)
 * primary key stays intact. Pass `items: []` to clear just that character.
 */
export function nvUpsertCurrent({
  userId,
  displayName,
  items,
  neededCount = 0,
  updatedAt,
  requestCharacterName = "",
  requestCharacterRole = "main",
}) {
  const uid = String(userId || "").trim();
  if (!uid) throw new Error("nvUpsertCurrent requires a non-empty userId");
  const dn = String(displayName || "").trim() || "Unknown";
  const now = Number.isFinite(Number(updatedAt)) ? Math.floor(Number(updatedAt)) : Date.now();
  const sanitized = sanitizeItemsArray(items);
  const action = sanitized.length === 0 ? "delete" : "upsert";
  const charName = sanitizeNvRequestCharacterName(requestCharacterName);
  const charRole = sanitizeNvRequestCharacterRole(requestCharacterRole);
  const charKey = charName.toLowerCase();

  const result = db().transaction(() => {
    // Keep this user's rows for *other* characters; only the target character's
    // rows are replaced by the incoming list.
    const existing = db()
      .prepare(
        `SELECT item_id AS itemID, item_name AS itemName, profession,
                vortex_needed AS vortexNeeded,
                request_character_name AS requestCharacterName,
                request_character_role AS requestCharacterRole
         FROM nv_needs_current_items
         WHERE user_id = ?
         ORDER BY position`
      )
      .all(uid);
    const kept = existing.filter(
      (r) => sanitizeNvRequestCharacterName(r.requestCharacterName).toLowerCase() !== charKey
    );
    const incoming = sanitized.map((row) => ({
      itemID: row.itemID,
      itemName: row.itemName,
      profession: row.profession,
      vortexNeeded: row.vortexNeeded,
      requestCharacterName: charName,
      requestCharacterRole: charRole,
    }));
    const combined = [...kept, ...incoming];

    db().prepare(`DELETE FROM nv_needs_current_items WHERE user_id = ?`).run(uid);
    if (combined.length === 0) {
      db().prepare(`DELETE FROM nv_needs_current WHERE user_id = ?`).run(uid);
    } else {
      db()
        .prepare(
          `INSERT INTO nv_needs_current
             (user_id, display_name, needed_count, updated_at, request_character_name, request_character_role)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             display_name = excluded.display_name,
             needed_count = excluded.needed_count,
             updated_at = excluded.updated_at,
             request_character_name = excluded.request_character_name,
             request_character_role = excluded.request_character_role`
        )
        .run(uid, dn, Math.max(0, Math.floor(Number(neededCount) || 0)), now, charName, charRole);
      const insertItem = db().prepare(
        `INSERT INTO nv_needs_current_items
           (user_id, position, item_id, item_name, profession, vortex_needed, request_character_name, request_character_role)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      combined.forEach((row, idx) => {
        insertItem.run(
          uid,
          idx,
          row.itemID,
          row.itemName,
          row.profession,
          row.vortexNeeded,
          sanitizeNvRequestCharacterName(row.requestCharacterName),
          sanitizeNvRequestCharacterRole(row.requestCharacterRole)
        );
      });
    }

    const histInfo = db()
      .prepare(
        `INSERT INTO nv_needs_history
           (user_id, display_name, action, needed_count, submitted_at, request_character_name, request_character_role)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(uid, dn, action, Math.max(0, Math.floor(Number(neededCount) || 0)), now, charName, charRole);
    const historyId = Number(histInfo.lastInsertRowid);
    if (sanitized.length) {
      const insertHistItem = db().prepare(
        `INSERT INTO nv_needs_history_items
           (history_id, position, item_id, item_name, profession, vortex_needed)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      sanitized.forEach((row, idx) => {
        insertHistItem.run(historyId, idx, row.itemID, row.itemName, row.profession, row.vortexNeeded);
      });
    }
    return { historyId, action, items: sanitized };
  })();

  return result;
}

/**
 * Clear one character's craftable list (or the legacy unnamed list) while still
 * appending a `delete` history row. Pass `requestCharacterName` to target a
 * specific character; omit it to clear the empty-named legacy entry.
 */
export function nvDeleteCurrent({ userId, displayName, updatedAt, requestCharacterName = "" }) {
  return nvUpsertCurrent({ userId, displayName, items: [], updatedAt, requestCharacterName });
}

/**
 * Read all current craftable lists as one entry **per (user, character)**,
 * ordered most recently updated first. Items are grouped by their per-item
 * character tag so a single Discord user can appear once per character (Main
 * and Alt), each carrying its own item list and a stable `entryKey`.
 */
export function nvGetAllCurrent() {
  const headers = db()
    .prepare(
      `SELECT user_id AS userId,
              display_name AS displayName,
              needed_count AS neededCount,
              updated_at AS updatedAt,
              request_character_name AS requestCharacterName,
              request_character_role AS requestCharacterRole
       FROM nv_needs_current`
    )
    .all();
  if (!headers.length) return [];
  const headerByUser = new Map(headers.map((h) => [h.userId, h]));
  const itemRows = db()
    .prepare(
      `SELECT user_id AS userId,
              position,
              item_id AS itemID,
              item_name AS itemName,
              profession,
              vortex_needed AS vortexNeeded,
              request_character_name AS requestCharacterName,
              request_character_role AS requestCharacterRole
       FROM nv_needs_current_items
       ORDER BY user_id, position`
    )
    .all();

  // Group items by user + normalized character key, preserving first-seen order.
  const groups = new Map();
  for (const it of itemRows) {
    const header = headerByUser.get(it.userId);
    if (!header) continue;
    const charName = sanitizeNvRequestCharacterName(it.requestCharacterName);
    const charKey = charName.toLowerCase();
    const key = `${it.userId}::${charKey}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        entryKey: key,
        userId: it.userId,
        displayName: header.displayName,
        neededCount: Number(header.neededCount) || 0,
        updatedAt: Number(header.updatedAt) || 0,
        requestCharacterName: charName,
        requestCharacterRole: sanitizeNvRequestCharacterRole(it.requestCharacterRole),
        items: [],
      };
      groups.set(key, group);
    }
    group.items.push({
      itemID: it.itemID,
      itemName: it.itemName,
      profession: it.profession,
      vortexNeeded: it.vortexNeeded,
    });
  }

  return [...groups.values()].sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
}

/** Recent submissions across all users (audit feed). */
export function nvGetHistory({ limit = 200, userId } = {}) {
  const cap = Math.max(1, Math.min(2000, Math.floor(Number(limit) || 200)));
  const rows = userId
    ? db()
        .prepare(
          `SELECT id, user_id AS userId, display_name AS displayName, action, needed_count AS neededCount, submitted_at AS submittedAt,
                  request_character_name AS requestCharacterName, request_character_role AS requestCharacterRole
           FROM nv_needs_history WHERE user_id = ?
           ORDER BY submitted_at DESC, id DESC LIMIT ?`
        )
        .all(String(userId), cap)
    : db()
        .prepare(
          `SELECT id, user_id AS userId, display_name AS displayName, action, needed_count AS neededCount, submitted_at AS submittedAt,
                  request_character_name AS requestCharacterName, request_character_role AS requestCharacterRole
           FROM nv_needs_history
           ORDER BY submitted_at DESC, id DESC LIMIT ?`
        )
        .all(cap);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => "?").join(",");
  const itemRows = db()
    .prepare(
      `SELECT history_id AS historyId, item_id AS itemID, item_name AS itemName, profession, vortex_needed AS vortexNeeded, position
       FROM nv_needs_history_items
       WHERE history_id IN (${placeholders})
       ORDER BY history_id, position`
    )
    .all(...ids);
  const itemsByHistory = new Map();
  for (const it of itemRows) {
    const arr = itemsByHistory.get(it.historyId) || [];
    arr.push({ itemID: it.itemID, itemName: it.itemName, profession: it.profession, vortexNeeded: it.vortexNeeded });
    itemsByHistory.set(it.historyId, arr);
  }
  return rows.map((r) => ({
    ...r,
    requestCharacterName: String(r.requestCharacterName || "").trim(),
    requestCharacterRole: sanitizeNvRequestCharacterRole(r.requestCharacterRole),
    items: itemsByHistory.get(r.id) || [],
  }));
}

// ============================================================
// Heart of Darkness needs — public API
// ============================================================

function sanitizeHodItemRow(row) {
  if (!row || typeof row !== "object") return null;
  const itemID = Number(row.itemID || row.itemId || 0);
  const itemName = String(row.itemName || row.name || "").trim();
  const profession = String(row.profession || "").trim();
  const hodRaw = Number(row.hodNeeded || row.hodCount || row.count || 1);
  const hodNeeded = Number.isFinite(hodRaw) ? Math.max(1, Math.min(20, Math.floor(hodRaw))) : 1;
  const safeId = Number.isFinite(itemID) ? Math.max(0, Math.floor(itemID)) : 0;
  if (!itemName && safeId <= 0) return null;
  return { itemID: safeId, itemName, profession, hodNeeded };
}

function sanitizeHodItemsArray(items) {
  return (Array.isArray(items) ? items : []).map(sanitizeHodItemRow).filter(Boolean).slice(0, 30);
}

export const hodEntryKey = nvEntryKey;

export function hodUpsertCurrent({
  userId,
  displayName,
  items,
  neededCount = 0,
  updatedAt,
  requestCharacterName = "",
  requestCharacterRole = "main",
}) {
  const uid = String(userId || "").trim();
  if (!uid) throw new Error("hodUpsertCurrent requires a non-empty userId");
  const dn = String(displayName || "").trim() || "Unknown";
  const now = Number.isFinite(Number(updatedAt)) ? Math.floor(Number(updatedAt)) : Date.now();
  const sanitized = sanitizeHodItemsArray(items);
  const action = sanitized.length === 0 ? "delete" : "upsert";
  const charName = sanitizeNvRequestCharacterName(requestCharacterName);
  const charRole = sanitizeNvRequestCharacterRole(requestCharacterRole);
  const charKey = charName.toLowerCase();

  const result = db().transaction(() => {
    const existing = db()
      .prepare(
        `SELECT item_id AS itemID, item_name AS itemName, profession,
                hod_needed AS hodNeeded,
                request_character_name AS requestCharacterName,
                request_character_role AS requestCharacterRole
         FROM hod_needs_current_items
         WHERE user_id = ?
         ORDER BY position`
      )
      .all(uid);
    const kept = existing.filter(
      (r) => sanitizeNvRequestCharacterName(r.requestCharacterName).toLowerCase() !== charKey
    );
    const incoming = sanitized.map((row) => ({
      itemID: row.itemID,
      itemName: row.itemName,
      profession: row.profession,
      hodNeeded: row.hodNeeded,
      requestCharacterName: charName,
      requestCharacterRole: charRole,
    }));
    const combined = [...kept, ...incoming];

    db().prepare(`DELETE FROM hod_needs_current_items WHERE user_id = ?`).run(uid);
    if (combined.length === 0) {
      db().prepare(`DELETE FROM hod_needs_current WHERE user_id = ?`).run(uid);
    } else {
      db()
        .prepare(
          `INSERT INTO hod_needs_current
             (user_id, display_name, needed_count, updated_at, request_character_name, request_character_role)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             display_name = excluded.display_name,
             needed_count = excluded.needed_count,
             updated_at = excluded.updated_at,
             request_character_name = excluded.request_character_name,
             request_character_role = excluded.request_character_role`
        )
        .run(uid, dn, Math.max(0, Math.floor(Number(neededCount) || 0)), now, charName, charRole);
      const insertItem = db().prepare(
        `INSERT INTO hod_needs_current_items
           (user_id, position, item_id, item_name, profession, hod_needed, request_character_name, request_character_role)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      combined.forEach((row, idx) => {
        insertItem.run(
          uid,
          idx,
          row.itemID,
          row.itemName,
          row.profession,
          row.hodNeeded,
          sanitizeNvRequestCharacterName(row.requestCharacterName),
          sanitizeNvRequestCharacterRole(row.requestCharacterRole)
        );
      });
    }

    const histInfo = db()
      .prepare(
        `INSERT INTO hod_needs_history
           (user_id, display_name, action, needed_count, submitted_at, request_character_name, request_character_role)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(uid, dn, action, Math.max(0, Math.floor(Number(neededCount) || 0)), now, charName, charRole);
    const historyId = Number(histInfo.lastInsertRowid);
    if (sanitized.length) {
      const insertHistItem = db().prepare(
        `INSERT INTO hod_needs_history_items
           (history_id, position, item_id, item_name, profession, hod_needed)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      sanitized.forEach((row, idx) => {
        insertHistItem.run(historyId, idx, row.itemID, row.itemName, row.profession, row.hodNeeded);
      });
    }
    return { historyId, action, items: sanitized };
  })();

  return result;
}

export function hodDeleteCurrent({ userId, displayName, updatedAt, requestCharacterName = "" }) {
  return hodUpsertCurrent({ userId, displayName, items: [], updatedAt, requestCharacterName });
}

export function hodGetAllCurrent() {
  const headers = db()
    .prepare(
      `SELECT user_id AS userId,
              display_name AS displayName,
              needed_count AS neededCount,
              updated_at AS updatedAt,
              request_character_name AS requestCharacterName,
              request_character_role AS requestCharacterRole
       FROM hod_needs_current`
    )
    .all();
  if (!headers.length) return [];
  const headerByUser = new Map(headers.map((h) => [h.userId, h]));
  const itemRows = db()
    .prepare(
      `SELECT user_id AS userId,
              position,
              item_id AS itemID,
              item_name AS itemName,
              profession,
              hod_needed AS hodNeeded,
              request_character_name AS requestCharacterName,
              request_character_role AS requestCharacterRole
       FROM hod_needs_current_items
       ORDER BY user_id, position`
    )
    .all();

  const groups = new Map();
  for (const it of itemRows) {
    const header = headerByUser.get(it.userId);
    if (!header) continue;
    const charName = sanitizeNvRequestCharacterName(it.requestCharacterName);
    const charKey = charName.toLowerCase();
    const key = `${it.userId}::${charKey}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        entryKey: key,
        userId: it.userId,
        displayName: header.displayName,
        neededCount: Number(header.neededCount) || 0,
        updatedAt: Number(header.updatedAt) || 0,
        requestCharacterName: charName,
        requestCharacterRole: sanitizeNvRequestCharacterRole(it.requestCharacterRole),
        items: [],
      };
      groups.set(key, group);
    }
    group.items.push({
      itemID: it.itemID,
      itemName: it.itemName,
      profession: it.profession,
      hodNeeded: it.hodNeeded,
    });
  }

  return [...groups.values()].sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
}

export function hodGetHistory({ limit = 200, userId } = {}) {
  const cap = Math.max(1, Math.min(2000, Math.floor(Number(limit) || 200)));
  const rows = userId
    ? db()
        .prepare(
          `SELECT id, user_id AS userId, display_name AS displayName, action, needed_count AS neededCount, submitted_at AS submittedAt,
                  request_character_name AS requestCharacterName, request_character_role AS requestCharacterRole
           FROM hod_needs_history WHERE user_id = ?
           ORDER BY submitted_at DESC, id DESC LIMIT ?`
        )
        .all(String(userId), cap)
    : db()
        .prepare(
          `SELECT id, user_id AS userId, display_name AS displayName, action, needed_count AS neededCount, submitted_at AS submittedAt,
                  request_character_name AS requestCharacterName, request_character_role AS requestCharacterRole
           FROM hod_needs_history
           ORDER BY submitted_at DESC, id DESC LIMIT ?`
        )
        .all(cap);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => "?").join(",");
  const itemRows = db()
    .prepare(
      `SELECT history_id AS historyId, item_id AS itemID, item_name AS itemName, profession, hod_needed AS hodNeeded, position
       FROM hod_needs_history_items
       WHERE history_id IN (${placeholders})
       ORDER BY history_id, position`
    )
    .all(...ids);
  const itemsByHistory = new Map();
  for (const it of itemRows) {
    const arr = itemsByHistory.get(it.historyId) || [];
    arr.push({ itemID: it.itemID, itemName: it.itemName, profession: it.profession, hodNeeded: it.hodNeeded });
    itemsByHistory.set(it.historyId, arr);
  }
  return rows.map((r) => ({
    ...r,
    requestCharacterName: String(r.requestCharacterName || "").trim(),
    requestCharacterRole: sanitizeNvRequestCharacterRole(r.requestCharacterRole),
    items: itemsByHistory.get(r.id) || [],
  }));
}

// ============================================================
// Phase 2 materials — public API
// ============================================================

/**
 * Update one material's current count and append a history row.
 *
 * @param {{
 *   materialId: string,
 *   currentValue: number,
 *   updatedAt?: number,
 *   userId?: string | null,
 *   displayName?: string | null,
 * }} input
 */
export function p2UpsertMaterial({ materialId, currentValue, updatedAt, userId = null, displayName = null }) {
  const id = String(materialId || "").trim();
  if (!id) throw new Error("p2UpsertMaterial requires materialId");
  const value = Math.max(0, Math.floor(Number(currentValue) || 0));
  const now = Number.isFinite(Number(updatedAt)) ? Math.floor(Number(updatedAt)) : Date.now();
  const uid = userId ? String(userId) : null;
  const dn = displayName ? String(displayName) : null;

  return db().transaction(() => {
    db()
      .prepare(
        `INSERT INTO p2_materials_current (material_id, current_value, updated_at, updated_by_user_id, updated_by_display_name)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(material_id) DO UPDATE SET
           current_value = excluded.current_value,
           updated_at = excluded.updated_at,
           updated_by_user_id = excluded.updated_by_user_id,
           updated_by_display_name = excluded.updated_by_display_name`
      )
      .run(id, value, now, uid, dn);
    const info = db()
      .prepare(
        `INSERT INTO p2_materials_history (material_id, current_value, updated_at, updated_by_user_id, updated_by_display_name)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(id, value, now, uid, dn);
    return { historyId: Number(info.lastInsertRowid), materialId: id, currentValue: value, updatedAt: now };
  })();
}

/** Latest values for every tracked material as `{ [materialId]: currentValue }`. */
export function p2GetAllCurrent() {
  const rows = db()
    .prepare(
      `SELECT material_id AS materialId,
              current_value AS currentValue,
              updated_at AS updatedAt,
              updated_by_user_id AS updatedByUserId,
              updated_by_display_name AS updatedByDisplayName
       FROM p2_materials_current
       ORDER BY material_id`
    )
    .all();
  const currentById = {};
  for (const r of rows) currentById[r.materialId] = r.currentValue;
  return { rows, currentById };
}

export function p2GetHistory({ limit = 200, materialId } = {}) {
  const cap = Math.max(1, Math.min(2000, Math.floor(Number(limit) || 200)));
  if (materialId) {
    return db()
      .prepare(
        `SELECT id, material_id AS materialId, current_value AS currentValue, updated_at AS updatedAt,
                updated_by_user_id AS updatedByUserId, updated_by_display_name AS updatedByDisplayName
         FROM p2_materials_history WHERE material_id = ?
         ORDER BY updated_at DESC, id DESC LIMIT ?`
      )
      .all(String(materialId), cap);
  }
  return db()
    .prepare(
      `SELECT id, material_id AS materialId, current_value AS currentValue, updated_at AS updatedAt,
              updated_by_user_id AS updatedByUserId, updated_by_display_name AS updatedByDisplayName
       FROM p2_materials_history
       ORDER BY updated_at DESC, id DESC LIMIT ?`
    )
    .all(cap);
}

// ============================================================
// User profiles — public API
// ============================================================

function profileRowToPublic(row) {
  if (!row) return null;
  return {
    userId: row.user_id,
    displayName: row.display_name || "",
    mainCharacterName: row.main_character_name || null,
    pictureFilename: row.picture_filename || null,
    pictureMime: row.picture_mime || null,
    pictureSizeBytes: row.picture_size_bytes != null ? Number(row.picture_size_bytes) : null,
    pictureEtag: row.picture_etag || null,
    pictureUpdatedAt: row.picture_updated_at != null ? Number(row.picture_updated_at) : null,
    updatedAt: Number(row.updated_at) || 0,
  };
}

/** Fetch one profile by Discord user id, or null when no row exists yet. */
export function profileGetByUserId(userId) {
  const uid = String(userId || "").trim();
  if (!uid) return null;
  const row = db().prepare(`SELECT * FROM user_profiles WHERE user_id = ?`).get(uid);
  return profileRowToPublic(row);
}

/** Fetch many profiles in one round trip (used by leaderboard / Hall of Fame). */
export function profileGetByUserIds(userIds) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : []).map((x) => String(x || "").trim()).filter(Boolean))];
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(",");
  const rows = db()
    .prepare(`SELECT * FROM user_profiles WHERE user_id IN (${placeholders})`)
    .all(...ids);
  return rows.map(profileRowToPublic);
}

/**
 * Every profile that has a non-empty `main_character_name`. Used by the
 * character-name fallback endpoint — the table is small (per-user, opt-in
 * upload) so loading the full list is cheap, and the caller normalises
 * names in JS to match the same rules as Raid Helper / WCL keys.
 */
export function profileGetAllWithMainCharacter() {
  const rows = db()
    .prepare(
      `SELECT * FROM user_profiles
       WHERE main_character_name IS NOT NULL AND TRIM(main_character_name) <> ''`
    )
    .all();
  return rows.map(profileRowToPublic);
}

/** Every profile that has an uploaded picture. Used to build a name-keyed
 *  fallback index for the leaderboard when a row has no Discord id yet. */
export function profileGetAllWithPicture() {
  const rows = db()
    .prepare(
      `SELECT * FROM user_profiles
       WHERE picture_filename IS NOT NULL AND TRIM(picture_filename) <> ''`
    )
    .all();
  return rows.map(profileRowToPublic);
}

/**
 * Update profile picture metadata. Pass `pictureFilename: null` to clear.
 * Bytes are written separately by the route handler (server.js owns disk I/O
 * so the DB module stays pure metadata).
 */
export function profileSetPicture({
  userId,
  displayName,
  pictureFilename,
  pictureMime,
  pictureSizeBytes,
  pictureEtag,
  updatedAt,
}) {
  const uid = String(userId || "").trim();
  if (!uid) throw new Error("profileSetPicture requires userId");
  const dn = String(displayName || "").trim();
  const now = Number.isFinite(Number(updatedAt)) ? Math.floor(Number(updatedAt)) : Date.now();
  const filename = pictureFilename ? String(pictureFilename) : null;
  const mime = pictureMime ? String(pictureMime) : null;
  const size = Number.isFinite(Number(pictureSizeBytes)) ? Math.floor(Number(pictureSizeBytes)) : null;
  const etag = pictureEtag ? String(pictureEtag) : null;
  const action = filename ? "upsert" : "delete-picture";

  return db().transaction(() => {
    db()
      .prepare(
        `INSERT INTO user_profiles
           (user_id, display_name, main_character_name, picture_filename, picture_mime, picture_size_bytes, picture_etag, picture_updated_at, updated_at)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           display_name = COALESCE(NULLIF(excluded.display_name, ''), user_profiles.display_name),
           picture_filename = excluded.picture_filename,
           picture_mime = excluded.picture_mime,
           picture_size_bytes = excluded.picture_size_bytes,
           picture_etag = excluded.picture_etag,
           picture_updated_at = excluded.picture_updated_at,
           updated_at = excluded.updated_at`
      )
      .run(uid, dn, filename, mime, size, etag, filename ? now : null, now);
    db()
      .prepare(
        `INSERT INTO user_profile_history
           (user_id, display_name, action, main_character_name, picture_filename, picture_mime, picture_size_bytes, picture_etag, submitted_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)`
      )
      .run(uid, dn, action, filename, mime, size, etag, now);
    // Dual-write to the canonical identity layer so users.picture_filename
    // stays fresh between migration script runs. Only updates a row that
    // already exists — we don't create canonical users from a profile-only
    // event (no RH name available here).
    db()
      .prepare(
        `UPDATE users SET
           picture_filename = ?,
           picture_mime = ?,
           picture_size_bytes = ?,
           picture_etag = ?,
           picture_updated_at = ?,
           display_name = COALESCE(NULLIF(?, ''), display_name),
           is_authenticated = 1,
           last_seen_at = ?
         WHERE discord_user_id = ?`
      )
      .run(filename, mime, size, etag, filename ? now : null, dn, now, uid);
    return profileGetByUserId(uid);
  })();
}

/** Persist the user's chosen "main" WoW character name. Pass null/'' to clear. */
export function profileSetMainCharacter({ userId, displayName, mainCharacterName, updatedAt }) {
  const uid = String(userId || "").trim();
  if (!uid) throw new Error("profileSetMainCharacter requires userId");
  const dn = String(displayName || "").trim();
  const main = mainCharacterName ? String(mainCharacterName).trim().slice(0, 64) : null;
  const now = Number.isFinite(Number(updatedAt)) ? Math.floor(Number(updatedAt)) : Date.now();

  return db().transaction(() => {
    db()
      .prepare(
        `INSERT INTO user_profiles (user_id, display_name, main_character_name, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           display_name = COALESCE(NULLIF(excluded.display_name, ''), user_profiles.display_name),
           main_character_name = excluded.main_character_name,
           updated_at = excluded.updated_at`
      )
      .run(uid, dn, main, now);
    db()
      .prepare(
        `INSERT INTO user_profile_history
           (user_id, display_name, action, main_character_name, submitted_at)
         VALUES (?, ?, 'set-main', ?, ?)`
      )
      .run(uid, dn, main, now);
    // Dual-write to the canonical identity layer when we already have a
    // matching user row. Idempotent — re-runs against the same target
    // produce the same is_main flags.
    const canonical = db()
      .prepare(`SELECT id FROM users WHERE discord_user_id = ?`)
      .get(uid);
    if (canonical?.id) {
      const userId = Number(canonical.id);
      let mainCharacterId = null;
      if (main) {
        const character = characterUpsert({
          userId,
          characterName: main,
          discoveredVia: "profile-main",
          source: "dualwrite:profile-set-main",
          updatedAt: now,
        });
        mainCharacterId = character.id;
      }
      userSetMainCharacter({
        userId,
        characterId: mainCharacterId,
        source: "dualwrite:profile-set-main",
        updatedAt: now,
      });
    }
    return profileGetByUserId(uid);
  })();
}

export function profileGetHistory({ limit = 200, userId } = {}) {
  const cap = Math.max(1, Math.min(2000, Math.floor(Number(limit) || 200)));
  if (userId) {
    return db()
      .prepare(
        `SELECT id, user_id AS userId, display_name AS displayName, action,
                main_character_name AS mainCharacterName, picture_filename AS pictureFilename,
                picture_mime AS pictureMime, picture_size_bytes AS pictureSizeBytes,
                picture_etag AS pictureEtag, submitted_at AS submittedAt
         FROM user_profile_history WHERE user_id = ?
         ORDER BY submitted_at DESC, id DESC LIMIT ?`
      )
      .all(String(userId), cap);
  }
  return db()
    .prepare(
      `SELECT id, user_id AS userId, display_name AS displayName, action,
              main_character_name AS mainCharacterName, picture_filename AS pictureFilename,
              picture_mime AS pictureMime, picture_size_bytes AS pictureSizeBytes,
              picture_etag AS pictureEtag, submitted_at AS submittedAt
       FROM user_profile_history
       ORDER BY submitted_at DESC, id DESC LIMIT ?`
    )
    .all(cap);
}

function wowForeverRowToPublic(row) {
  if (!row) return null;
  return {
    userId: String(row.user_id),
    displayName: String(row.display_name || ""),
    avatar: String(row.avatar || ""),
    characterName: String(row.character_name || ""),
    race: String(row.race || ""),
    faction: String(row.faction || ""),
    gender: String(row.gender || ""),
    classId: String(row.class || ""),
    role: String(row.role || ""),
    specId: String(row.spec || ""),
    updatedAt: Number(row.updated_at) || 0,
  };
}

export function wowForeverGetByUserId(userId) {
  const uid = String(userId || "").trim();
  if (!uid) return null;
  const row = db().prepare(`SELECT * FROM wow_forever_picks WHERE user_id = ?`).get(uid);
  return wowForeverRowToPublic(row);
}

export function wowForeverListAll() {
  const rows = db()
    .prepare(
      `SELECT * FROM wow_forever_picks
       ORDER BY faction ASC, class ASC, updated_at DESC`
    )
    .all();
  return rows.map(wowForeverRowToPublic);
}

export function wowForeverUpsert({
  userId,
  displayName,
  avatar,
  characterName,
  race,
  faction,
  gender,
  classId,
  role,
  specId,
  updatedAt,
}) {
  const uid = String(userId || "").trim();
  if (!uid) throw new Error("wowForeverUpsert requires userId");
  const now = Number.isFinite(Number(updatedAt)) ? Math.floor(Number(updatedAt)) : Date.now();
  db()
    .prepare(
      `INSERT INTO wow_forever_picks
         (user_id, display_name, avatar, character_name, race, faction, gender, class, role, spec, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         display_name = COALESCE(NULLIF(excluded.display_name, ''), wow_forever_picks.display_name),
         avatar = excluded.avatar,
         character_name = excluded.character_name,
         race = excluded.race,
         faction = excluded.faction,
         gender = excluded.gender,
         class = excluded.class,
         role = excluded.role,
         spec = excluded.spec,
         updated_at = excluded.updated_at`
    )
    .run(
      uid,
      String(displayName || "").trim(),
      String(avatar || "").trim(),
      String(characterName || "").trim(),
      String(race || "").trim(),
      String(faction || "").trim(),
      String(gender || "").trim(),
      String(classId || "").trim(),
      String(role || "").trim(),
      String(specId || "").trim(),
      now
    );
  return wowForeverGetByUserId(uid);
}

export function wowForeverDeleteByUserId(userId) {
  const uid = String(userId || "").trim();
  if (!uid) return false;
  const info = db().prepare(`DELETE FROM wow_forever_picks WHERE user_id = ?`).run(uid);
  if (Number(info?.changes) > 0) {
    wowForeverRaidRosterRemoveUser(uid);
  }
  return Number(info?.changes) > 0;
}

function wowForeverClaimRowToPublic(row) {
  if (!row) return null;
  return {
    nameKey: String(row.name_key || ""),
    userId: String(row.user_id || ""),
    characterName: String(row.character_name || ""),
    role: String(row.role || "twink") === "main" ? "main" : "twink",
    classId: String(row.class_id || ""),
    raceId: String(row.race_id || ""),
    level: Number(row.level) || 0,
    displayName: String(row.display_name || ""),
    avatar: String(row.avatar || ""),
    claimedAt: Number(row.claimed_at) || 0,
  };
}

export function wowForeverClaimsListAll() {
  const rows = db()
    .prepare(
      `SELECT * FROM wow_forever_character_claims
       ORDER BY role ASC, claimed_at DESC`
    )
    .all();
  return rows.map(wowForeverClaimRowToPublic);
}

export function wowForeverClaimsListByUserId(userId) {
  const uid = String(userId || "").trim();
  if (!uid) return [];
  const rows = db()
    .prepare(
      `SELECT * FROM wow_forever_character_claims
       WHERE user_id = ?
       ORDER BY CASE role WHEN 'main' THEN 0 ELSE 1 END, claimed_at DESC`
    )
    .all(uid);
  return rows.map(wowForeverClaimRowToPublic);
}

export function wowForeverClaimGetByNameKey(nameKey) {
  const key = normalizeForeverNameKey(nameKey);
  if (!key) return null;
  const row = db().prepare(`SELECT * FROM wow_forever_character_claims WHERE name_key = ?`).get(key);
  return wowForeverClaimRowToPublic(row);
}

/**
 * Claim or update a Forever guild character for a Discord user.
 * Enforces unique name_key and at most one main per user.
 */
export function wowForeverClaimUpsert({
  userId,
  displayName,
  avatar,
  characterName,
  role = "twink",
  classId = "",
  raceId = "",
  level = 0,
  claimedAt,
}) {
  const uid = String(userId || "").trim();
  const name = String(characterName || "").trim();
  const nameKey = normalizeForeverNameKey(name);
  const claimRole = String(role || "").trim() === "main" ? "main" : "twink";
  if (!uid) throw new Error("wowForeverClaimUpsert requires userId");
  if (!nameKey) throw new Error("Character name is required");

  const existing = db().prepare(`SELECT * FROM wow_forever_character_claims WHERE name_key = ?`).get(nameKey);
  if (existing && String(existing.user_id) !== uid) {
    const err = new Error("That character is already claimed by another Discord user");
    err.code = "CLAIM_TAKEN";
    throw err;
  }

  const now = Number.isFinite(Number(claimedAt)) ? Math.floor(Number(claimedAt)) : Date.now();
  const tx = db().transaction(() => {
    if (claimRole === "main") {
      db()
        .prepare(
          `UPDATE wow_forever_character_claims
           SET role = 'twink'
           WHERE user_id = ? AND role = 'main' AND name_key != ?`
        )
        .run(uid, nameKey);
    }
    db()
      .prepare(
        `INSERT INTO wow_forever_character_claims
           (name_key, user_id, character_name, role, class_id, race_id, level, display_name, avatar, claimed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(name_key) DO UPDATE SET
           user_id = excluded.user_id,
           character_name = excluded.character_name,
           role = excluded.role,
           class_id = excluded.class_id,
           race_id = excluded.race_id,
           level = excluded.level,
           display_name = COALESCE(NULLIF(excluded.display_name, ''), wow_forever_character_claims.display_name),
           avatar = COALESCE(NULLIF(excluded.avatar, ''), wow_forever_character_claims.avatar),
           claimed_at = excluded.claimed_at`
      )
      .run(
        nameKey,
        uid,
        name,
        claimRole,
        String(classId || "").trim(),
        String(raceId || "").trim(),
        Number(level) || 0,
        String(displayName || "").trim(),
        String(avatar || "").trim(),
        now
      );
  });
  tx();
  return wowForeverClaimGetByNameKey(nameKey);
}

export function wowForeverClaimSetMain({ userId, nameKey }) {
  const uid = String(userId || "").trim();
  const key = normalizeForeverNameKey(nameKey);
  if (!uid || !key) throw new Error("userId and character are required");
  const row = db().prepare(`SELECT * FROM wow_forever_character_claims WHERE name_key = ?`).get(key);
  if (!row || String(row.user_id) !== uid) {
    const err = new Error("You do not own that character claim");
    err.code = "CLAIM_NOT_OWNED";
    throw err;
  }
  const tx = db().transaction(() => {
    db()
      .prepare(`UPDATE wow_forever_character_claims SET role = 'twink' WHERE user_id = ? AND role = 'main'`)
      .run(uid);
    db().prepare(`UPDATE wow_forever_character_claims SET role = 'main' WHERE name_key = ?`).run(key);
  });
  tx();
  return wowForeverClaimsListByUserId(uid);
}

function foreverLevelMilestoneRowToPublic(row) {
  if (!row) return null;
  return {
    nameKey: String(row.name_key || ""),
    characterName: String(row.character_name || ""),
    characterId: row.character_id != null ? Number(row.character_id) : null,
    level: Number(row.level) || 0,
    hitAt: Number(row.hit_at) || 0,
    userId: String(row.user_id || ""),
    classId: String(row.class_id || ""),
    className: String(row.class_name || ""),
    raceId: String(row.race_id || ""),
    raceName: String(row.race_name || ""),
  };
}

function foreverLevelMilestonesMirrorPath(dataDir) {
  const base = String(dataDir || (dbPath ? path.dirname(dbPath) : "") || "").trim();
  return base ? path.join(base, "forever-level-milestones.json") : "";
}

function readForeverLevelMilestoneSource(filePath) {
  try {
    if (!filePath || !existsSync(filePath)) return [];
    const parsed = JSON.parse(readFileSync(filePath, "utf8"));
    const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.milestones) ? parsed.milestones : [];
    return rows
      .map((row) => ({
        nameKey: normalizeForeverNameKey(row?.nameKey || row?.name_key || row?.characterName || row?.character_name),
        characterName: String(row?.characterName || row?.character_name || "").trim(),
        characterId:
          row?.characterId != null || row?.character_id != null
            ? Number(row.characterId ?? row.character_id)
            : null,
        level: Number(row?.level) || 0,
        hitAt: Number(row?.hitAt ?? row?.hit_at) || 0,
        userId: String(row?.userId || row?.user_id || "").trim(),
        classId: String(row?.classId || row?.class_id || "").trim(),
        className: String(row?.className || row?.class_name || "").trim(),
        raceId: String(row?.raceId || row?.race_id || "").trim(),
        raceName: String(row?.raceName || row?.race_name || "").trim(),
      }))
      .filter((row) => row.nameKey && row.characterName && row.level > 0 && row.hitAt > 0);
  } catch (error) {
    console.warn("[forever-level-60] failed reading", filePath, error?.message || error);
    return [];
  }
}

/**
 * Upsert a milestone while keeping the earliest hit_at forever.
 * Later roster scans may refresh names/class/race, but never move the timestamp forward.
 */
function foreverLevelMilestoneUpsertKeepEarliest(row) {
  const nameKey = normalizeForeverNameKey(row?.nameKey || row?.characterName);
  const characterName = String(row?.characterName || "").trim();
  const level = Number(row?.level) || 0;
  const hitAt = Number(row?.hitAt) || 0;
  if (!nameKey || !characterName || level <= 0 || hitAt <= 0) return { inserted: false, changed: false };

  const characterId =
    row?.characterId != null && Number.isFinite(Number(row.characterId)) ? Number(row.characterId) : null;
  const userId = String(row?.userId || "").trim();
  const classId = String(row?.classId || "").trim();
  const className = String(row?.className || "").trim();
  const raceId = String(row?.raceId || "").trim();
  const raceName = String(row?.raceName || "").trim();

  const existing =
    db()
      .prepare(`SELECT * FROM forever_level_milestones WHERE name_key = ? AND level = ?`)
      .get(nameKey, level) ||
    (characterId != null
      ? db()
          .prepare(
            `SELECT * FROM forever_level_milestones
             WHERE character_id = ? AND level = ?
             ORDER BY hit_at ASC LIMIT 1`
          )
          .get(characterId, level)
      : null);

  if (!existing) {
    db()
      .prepare(
        `INSERT INTO forever_level_milestones
           (name_key, character_name, character_id, level, hit_at, user_id, class_id, class_name, race_id, race_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(nameKey, characterName, characterId, level, hitAt, userId, classId, className, raceId, raceName);
    return { inserted: true, changed: true };
  }

  const keptHitAt = Math.min(Number(existing.hit_at) || hitAt, hitAt);
  const nextNameKey = nameKey || String(existing.name_key || "");
  const info = db()
    .prepare(
      `UPDATE forever_level_milestones
       SET name_key = ?,
           character_name = ?,
           character_id = COALESCE(?, character_id),
           hit_at = ?,
           user_id = CASE WHEN ? != '' THEN ? ELSE user_id END,
           class_id = CASE WHEN ? != '' THEN ? ELSE class_id END,
           class_name = CASE WHEN ? != '' THEN ? ELSE class_name END,
           race_id = CASE WHEN ? != '' THEN ? ELSE race_id END,
           race_name = CASE WHEN ? != '' THEN ? ELSE race_name END
       WHERE name_key = ? AND level = ?`
    )
    .run(
      nextNameKey,
      characterName || existing.character_name,
      characterId,
      keptHitAt,
      userId,
      userId,
      classId,
      classId,
      className,
      className,
      raceId,
      raceId,
      raceName,
      raceName,
      existing.name_key,
      level
    );

  return {
    inserted: false,
    changed: Number(info?.changes) > 0,
  };
}

function persistForeverLevelMilestonesMirror() {
  const mirrorPath = foreverLevelMilestonesMirrorPath();
  if (!mirrorPath) return;
  const rows = db()
    .prepare(
      `SELECT name_key, character_name, character_id, level, hit_at, user_id, class_id, class_name, race_id, race_name
       FROM forever_level_milestones
       ORDER BY level ASC, hit_at ASC, character_name ASC`
    )
    .all()
    .map((row) => foreverLevelMilestoneRowToPublic(row));
  writeFileSync(mirrorPath, `${JSON.stringify({ milestones: rows }, null, 2)}\n`, "utf8");
}

/** Load seed + runtime mirror into SQLite, always keeping the earliest hit_at. */
function hydrateForeverLevelMilestones(dataDir) {
  const sources = [
    ...readForeverLevelMilestoneSource(FOREVER_LEVEL_MILESTONES_SEED_PATH),
    ...readForeverLevelMilestoneSource(foreverLevelMilestonesMirrorPath(dataDir)),
  ];
  if (!sources.length) return;
  const tx = db().transaction((rows) => {
    for (const row of rows) foreverLevelMilestoneUpsertKeepEarliest(row);
  });
  tx(sources);
  persistForeverLevelMilestonesMirror();
}

/**
 * Record first-observed hits at a level threshold.
 * hit_at is sticky: first sighting wins; later scans never move it forward.
 * @param {Array<object>} members guild roster members with level/nameKey/…
 * @param {{ level?: number, hitAt?: number }} [opts]
 * @returns {number} newly inserted rows this call
 */
export function foreverLevelMilestonesRecordMany(members, { level = 60, hitAt = Date.now() } = {}) {
  const threshold = Number(level) || 60;
  const when = Number(hitAt) || Date.now();
  let inserted = 0;
  let touched = false;
  const tx = db().transaction((list) => {
    for (const member of list || []) {
      const memberLevel = Number(member?.level) || 0;
      if (memberLevel < threshold) continue;
      const nameKey = String(member?.nameKey || "").trim();
      const characterName = String(member?.characterName || "").trim();
      if (!nameKey || !characterName) continue;
      const result = foreverLevelMilestoneUpsertKeepEarliest({
        nameKey,
        characterName,
        characterId: member?.characterId,
        level: threshold,
        hitAt: when,
        userId: String(member?.userId || member?.discord?.userId || "").trim(),
        classId: String(member?.classId || "").trim(),
        className: String(member?.className || "").trim(),
        raceId: String(member?.raceId || "").trim(),
        raceName: String(member?.raceName || "").trim(),
      });
      if (result.inserted) inserted += 1;
      if (result.changed || result.inserted) touched = true;
    }
  });
  tx(members);
  if (touched) {
    try {
      persistForeverLevelMilestonesMirror();
    } catch (error) {
      console.warn("[forever-level-60] mirror save failed:", error?.message || error);
    }
  }
  return inserted;
}

/** Chronological first-to-level list (place = order of hit_at). */
export function foreverLevelMilestonesList(level = 60) {
  const threshold = Number(level) || 60;
  const rows = db()
    .prepare(
      `SELECT * FROM forever_level_milestones
       WHERE level = ?
       ORDER BY hit_at ASC, character_name ASC`
    )
    .all(threshold);
  return rows.map((row, index) => ({
    ...foreverLevelMilestoneRowToPublic(row),
    place: index + 1,
  }));
}

export function wowForeverClaimRelease({ userId, nameKey }) {
  const uid = String(userId || "").trim();
  const key = normalizeForeverNameKey(nameKey);
  if (!uid || !key) return false;
  const row = db().prepare(`SELECT * FROM wow_forever_character_claims WHERE name_key = ?`).get(key);
  if (!row || String(row.user_id) !== uid) {
    const err = new Error("You do not own that character claim");
    err.code = "CLAIM_NOT_OWNED";
    throw err;
  }
  const info = db().prepare(`DELETE FROM wow_forever_character_claims WHERE name_key = ?`).run(key);
  return Number(info?.changes) > 0;
}

function parseReagentsJson(raw) {
  try {
    const parsed = JSON.parse(String(raw || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function craftRecipeCacheRowToPublic(row) {
  if (!row) return null;
  return {
    recipeId: Number(row.recipe_id) || 0,
    recipeName: String(row.recipe_name || ""),
    profession: String(row.profession || ""),
    craftedItemId: row.crafted_item_id != null ? Number(row.crafted_item_id) : null,
    craftedItemName: String(row.crafted_item_name || ""),
    reagents: parseReagentsJson(row.reagents_json),
    namespace: String(row.namespace || ""),
    fetchedAt: Number(row.fetched_at) || 0,
  };
}

export function craftRecipeCacheGet(recipeId) {
  const id = Number(recipeId);
  if (!Number.isFinite(id) || id <= 0) return null;
  const row = db().prepare(`SELECT * FROM craft_recipe_cache WHERE recipe_id = ?`).get(id);
  return craftRecipeCacheRowToPublic(row);
}

export function craftRecipeCacheGetMany(recipeIds) {
  const ids = [...new Set((recipeIds || []).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))];
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(",");
  const rows = db()
    .prepare(`SELECT * FROM craft_recipe_cache WHERE recipe_id IN (${placeholders})`)
    .all(...ids);
  return rows.map(craftRecipeCacheRowToPublic);
}

export function craftRecipeCacheUpsert({
  recipeId,
  recipeName = "",
  profession = "",
  craftedItemId = null,
  craftedItemName = "",
  reagents = [],
  namespace = "",
  fetchedAt,
}) {
  const id = Number(recipeId);
  if (!Number.isFinite(id) || id <= 0) throw new Error("craftRecipeCacheUpsert requires recipeId");
  const now = Number.isFinite(Number(fetchedAt)) ? Math.floor(Number(fetchedAt)) : Date.now();
  const reagentsJson = JSON.stringify(Array.isArray(reagents) ? reagents : []);
  db()
    .prepare(
      `INSERT INTO craft_recipe_cache
         (recipe_id, recipe_name, profession, crafted_item_id, crafted_item_name, reagents_json, namespace, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(recipe_id) DO UPDATE SET
         recipe_name = COALESCE(NULLIF(excluded.recipe_name, ''), craft_recipe_cache.recipe_name),
         profession = COALESCE(NULLIF(excluded.profession, ''), craft_recipe_cache.profession),
         crafted_item_id = COALESCE(excluded.crafted_item_id, craft_recipe_cache.crafted_item_id),
         crafted_item_name = COALESCE(NULLIF(excluded.crafted_item_name, ''), craft_recipe_cache.crafted_item_name),
         reagents_json = excluded.reagents_json,
         namespace = COALESCE(NULLIF(excluded.namespace, ''), craft_recipe_cache.namespace),
         fetched_at = excluded.fetched_at`
    )
    .run(
      id,
      String(recipeName || "").trim(),
      String(profession || "").trim(),
      craftedItemId != null && Number.isFinite(Number(craftedItemId)) ? Number(craftedItemId) : null,
      String(craftedItemName || "").trim(),
      reagentsJson,
      String(namespace || "").trim(),
      now
    );
  return craftRecipeCacheGet(id);
}

/** Search cached recipes for Market Hall demand/offer pickers. */
export function craftRecipeCacheSearch(query = "", limit = 40) {
  const q = String(query || "").trim().toLowerCase();
  const lim = Math.max(1, Math.min(80, Number(limit) || 40));
  if (!q) {
    const rows = db()
      .prepare(
        `SELECT * FROM craft_recipe_cache
         ORDER BY crafted_item_name ASC, recipe_name ASC
         LIMIT ?`
      )
      .all(lim);
    return rows.map(craftRecipeCacheRowToPublic);
  }
  const like = `%${q.replace(/[%_]/g, "")}%`;
  const rows = db()
    .prepare(
      `SELECT * FROM craft_recipe_cache
       WHERE lower(crafted_item_name) LIKE ? OR lower(recipe_name) LIKE ? OR lower(profession) LIKE ?
       ORDER BY crafted_item_name ASC, recipe_name ASC
       LIMIT ?`
    )
    .all(like, like, like, lim);
  return rows.map(craftRecipeCacheRowToPublic);
}

function craftMarketSellerRowToPublic(row) {
  if (!row) return null;
  return {
    userId: String(row.user_id || ""),
    displayName: String(row.display_name || ""),
    storeName: String(row.store_name || ""),
    storeCharacterName: String(row.store_character_name || ""),
    storeProfession: String(row.store_profession || ""),
    enabled: Boolean(row.enabled),
    updatedAt: Number(row.updated_at) || 0,
  };
}

export function craftMarketSellerGet(userId) {
  const uid = String(userId || "").trim();
  if (!uid) return null;
  const row = db().prepare(`SELECT * FROM craft_market_sellers WHERE user_id = ?`).get(uid);
  return craftMarketSellerRowToPublic(row);
}

/** Funny Forever stall names from character + profession. */
export function generateCraftMarketStoreName(characterName, profession) {
  const full = String(characterName || "").trim() || "Unknown";
  const parts = full.split(/\s+/).filter(Boolean);
  const first = parts[0] || full;
  const last = parts.length > 1 ? parts[parts.length - 1] : first;
  const prof = String(profession || "").trim() || "Crafting";
  const templatesByProfession = {
    Alchemy: [
      `${first}'s Questionable Concoctions`,
      `${last} Elixirs & Mild Explosions`,
      `The Bubbling ${first}`,
      `${first}'s Potion Panic`,
      `Cauldron of ${last}`,
    ],
    Blacksmithing: [
      `${first}'s Bangin' Anvil`,
      `${last} Iron & Bad Decisions`,
      `Sparks of ${first}`,
      `${first}'s Hammer Time`,
      `The Singed ${last}`,
    ],
    Enchanting: [
      `${first}'s Dusty Disenchantments`,
      `${last} Rune Rumours`,
      `Sparkles & ${first}`,
      `${first}'s Slightly Magical Mart`,
      `The Glowing ${last}`,
    ],
    Engineering: [
      `${first}'s Boom Boutique`,
      `${last} Gizmos Gone Wild`,
      `Please Stand Back — ${first}`,
      `${first}'s Unstable Inventions`,
      `The Ticking ${last}`,
    ],
    Herbalism: [
      `${first}'s Leafy Loot`,
      `${last} Petals & Panic`,
      `Herb Habit of ${first}`,
      `${first}'s Overgrown Stall`,
      `The Weedy ${last}`,
    ],
    Leatherworking: [
      `${first}'s Soft Spot Leather`,
      `${last} Hides & High Fives`,
      `Stitch & ${first}`,
      `${first}'s Snug Armor Shop`,
      `The Stretchy ${last}`,
    ],
    Mining: [
      `${first}'s Diggy Diggy Hole`,
      `${last} Ore or Nothing`,
      `Pickaxe of ${first}`,
      `${first}'s Rock Bottom Goods`,
      `The Clanging ${last}`,
    ],
    Skinning: [
      `${first}'s Fashionably Flayed`,
      `${last} Pelts & Politeness`,
      `Knife Skills of ${first}`,
      `${first}'s Hide & Seek`,
      `The Fuzzy ${last}`,
    ],
    Tailoring: [
      `${first}'s Threadbare Treasures`,
      `${last} Silk & Sass`,
      `Needlework of ${first}`,
      `${first}'s Fancy Pants Emporium`,
      `The Snazzy ${last}`,
    ],
    Cooking: [
      `${first}'s Questionable Cuisine`,
      `${last} Snacks & Surprises`,
      `Campfire of ${first}`,
      `${first}'s Slightly Edible Emporium`,
      `The Sizzling ${last}`,
    ],
    Fishing: [
      `${first}'s Hook, Line & Sinker`,
      `${last} Fishy Business`,
      `Reel Deals by ${first}`,
      `${first}'s Bait & Switch`,
      `The Slippery ${last}`,
    ],
    "First Aid": [
      `${first}'s Bandage Boutique`,
      `${last} Splints & Sympathy`,
      `Emergency ${first}`,
      `${first}'s Ouch Emporium`,
      `The Tender ${last}`,
    ],
  };
  const pool = templatesByProfession[prof] || [
    `${first}'s ${prof} Shack`,
    `${last} ${prof} Emporium`,
    `The ${prof} of ${first}`,
    `${first}'s Slightly Legit ${prof}`,
  ];
  return pool[Math.floor(Math.random() * pool.length)];
}

export function craftMarketSellerUpsert({
  userId,
  displayName = "",
  enabled = true,
  storeName,
  storeCharacterName,
  storeProfession,
}) {
  const uid = String(userId || "").trim();
  if (!uid) throw new Error("craftMarketSellerUpsert requires userId");
  const now = Date.now();
  const existing = craftMarketSellerGet(uid);
  const nextStoreName =
    storeName != null
      ? String(storeName || "").trim()
      : String(existing?.storeName || "").trim();
  const nextStoreCharacter =
    storeCharacterName != null
      ? String(storeCharacterName || "").trim()
      : String(existing?.storeCharacterName || "").trim();
  const nextStoreProfession =
    storeProfession != null
      ? String(storeProfession || "").trim()
      : String(existing?.storeProfession || "").trim();
  db()
    .prepare(
      `INSERT INTO craft_market_sellers
         (user_id, display_name, store_name, store_character_name, store_profession, enabled, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         display_name = COALESCE(NULLIF(excluded.display_name, ''), craft_market_sellers.display_name),
         store_name = CASE
           WHEN excluded.store_name != '' THEN excluded.store_name
           ELSE craft_market_sellers.store_name
         END,
         store_character_name = CASE
           WHEN excluded.store_character_name != '' THEN excluded.store_character_name
           ELSE craft_market_sellers.store_character_name
         END,
         store_profession = CASE
           WHEN excluded.store_profession != '' THEN excluded.store_profession
           ELSE craft_market_sellers.store_profession
         END,
         enabled = excluded.enabled,
         updated_at = excluded.updated_at`
    )
    .run(
      uid,
      String(displayName || "").trim(),
      nextStoreName,
      nextStoreCharacter,
      nextStoreProfession,
      enabled ? 1 : 0,
      now
    );
  return craftMarketSellerGet(uid);
}

function craftMarketOfferRowToPublic(row) {
  if (!row) return null;
  return {
    id: Number(row.id) || 0,
    userId: String(row.user_id || ""),
    characterName: String(row.character_name || ""),
    nameKey: String(row.name_key || ""),
    profession: String(row.profession || ""),
    recipeId: Number(row.recipe_id) || 0,
    recipeName: String(row.recipe_name || ""),
    craftedItemId: row.crafted_item_id != null ? Number(row.crafted_item_id) : null,
    craftedItemName: String(row.crafted_item_name || ""),
    createdAt: Number(row.created_at) || 0,
  };
}

export function craftMarketOffersListByUserId(userId) {
  const uid = String(userId || "").trim();
  if (!uid) return [];
  const rows = db()
    .prepare(`SELECT * FROM craft_market_offers WHERE user_id = ? ORDER BY profession ASC, recipe_name ASC`)
    .all(uid);
  return rows.map(craftMarketOfferRowToPublic);
}

export function craftMarketOfferGetById(offerId) {
  const id = Number(offerId);
  if (!Number.isFinite(id) || id <= 0) return null;
  const row = db().prepare(`SELECT * FROM craft_market_offers WHERE id = ?`).get(id);
  return craftMarketOfferRowToPublic(row);
}

export function craftMarketOfferGetByUserAndRecipe(userId, recipeId) {
  const uid = String(userId || "").trim();
  const rid = Number(recipeId);
  if (!uid || !Number.isFinite(rid) || rid <= 0) return null;
  const row = db()
    .prepare(`SELECT * FROM craft_market_offers WHERE user_id = ? AND recipe_id = ?`)
    .get(uid, rid);
  return craftMarketOfferRowToPublic(row);
}

/** Upsert a single offer row for a user (used when claiming a Demand). */
export function craftMarketOfferUpsertOne({ userId, offer }) {
  const uid = String(userId || "").trim();
  const recipeId = Number(offer?.recipeId);
  if (!uid || !Number.isFinite(recipeId) || recipeId <= 0) {
    throw new Error("craftMarketOfferUpsertOne requires userId and recipeId");
  }
  const now = Date.now();
  db()
    .prepare(
      `INSERT INTO craft_market_offers
         (user_id, character_name, name_key, profession, recipe_id, recipe_name, crafted_item_id, crafted_item_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, recipe_id) DO UPDATE SET
         character_name = COALESCE(NULLIF(excluded.character_name, ''), craft_market_offers.character_name),
         name_key = COALESCE(NULLIF(excluded.name_key, ''), craft_market_offers.name_key),
         profession = COALESCE(NULLIF(excluded.profession, ''), craft_market_offers.profession),
         recipe_name = COALESCE(NULLIF(excluded.recipe_name, ''), craft_market_offers.recipe_name),
         crafted_item_id = COALESCE(excluded.crafted_item_id, craft_market_offers.crafted_item_id),
         crafted_item_name = COALESCE(NULLIF(excluded.crafted_item_name, ''), craft_market_offers.crafted_item_name)`
    )
    .run(
      uid,
      String(offer?.characterName || "").trim(),
      String(offer?.nameKey || "").trim(),
      String(offer?.profession || "").trim(),
      recipeId,
      String(offer?.recipeName || "").trim(),
      offer?.craftedItemId != null && Number.isFinite(Number(offer.craftedItemId))
        ? Number(offer.craftedItemId)
        : null,
      String(offer?.craftedItemName || "").trim(),
      now
    );
  return craftMarketOfferGetByUserAndRecipe(uid, recipeId);
}

export function craftMarketOffersListPublic() {
  const rows = db()
    .prepare(
      `SELECT o.*,
              s.display_name AS seller_display_name,
              s.store_name AS seller_store_name,
              s.store_character_name AS seller_store_character_name,
              s.store_profession AS seller_store_profession
       FROM craft_market_offers o
       INNER JOIN craft_market_sellers s ON s.user_id = o.user_id AND s.enabled = 1
       ORDER BY o.profession ASC, o.crafted_item_name ASC, o.recipe_name ASC`
    )
    .all();
  return rows.map((row) => ({
    ...craftMarketOfferRowToPublic(row),
    sellerDisplayName: String(row.seller_display_name || ""),
    storeName: String(row.seller_store_name || ""),
    storeCharacterName: String(row.seller_store_character_name || ""),
    storeProfession: String(row.seller_store_profession || ""),
  }));
}

/**
 * Replace the caller's published offers with the given recipe rows.
 * @param {{ userId: string, offers: Array<object> }} input
 */
export function craftMarketOffersReplaceForUser({ userId, offers }) {
  const uid = String(userId || "").trim();
  if (!uid) throw new Error("craftMarketOffersReplaceForUser requires userId");
  const list = Array.isArray(offers) ? offers : [];
  const now = Date.now();
  const tx = db().transaction(() => {
    db().prepare(`DELETE FROM craft_market_offers WHERE user_id = ?`).run(uid);
    const insert = db().prepare(
      `INSERT INTO craft_market_offers
         (user_id, character_name, name_key, profession, recipe_id, recipe_name, crafted_item_id, crafted_item_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const seen = new Set();
    for (const offer of list) {
      const recipeId = Number(offer?.recipeId);
      if (!Number.isFinite(recipeId) || recipeId <= 0 || seen.has(recipeId)) continue;
      seen.add(recipeId);
      insert.run(
        uid,
        String(offer?.characterName || "").trim(),
        String(offer?.nameKey || "").trim(),
        String(offer?.profession || "").trim(),
        recipeId,
        String(offer?.recipeName || "").trim(),
        offer?.craftedItemId != null && Number.isFinite(Number(offer.craftedItemId))
          ? Number(offer.craftedItemId)
          : null,
        String(offer?.craftedItemName || "").trim(),
        now
      );
    }
  });
  tx();
  return craftMarketOffersListByUserId(uid);
}

function craftMarketRequestRowToPublic(row) {
  if (!row) return null;
  return {
    id: Number(row.id) || 0,
    offerId: Number(row.offer_id) || 0,
    recipeId: Number(row.recipe_id) || 0,
    crafterUserId: String(row.crafter_user_id || ""),
    buyerUserId: String(row.buyer_user_id || ""),
    status: String(row.status || "open"),
    buyerNote: String(row.buyer_note || ""),
    discordMessageId: String(row.discord_message_id || ""),
    createdAt: Number(row.created_at) || 0,
    updatedAt: Number(row.updated_at) || 0,
    recipeName: row.recipe_name != null ? String(row.recipe_name || "") : undefined,
    craftedItemName: row.crafted_item_name != null ? String(row.crafted_item_name || "") : undefined,
    profession: row.profession != null ? String(row.profession || "") : undefined,
    characterName: row.character_name != null ? String(row.character_name || "") : undefined,
    crafterDisplayName: row.crafter_display_name != null ? String(row.crafter_display_name || "") : undefined,
    buyerDisplayName: row.buyer_display_name != null ? String(row.buyer_display_name || "") : undefined,
  };
}

export function craftMarketRequestGetById(requestId) {
  const id = Number(requestId);
  if (!Number.isFinite(id) || id <= 0) return null;
  const row = db().prepare(`SELECT * FROM craft_market_requests WHERE id = ?`).get(id);
  return craftMarketRequestRowToPublic(row);
}

export function craftMarketRequestsListOpen() {
  const rows = db()
    .prepare(
      `SELECT r.*,
              o.recipe_name, o.crafted_item_name, o.profession, o.character_name,
              cs.display_name AS crafter_display_name,
              bs.display_name AS buyer_display_name
       FROM craft_market_requests r
       LEFT JOIN craft_market_offers o ON o.id = r.offer_id
       LEFT JOIN craft_market_sellers cs ON cs.user_id = r.crafter_user_id
       LEFT JOIN craft_market_sellers bs ON bs.user_id = r.buyer_user_id
       WHERE r.status = 'open'
       ORDER BY r.created_at DESC
       LIMIT 100`
    )
    .all();
  return rows.map(craftMarketRequestRowToPublic);
}

export function craftMarketRequestCreate({
  offerId,
  recipeId,
  crafterUserId,
  buyerUserId,
  buyerNote = "",
}) {
  const oid = Number(offerId);
  const rid = Number(recipeId);
  const crafter = String(crafterUserId || "").trim();
  const buyer = String(buyerUserId || "").trim();
  if (!Number.isFinite(oid) || oid <= 0) throw new Error("offerId is required");
  if (!Number.isFinite(rid) || rid <= 0) throw new Error("recipeId is required");
  if (!crafter || !buyer) throw new Error("crafter and buyer are required");
  if (crafter === buyer) {
    const err = new Error("You cannot request your own craft");
    err.code = "SELF_REQUEST";
    throw err;
  }
  const now = Date.now();
  try {
    const info = db()
      .prepare(
        `INSERT INTO craft_market_requests
           (offer_id, recipe_id, crafter_user_id, buyer_user_id, status, buyer_note, discord_message_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'open', ?, '', ?, ?)`
      )
      .run(oid, rid, crafter, buyer, String(buyerNote || "").trim().slice(0, 280), now, now);
    return craftMarketRequestGetById(info.lastInsertRowid);
  } catch (error) {
    if (String(error?.message || "").includes("UNIQUE") || String(error?.code || "") === "SQLITE_CONSTRAINT_UNIQUE") {
      const err = new Error("You already have an open request for this offer");
      err.code = "REQUEST_EXISTS";
      throw err;
    }
    throw error;
  }
}

export function craftMarketRequestSetDiscordMessageId(requestId, messageId) {
  const id = Number(requestId);
  if (!Number.isFinite(id) || id <= 0) return null;
  db()
    .prepare(
      `UPDATE craft_market_requests
       SET discord_message_id = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(String(messageId || "").trim(), Date.now(), id);
  return craftMarketRequestGetById(id);
}

export function craftMarketRequestSetStatus({ requestId, status, actorUserId }) {
  const id = Number(requestId);
  const next = String(status || "").trim();
  const actor = String(actorUserId || "").trim();
  if (!Number.isFinite(id) || id <= 0) throw new Error("requestId is required");
  if (!["fulfilled", "cancelled"].includes(next)) throw new Error("Invalid status");
  const row = db().prepare(`SELECT * FROM craft_market_requests WHERE id = ?`).get(id);
  if (!row) {
    const err = new Error("Request not found");
    err.code = "NOT_FOUND";
    throw err;
  }
  if (String(row.status) !== "open") {
    const err = new Error("Request is no longer open");
    err.code = "NOT_OPEN";
    throw err;
  }
  const crafter = String(row.crafter_user_id || "");
  const buyer = String(row.buyer_user_id || "");
  if (next === "fulfilled" && actor !== crafter) {
    const err = new Error("Only the crafter can mark a request fulfilled");
    err.code = "FORBIDDEN";
    throw err;
  }
  if (next === "cancelled" && actor !== crafter && actor !== buyer) {
    const err = new Error("Only the buyer or crafter can cancel");
    err.code = "FORBIDDEN";
    throw err;
  }
  db()
    .prepare(`UPDATE craft_market_requests SET status = ?, updated_at = ? WHERE id = ?`)
    .run(next, Date.now(), id);
  // Keep any linked Demand row in sync with the matched request.
  try {
    const demandStatus = next === "fulfilled" ? "fulfilled" : "cancelled";
    db()
      .prepare(
        `UPDATE craft_market_demands
         SET status = ?, updated_at = ?
         WHERE request_id = ? AND status IN ('open', 'claimed')`
      )
      .run(demandStatus, Date.now(), id);
  } catch {
    /* demands table may be fresh / unused */
  }
  return craftMarketRequestGetById(id);
}

function craftMarketDemandRowToPublic(row) {
  if (!row) return null;
  return {
    id: Number(row.id) || 0,
    buyerUserId: String(row.buyer_user_id || ""),
    recipeId: Number(row.recipe_id) || 0,
    recipeName: String(row.recipe_name || ""),
    craftedItemId: row.crafted_item_id != null ? Number(row.crafted_item_id) : null,
    craftedItemName: String(row.crafted_item_name || ""),
    profession: String(row.profession || ""),
    buyerNote: String(row.buyer_note || ""),
    status: String(row.status || "open"),
    crafterUserId: String(row.crafter_user_id || ""),
    offerId: row.offer_id != null ? Number(row.offer_id) || 0 : 0,
    requestId: row.request_id != null ? Number(row.request_id) || 0 : 0,
    discordMessageId: String(row.discord_message_id || ""),
    createdAt: Number(row.created_at) || 0,
    updatedAt: Number(row.updated_at) || 0,
    buyerDisplayName: row.buyer_display_name != null ? String(row.buyer_display_name || "") : undefined,
    crafterDisplayName: row.crafter_display_name != null ? String(row.crafter_display_name || "") : undefined,
  };
}

export function craftMarketDemandGetById(demandId) {
  const id = Number(demandId);
  if (!Number.isFinite(id) || id <= 0) return null;
  const row = db().prepare(`SELECT * FROM craft_market_demands WHERE id = ?`).get(id);
  return craftMarketDemandRowToPublic(row);
}

export function craftMarketDemandsListOpen() {
  const rows = db()
    .prepare(
      `SELECT d.*,
              bs.display_name AS buyer_display_name,
              cs.display_name AS crafter_display_name
       FROM craft_market_demands d
       LEFT JOIN craft_market_sellers bs ON bs.user_id = d.buyer_user_id
       LEFT JOIN craft_market_sellers cs ON cs.user_id = d.crafter_user_id
       WHERE d.status IN ('open', 'claimed')
       ORDER BY
         CASE d.status WHEN 'open' THEN 0 ELSE 1 END ASC,
         d.created_at DESC
       LIMIT 100`
    )
    .all();
  return rows.map(craftMarketDemandRowToPublic);
}

export function craftMarketDemandCreate({
  buyerUserId,
  recipeId,
  recipeName = "",
  craftedItemId = null,
  craftedItemName = "",
  profession = "",
  buyerNote = "",
}) {
  const buyer = String(buyerUserId || "").trim();
  const rid = Number(recipeId);
  if (!buyer) throw new Error("buyerUserId is required");
  if (!Number.isFinite(rid) || rid <= 0) throw new Error("recipeId is required");
  const now = Date.now();
  try {
    const info = db()
      .prepare(
        `INSERT INTO craft_market_demands
           (buyer_user_id, recipe_id, recipe_name, crafted_item_id, crafted_item_name, profession,
            buyer_note, status, crafter_user_id, offer_id, request_id, discord_message_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open', '', NULL, NULL, '', ?, ?)`
      )
      .run(
        buyer,
        rid,
        String(recipeName || "").trim(),
        craftedItemId != null && Number.isFinite(Number(craftedItemId)) ? Number(craftedItemId) : null,
        String(craftedItemName || "").trim(),
        String(profession || "").trim(),
        String(buyerNote || "").trim().slice(0, 280),
        now,
        now
      );
    return craftMarketDemandGetById(info.lastInsertRowid);
  } catch (error) {
    if (String(error?.message || "").includes("UNIQUE") || String(error?.code || "") === "SQLITE_CONSTRAINT_UNIQUE") {
      const err = new Error("You already have an open demand for this item");
      err.code = "DEMAND_EXISTS";
      throw err;
    }
    throw error;
  }
}

export function craftMarketDemandSetDiscordMessageId(demandId, messageId) {
  const id = Number(demandId);
  if (!Number.isFinite(id) || id <= 0) return null;
  db()
    .prepare(
      `UPDATE craft_market_demands
       SET discord_message_id = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(String(messageId || "").trim(), Date.now(), id);
  return craftMarketDemandGetById(id);
}

export function craftMarketDemandClaim({
  demandId,
  crafterUserId,
  offerId,
  requestId,
}) {
  const id = Number(demandId);
  const crafter = String(crafterUserId || "").trim();
  const oid = Number(offerId);
  const rid = Number(requestId);
  if (!Number.isFinite(id) || id <= 0) throw new Error("demandId is required");
  if (!crafter) throw new Error("crafterUserId is required");
  const row = db().prepare(`SELECT * FROM craft_market_demands WHERE id = ?`).get(id);
  if (!row) {
    const err = new Error("Demand not found");
    err.code = "NOT_FOUND";
    throw err;
  }
  if (String(row.status) !== "open") {
    const err = new Error("Demand is no longer open");
    err.code = "NOT_OPEN";
    throw err;
  }
  if (String(row.buyer_user_id) === crafter) {
    const err = new Error("You cannot provide your own demand");
    err.code = "SELF_PROVIDE";
    throw err;
  }
  db()
    .prepare(
      `UPDATE craft_market_demands
       SET status = 'claimed',
           crafter_user_id = ?,
           offer_id = ?,
           request_id = ?,
           updated_at = ?
       WHERE id = ? AND status = 'open'`
    )
    .run(
      crafter,
      Number.isFinite(oid) && oid > 0 ? oid : null,
      Number.isFinite(rid) && rid > 0 ? rid : null,
      Date.now(),
      id
    );
  return craftMarketDemandGetById(id);
}

export function craftMarketDemandSetStatus({ demandId, status, actorUserId }) {
  const id = Number(demandId);
  const next = String(status || "").trim();
  const actor = String(actorUserId || "").trim();
  if (!Number.isFinite(id) || id <= 0) throw new Error("demandId is required");
  if (!["fulfilled", "cancelled"].includes(next)) throw new Error("Invalid status");
  const row = db().prepare(`SELECT * FROM craft_market_demands WHERE id = ?`).get(id);
  if (!row) {
    const err = new Error("Demand not found");
    err.code = "NOT_FOUND";
    throw err;
  }
  if (!["open", "claimed"].includes(String(row.status))) {
    const err = new Error("Demand is no longer active");
    err.code = "NOT_OPEN";
    throw err;
  }
  const buyer = String(row.buyer_user_id || "");
  const crafter = String(row.crafter_user_id || "");
  if (next === "fulfilled" && actor !== crafter) {
    const err = new Error("Only the crafter can mark a demand fulfilled");
    err.code = "FORBIDDEN";
    throw err;
  }
  if (next === "cancelled" && actor !== buyer && actor !== crafter) {
    const err = new Error("Only the buyer or crafter can cancel");
    err.code = "FORBIDDEN";
    throw err;
  }
  db()
    .prepare(`UPDATE craft_market_demands SET status = ?, updated_at = ? WHERE id = ?`)
    .run(next, Date.now(), id);
  // Cancel linked request if demand is cancelled while claimed.
  if (next === "cancelled" && row.request_id) {
    try {
      db()
        .prepare(
          `UPDATE craft_market_requests
           SET status = 'cancelled', updated_at = ?
           WHERE id = ? AND status = 'open'`
        )
        .run(Date.now(), Number(row.request_id));
    } catch {
      /* ignore */
    }
  }
  if (next === "fulfilled" && row.request_id) {
    try {
      db()
        .prepare(
          `UPDATE craft_market_requests
           SET status = 'fulfilled', updated_at = ?
           WHERE id = ? AND status = 'open'`
        )
        .run(Date.now(), Number(row.request_id));
    } catch {
      /* ignore */
    }
  }
  return craftMarketDemandGetById(id);
}

const WOW_FOREVER_RAID_SLOTS = 20;

function normalizeRaidRosterSlots(raw) {
  const out = Array.from({ length: WOW_FOREVER_RAID_SLOTS }, () => "");
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < WOW_FOREVER_RAID_SLOTS; i += 1) {
    out[i] = String(raw[i] || "").trim();
  }
  return out;
}

function parseRaidRosterSlotsJson(json) {
  try {
    return normalizeRaidRosterSlots(JSON.parse(String(json || "[]")));
  } catch {
    return normalizeRaidRosterSlots([]);
  }
}

export function wowForeverRaidRosterGet() {
  const row = db().prepare(`SELECT * FROM wow_forever_raid_roster WHERE id = 1`).get();
  if (!row) {
    return {
      slots: normalizeRaidRosterSlots([]),
      updatedAt: 0,
      updatedBy: "",
      slotCount: WOW_FOREVER_RAID_SLOTS,
    };
  }
  return {
    slots: parseRaidRosterSlotsJson(row.slots_json),
    updatedAt: Number(row.updated_at) || 0,
    updatedBy: String(row.updated_by || ""),
    slotCount: WOW_FOREVER_RAID_SLOTS,
  };
}

export function wowForeverRaidRosterSave(slots, updatedBy) {
  const normalized = normalizeRaidRosterSlots(slots);
  const seen = new Set();
  for (let i = 0; i < normalized.length; i += 1) {
    const uid = normalized[i];
    if (!uid) continue;
    if (seen.has(uid)) {
      throw new Error("Each raider can only occupy one raid slot");
    }
    seen.add(uid);
  }
  const now = Date.now();
  const by = String(updatedBy || "").trim();
  db()
    .prepare(
      `INSERT INTO wow_forever_raid_roster (id, slots_json, updated_at, updated_by)
       VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         slots_json = excluded.slots_json,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`
    )
    .run(JSON.stringify(normalized), now, by);
  return wowForeverRaidRosterGet();
}

export function wowForeverRaidRosterRemoveUser(userId) {
  const uid = String(userId || "").trim();
  if (!uid) return wowForeverRaidRosterGet();
  const current = wowForeverRaidRosterGet();
  if (!current.slots.includes(uid)) return current;
  const next = current.slots.map((slot) => (slot === uid ? "" : slot));
  return wowForeverRaidRosterSave(next, current.updatedBy || "");
}

// ============================================================
// Canonical identity layer — public API (Phase 1 of canonical-user DB)
// ============================================================

/**
 * Mirror of `server.js#normalizeRaidHelperDisplayKey` — strips "Name/Alt"
 * and a trailing "-Realm" suffix, then lowercases. Kept here so the DB
 * module is self-contained and we can index against this key without
 * importing from server.js.
 */
export function rhNameKey(name) {
  let s = String(name || "")
    .trim()
    .replace(/\u00a0/g, " ");
  const slash = s.indexOf("/");
  if (slash > 0) s = s.slice(0, slash).trim();
  return s
    .replace(/\s*[-–—]\s*[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\-\s]*$/u, "")
    .toLowerCase();
}

function userRowToPublic(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    discordUserId: row.discord_user_id || null,
    raidHelperName: row.raid_helper_name || null,
    raidHelperNameKey: row.raid_helper_name_key || null,
    displayName: row.display_name || null,
    guildRole: row.guild_role || null,
    mainCharacterId: row.main_character_id != null ? Number(row.main_character_id) : null,
    pictureFilename: row.picture_filename || null,
    pictureMime: row.picture_mime || null,
    pictureSizeBytes: row.picture_size_bytes != null ? Number(row.picture_size_bytes) : null,
    pictureEtag: row.picture_etag || null,
    pictureUpdatedAt: row.picture_updated_at != null ? Number(row.picture_updated_at) : null,
    isAuthenticated: row.is_authenticated ? 1 : 0,
    firstSeenAt: Number(row.first_seen_at) || 0,
    lastSeenAt: Number(row.last_seen_at) || 0,
  };
}

function characterRowToPublic(row) {
  if (!row) return null;
  const gs = row.gear_score != null ? Number(row.gear_score) : null;
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    characterName: row.character_name || "",
    characterNameKey: row.character_name_key || "",
    wowClass: row.wow_class || null,
    wowSpec: row.wow_spec || null,
    realm: row.realm || null,
    gearScore: Number.isFinite(gs) ? gs : null,
    gearScoreAt: row.gear_score_at != null ? Number(row.gear_score_at) : null,
    gearScoreSource: row.gear_score_source || null,
    isMain: row.is_main ? 1 : 0,
    discoveredVia: row.discovered_via || "manual",
    firstSeenAt: Number(row.first_seen_at) || 0,
    lastSeenAt: Number(row.last_seen_at) || 0,
  };
}

function appendUserHistory({ userId, action, source = "", row, when }) {
  const at = Number.isFinite(Number(when)) ? Math.floor(Number(when)) : Date.now();
  db()
    .prepare(
      `INSERT INTO users_history
         (user_id, action, discord_user_id, raid_helper_name, display_name, guild_role,
          main_character_id, picture_filename, picture_etag, is_authenticated,
          submitted_at, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      Number(userId),
      String(action),
      row?.discord_user_id ?? null,
      row?.raid_helper_name ?? null,
      row?.display_name ?? null,
      row?.guild_role ?? null,
      row?.main_character_id != null ? Number(row.main_character_id) : null,
      row?.picture_filename ?? null,
      row?.picture_etag ?? null,
      row?.is_authenticated != null ? (row.is_authenticated ? 1 : 0) : null,
      at,
      String(source || "")
    );
}

function appendCharacterHistory({ characterId, userId, action, source = "", row, when }) {
  const at = Number.isFinite(Number(when)) ? Math.floor(Number(when)) : Date.now();
  db()
    .prepare(
      `INSERT INTO user_characters_history
         (character_id, user_id, action, character_name, wow_class, wow_spec, realm,
          is_main, discovered_via, submitted_at, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      Number(characterId),
      Number(userId),
      String(action),
      row?.character_name ?? null,
      row?.wow_class ?? null,
      row?.wow_spec ?? null,
      row?.realm ?? null,
      row?.is_main != null ? (row.is_main ? 1 : 0) : null,
      row?.discovered_via ?? null,
      at,
      String(source || "")
    );
}

/**
 * Look up a user row by Discord id. Returns `null` when there is no row,
 * which is the canonical "this Discord id has never logged in or been seen
 * by an admin sync".
 */
export function userGetByDiscordId(discordUserId) {
  const id = String(discordUserId || "").trim();
  if (!id) return null;
  const row = db().prepare(`SELECT * FROM users WHERE discord_user_id = ?`).get(id);
  return userRowToPublic(row);
}

/** Look up a user row by internal id. */
export function userGetById(userId) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const row = db().prepare(`SELECT * FROM users WHERE id = ?`).get(id);
  return userRowToPublic(row);
}

/** Look up a user row by normalised Raid Helper name key (`rhNameKey`). */
export function userGetByRaidHelperKey(rhKey) {
  const key = String(rhKey || "").trim().toLowerCase();
  if (!key) return null;
  const row = db().prepare(`SELECT * FROM users WHERE raid_helper_name_key = ?`).get(key);
  return userRowToPublic(row);
}

/**
 * Find the user that owns a given WoW character by character name. Match
 * order:
 *   1. Exact `character_name_key` match in `user_characters`.
 *   2. `raid_helper_name_key` on `users`.
 * Returns the joined user row, or `null` if nothing claims this name.
 */
export function userGetByCharacterName(characterName) {
  const raw = String(characterName || "").trim();
  if (!raw) return null;
  const key = rhNameKey(raw);
  if (!key) return null;
  const charHit = db()
    .prepare(
      `SELECT u.* FROM users u
       INNER JOIN user_characters c ON c.user_id = u.id
       WHERE c.character_name_key = ?
       ORDER BY c.is_main DESC, c.last_seen_at DESC
       LIMIT 1`
    )
    .get(key);
  if (charHit) return userRowToPublic(charHit);
  const userHit = db()
    .prepare(`SELECT * FROM users WHERE raid_helper_name_key = ? LIMIT 1`)
    .get(key);
  return userRowToPublic(userHit);
}

/** All users (small table; iterating is cheap for backfills / admin diff). */
export function userListAll() {
  const rows = db().prepare(`SELECT * FROM users ORDER BY id`).all();
  return rows.map(userRowToPublic);
}

/**
 * Count canonical users in the `users` table. This is the authoritative
 * "unique raiders in our database" KPI surfaced on the Raid Performance
 * card — every Discord identity we have on file (discord_user_id and/or
 * raid_helper_name_key set), regardless of whether they have a linked
 * WoW character or a WCL appearance yet.
 */
export function userCount() {
  const row = db().prepare(`SELECT COUNT(*) AS n FROM users`).get();
  return Number(row?.n || 0);
}

/**
 * Upsert a user row. Identity match preference:
 *   1. `discordUserId` (canonical).
 *   2. Existing row keyed by `raidHelperName` if Discord id is unset.
 *   3. Otherwise create a new row.
 *
 * Pass any subset of fields — only provided fields are updated. Returns the
 * post-write row.
 */
export function userUpsert(input) {
  const now = Number.isFinite(Number(input?.updatedAt)) ? Math.floor(Number(input.updatedAt)) : Date.now();
  const discordId = input?.discordUserId ? String(input.discordUserId).trim() : null;
  const rhName = input?.raidHelperName != null ? String(input.raidHelperName) : null;
  const rhKey = rhName != null ? rhNameKey(rhName) || null : null;
  const displayName = input?.displayName != null ? String(input.displayName) : null;
  const guildRole = input?.guildRole != null ? String(input.guildRole) : null;
  const isAuth = input?.isAuthenticated ? 1 : input?.isAuthenticated === false ? 0 : null;
  const source = String(input?.source || "");

  return db().transaction(() => {
    let row = null;
    if (discordId) {
      row = db().prepare(`SELECT * FROM users WHERE discord_user_id = ?`).get(discordId);
    }
    // Adopt an unlinked RH-only row when its name matches and we now know
    // the Discord id. Covers the "Charlie logs in for the first time"
    // case: row(id=3, rh=Charlie, discord=null) becomes row(id=3,
    // rh=Charlie, discord=300) instead of a new id=4.
    if (!row && rhKey) {
      row = db()
        .prepare(`SELECT * FROM users WHERE raid_helper_name_key = ? AND discord_user_id IS NULL LIMIT 1`)
        .get(rhKey);
    }
    if (!row) {
      const info = db()
        .prepare(
          `INSERT INTO users
             (discord_user_id, raid_helper_name, raid_helper_name_key, display_name,
              guild_role, is_authenticated, first_seen_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(discordId, rhName, rhKey, displayName, guildRole, isAuth ? 1 : 0, now, now);
      const id = Number(info.lastInsertRowid);
      const newRow = db().prepare(`SELECT * FROM users WHERE id = ?`).get(id);
      appendUserHistory({ userId: id, action: "create", source, row: newRow, when: now });
      return userRowToPublic(newRow);
    }
    const updates = [];
    const params = [];
    if (discordId && row.discord_user_id !== discordId) {
      updates.push("discord_user_id = ?");
      params.push(discordId);
    }
    if (rhName != null && row.raid_helper_name !== rhName) {
      updates.push("raid_helper_name = ?");
      params.push(rhName);
      updates.push("raid_helper_name_key = ?");
      params.push(rhKey);
    }
    if (displayName != null && row.display_name !== displayName) {
      updates.push("display_name = ?");
      params.push(displayName);
    }
    if (guildRole != null && row.guild_role !== guildRole) {
      updates.push("guild_role = ?");
      params.push(guildRole);
    }
    if (isAuth != null && (row.is_authenticated ? 1 : 0) !== isAuth) {
      updates.push("is_authenticated = ?");
      params.push(isAuth);
    }
    updates.push("last_seen_at = ?");
    params.push(now);
    params.push(Number(row.id));
    db().prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`).run(...params);
    const updated = db().prepare(`SELECT * FROM users WHERE id = ?`).get(Number(row.id));
    appendUserHistory({ userId: Number(row.id), action: "update", source, row: updated, when: now });
    return userRowToPublic(updated);
  })();
}

/** Update an existing canonical user by internal id. Used by admin identity
 * tooling where the row is already selected and the Discord ID itself may be
 * changing. */
export function userUpdateById({ userId, discordUserId, raidHelperName, displayName, guildRole, source = "", updatedAt } = {}) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) throw new Error("userUpdateById requires a positive integer userId");
  const now = Number.isFinite(Number(updatedAt)) ? Math.floor(Number(updatedAt)) : Date.now();
  const discordId = discordUserId != null && String(discordUserId).trim() ? String(discordUserId).trim() : null;
  const rhName = raidHelperName != null ? String(raidHelperName).trim() || null : undefined;
  const rhKey = rhName !== undefined ? (rhName ? rhNameKey(rhName) || null : null) : undefined;
  const display = displayName != null ? String(displayName).trim() || null : undefined;
  const role = guildRole != null ? String(guildRole).trim() || null : undefined;
  return db().transaction(() => {
    const row = db().prepare(`SELECT * FROM users WHERE id = ?`).get(id);
    if (!row) throw new Error("User not found");
    if (discordId && row.discord_user_id !== discordId) {
      const duplicate = db().prepare(`SELECT * FROM users WHERE discord_user_id = ? AND id <> ?`).get(discordId, id);
      if (duplicate) throw new Error(`Discord ID already belongs to user #${duplicate.id}`);
    }
    const updates = [];
    const params = [];
    if (discordUserId !== undefined && (row.discord_user_id || null) !== discordId) {
      updates.push("discord_user_id = ?");
      params.push(discordId);
    }
    if (rhName !== undefined && (row.raid_helper_name || null) !== rhName) {
      updates.push("raid_helper_name = ?", "raid_helper_name_key = ?");
      params.push(rhName, rhKey);
    }
    if (display !== undefined && (row.display_name || null) !== display) {
      updates.push("display_name = ?");
      params.push(display);
    }
    if (role !== undefined && (row.guild_role || null) !== role) {
      updates.push("guild_role = ?");
      params.push(role);
    }
    updates.push("last_seen_at = ?");
    params.push(now, id);
    db().prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`).run(...params);
    const updated = db().prepare(`SELECT * FROM users WHERE id = ?`).get(id);
    appendUserHistory({ userId: id, action: "update", source, row: updated, when: now });
    return userRowToPublic(updated);
  })();
}

/**
 * Add or refresh a (user, character) row. Matched by `(user_id,
 * character_name_key)`; the visible casing in `character_name` is whatever
 * the most recent caller passed. Returns the post-write row.
 */
export function characterUpsert(input) {
  const userId = Number(input?.userId);
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new Error("characterUpsert requires a positive integer userId");
  }
  const characterName = String(input?.characterName || "").trim();
  if (!characterName) throw new Error("characterUpsert requires characterName");
  const key = rhNameKey(characterName);
  if (!key) throw new Error("characterUpsert: characterName normalised to empty key");
  const wowClass = input?.wowClass != null ? String(input.wowClass).trim() || null : null;
  const wowSpec = input?.wowSpec != null ? String(input.wowSpec).trim() || null : null;
  const realm = input?.realm != null ? String(input.realm).trim() || null : null;
  let gearScoreWrite = null;
  let gearScoreSourceWrite = null;
  if (input?.gearScore != null) {
    const gn = Number(input.gearScore);
    if (Number.isFinite(gn) && gn > 0) {
      gearScoreWrite = Math.round(gn);
      gearScoreSourceWrite = String(input?.gearScoreSource || "classic-armory").trim() || "classic-armory";
    }
  }
  const discoveredVia = String(input?.discoveredVia || "manual");
  const isMain = input?.isMain ? 1 : input?.isMain === false ? 0 : null;
  const now = Number.isFinite(Number(input?.updatedAt)) ? Math.floor(Number(input.updatedAt)) : Date.now();
  const source = String(input?.source || "");

  return db().transaction(() => {
    const existing = db()
      .prepare(`SELECT * FROM user_characters WHERE user_id = ? AND character_name_key = ?`)
      .get(userId, key);
    if (!existing) {
      const info = db()
        .prepare(
          `INSERT INTO user_characters
             (user_id, character_name, character_name_key, wow_class, wow_spec, realm,
              gear_score, gear_score_at, gear_score_source,
              is_main, discovered_via, first_seen_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          userId,
          characterName,
          key,
          wowClass,
          wowSpec,
          realm,
          gearScoreWrite,
          gearScoreWrite != null ? now : null,
          gearScoreSourceWrite,
          isMain ? 1 : 0,
          discoveredVia,
          now,
          now
        );
      const id = Number(info.lastInsertRowid);
      const newRow = db().prepare(`SELECT * FROM user_characters WHERE id = ?`).get(id);
      appendCharacterHistory({
        characterId: id,
        userId,
        action: "create",
        source,
        row: newRow,
        when: now,
      });
      return characterRowToPublic(newRow);
    }
    const updates = [];
    const params = [];
    if (existing.character_name !== characterName) {
      updates.push("character_name = ?");
      params.push(characterName);
    }
    if (wowClass != null && existing.wow_class !== wowClass) {
      updates.push("wow_class = ?");
      params.push(wowClass);
    }
    if (wowSpec != null && existing.wow_spec !== wowSpec) {
      updates.push("wow_spec = ?");
      params.push(wowSpec);
    }
    if (realm != null && existing.realm !== realm) {
      updates.push("realm = ?");
      params.push(realm);
    }
    if (isMain != null && (existing.is_main ? 1 : 0) !== isMain) {
      updates.push("is_main = ?");
      params.push(isMain);
    }
    if (gearScoreWrite != null) {
      const prevGs = existing.gear_score != null ? Math.round(Number(existing.gear_score)) : null;
      if (prevGs !== gearScoreWrite) {
        updates.push("gear_score = ?");
        params.push(gearScoreWrite);
        updates.push("gear_score_at = ?");
        params.push(now);
        updates.push("gear_score_source = ?");
        params.push(gearScoreSourceWrite);
      }
    }
    updates.push("last_seen_at = ?");
    params.push(now);
    params.push(Number(existing.id));
    db().prepare(`UPDATE user_characters SET ${updates.join(", ")} WHERE id = ?`).run(...params);
    const updated = db().prepare(`SELECT * FROM user_characters WHERE id = ?`).get(Number(existing.id));
    appendCharacterHistory({
      characterId: Number(existing.id),
      userId,
      action: "update",
      source,
      row: updated,
      when: now,
    });
    return characterRowToPublic(updated);
  })();
}

/** Set / clear the main character for a user. Updates the `is_main` flag on
 *  every linked character so only one is marked main at a time. */
export function userSetMainCharacter({ userId, characterId, source = "", updatedAt }) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) throw new Error("userSetMainCharacter: bad userId");
  const cid = characterId == null ? null : Number(characterId);
  if (cid != null && (!Number.isInteger(cid) || cid <= 0)) {
    throw new Error("userSetMainCharacter: bad characterId");
  }
  const now = Number.isFinite(Number(updatedAt)) ? Math.floor(Number(updatedAt)) : Date.now();
  return db().transaction(() => {
    db().prepare(`UPDATE user_characters SET is_main = 0, last_seen_at = ? WHERE user_id = ?`).run(now, uid);
    if (cid != null) {
      db()
        .prepare(`UPDATE user_characters SET is_main = 1, last_seen_at = ? WHERE id = ? AND user_id = ?`)
        .run(now, cid, uid);
    }
    db().prepare(`UPDATE users SET main_character_id = ?, last_seen_at = ? WHERE id = ?`).run(cid, now, uid);
    const userRow = db().prepare(`SELECT * FROM users WHERE id = ?`).get(uid);
    appendUserHistory({ userId: uid, action: "set-main", source, row: userRow, when: now });
    if (cid != null) {
      const charRow = db().prepare(`SELECT * FROM user_characters WHERE id = ?`).get(cid);
      if (charRow) {
        appendCharacterHistory({
          characterId: cid,
          userId: uid,
          action: "set-main",
          source,
          row: charRow,
          when: now,
        });
      }
    }
    return userRowToPublic(userRow);
  })();
}

/** All characters belonging to one user, ordered main first then most recently seen. */
export function charactersGetByUserId(userId) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return [];
  const rows = db()
    .prepare(
      `SELECT * FROM user_characters
       WHERE user_id = ?
       ORDER BY is_main DESC, last_seen_at DESC`
    )
    .all(uid);
  return rows.map(characterRowToPublic);
}

/** Reverse lookup: every character matching `name_key` (small N — usually 1). */
export function charactersGetByNameKey(nameKey) {
  const key = String(nameKey || "").trim().toLowerCase();
  if (!key) return [];
  const rows = db()
    .prepare(
      `SELECT * FROM user_characters WHERE character_name_key = ? ORDER BY is_main DESC, last_seen_at DESC`
    )
    .all(key);
  return rows.map(characterRowToPublic);
}

/**
 * Every character row across every user, ordered by id. Pass
 * `missingClassOrSpec: true` to restrict to rows where either
 * `wow_class` or `wow_spec` is empty/null — used by the
 * `runSyncCharacterSpecs` worker to avoid hammering external APIs for
 * rows we already have data for.
 *
 * `forCharacterSpecsSync: true` selects rows missing class/spec **or**
 * missing persisted Classic Armory GearScore (`gear_score` null) — useful
 * for one-shot CLI backfills (`scripts/backfill-character-specs.mjs`).
 *
 * `missingGearScoreOnly: true` selects rows where `gear_score` is null
 * (Classic Armory gear sync worker).
 */
export function charactersListAll({
  missingClassOrSpec = false,
  forCharacterSpecsSync = false,
  missingGearScoreOnly = false,
} = {}) {
  let where = "";
  if (missingGearScoreOnly) {
    where = "WHERE gear_score IS NULL";
  } else if (forCharacterSpecsSync) {
    where = `WHERE wow_class IS NULL
         OR TRIM(COALESCE(wow_class, '')) = ''
         OR wow_spec IS NULL
         OR TRIM(COALESCE(wow_spec, '')) = ''
         OR gear_score IS NULL`;
  } else if (missingClassOrSpec) {
    where = `WHERE wow_class IS NULL
         OR TRIM(COALESCE(wow_class, '')) = ''
         OR wow_spec IS NULL
         OR TRIM(COALESCE(wow_spec, '')) = ''`;
  }
  const rows = db()
    .prepare(`SELECT * FROM user_characters ${where} ORDER BY id`)
    .all();
  return rows.map(characterRowToPublic);
}

/** Find every owner of a normalised character name. More than one row means
 * the identity store needs admin cleanup before the name can be canonical. */
export function characterOwnersByName(characterName) {
  const key = rhNameKey(characterName);
  if (!key) return [];
  const rows = db()
    .prepare(
      `SELECT c.*, u.discord_user_id, u.raid_helper_name, u.display_name
         FROM user_characters c
         INNER JOIN users u ON u.id = c.user_id
        WHERE c.character_name_key = ?
        ORDER BY c.is_main DESC, c.last_seen_at DESC, c.id ASC`
    )
    .all(key);
  return rows.map((row) => ({
    ...characterRowToPublic(row),
    owner: {
      id: Number(row.user_id),
      discordUserId: row.discord_user_id || null,
      raidHelperName: row.raid_helper_name || null,
      displayName: row.display_name || null,
    },
  }));
}

/** Move a character row to another canonical user, preserving history. If the
 * target already owns the same character key, the source row is removed. */
export function characterMoveToUser({ characterId, targetUserId, source = "", updatedAt } = {}) {
  const cid = Number(characterId);
  const targetId = Number(targetUserId);
  if (!Number.isInteger(cid) || cid <= 0) throw new Error("characterMoveToUser: bad characterId");
  if (!Number.isInteger(targetId) || targetId <= 0) throw new Error("characterMoveToUser: bad targetUserId");
  const now = Number.isFinite(Number(updatedAt)) ? Math.floor(Number(updatedAt)) : Date.now();
  return db().transaction(() => {
    const charRow = db().prepare(`SELECT * FROM user_characters WHERE id = ?`).get(cid);
    if (!charRow) throw new Error("Character not found");
    const target = db().prepare(`SELECT * FROM users WHERE id = ?`).get(targetId);
    if (!target) throw new Error("Target user not found");
    const duplicate = db()
      .prepare(`SELECT * FROM user_characters WHERE user_id = ? AND character_name_key = ? AND id <> ?`)
      .get(targetId, charRow.character_name_key, cid);
    if (duplicate) {
      db().prepare(`DELETE FROM user_characters WHERE id = ?`).run(cid);
      appendCharacterHistory({
        characterId: cid,
        userId: Number(charRow.user_id),
        action: "remove",
        source,
        row: charRow,
        when: now,
      });
      return characterRowToPublic(duplicate);
    }
    db().prepare(`UPDATE user_characters SET user_id = ?, is_main = 0, last_seen_at = ? WHERE id = ?`).run(targetId, now, cid);
    const moved = db().prepare(`SELECT * FROM user_characters WHERE id = ?`).get(cid);
    appendCharacterHistory({ characterId: cid, userId: targetId, action: "update", source, row: moved, when: now });
    return characterRowToPublic(moved);
  })();
}

/** Replace a user's accepted character list exactly. Existing rows not in the
 * desired list are removed; desired rows are upserted. */
export function userReplaceCharacters({ userId, characters = [], source = "", updatedAt } = {}) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) throw new Error("userReplaceCharacters: bad userId");
  const now = Number.isFinite(Number(updatedAt)) ? Math.floor(Number(updatedAt)) : Date.now();
  const desired = [];
  const seen = new Set();
  for (const raw of Array.isArray(characters) ? characters : []) {
    const row = typeof raw === "string" ? { characterName: raw } : raw;
    const characterName = String(row?.characterName || row?.name || "").trim();
    const key = rhNameKey(characterName);
    if (!characterName || !key || seen.has(key)) continue;
    seen.add(key);
    desired.push({
      characterName,
      key,
      wowClass: row?.wowClass ?? row?.className ?? null,
      wowSpec: row?.wowSpec ?? row?.specName ?? null,
      realm: row?.realm ?? null,
      discoveredVia: row?.discoveredVia || "manual",
      isMain: Boolean(row?.isMain),
    });
  }
  return db().transaction(() => {
    const existing = db().prepare(`SELECT * FROM user_characters WHERE user_id = ?`).all(uid);
    const desiredKeys = new Set(desired.map((row) => row.key));
    for (const row of existing) {
      if (desiredKeys.has(row.character_name_key)) continue;
      db().prepare(`DELETE FROM user_characters WHERE id = ?`).run(row.id);
      appendCharacterHistory({
        characterId: Number(row.id),
        userId: uid,
        action: "remove",
        source,
        row,
        when: now,
      });
    }
    const out = [];
    for (const row of desired) {
      out.push(
        characterUpsert({
          userId: uid,
          characterName: row.characterName,
          wowClass: row.wowClass,
          wowSpec: row.wowSpec,
          realm: row.realm,
          discoveredVia: row.discoveredVia,
          isMain: row.isMain,
          source,
          updatedAt: now,
        })
      );
    }
    return out;
  })();
}

/** Merge one canonical user into another. Characters are moved first, then
 * source metadata is retained in history and the source row is deleted. */
export function userMergeInto({ sourceUserId, targetUserId, source = "", updatedAt } = {}) {
  const fromId = Number(sourceUserId);
  const toId = Number(targetUserId);
  if (!Number.isInteger(fromId) || fromId <= 0) throw new Error("userMergeInto: bad sourceUserId");
  if (!Number.isInteger(toId) || toId <= 0) throw new Error("userMergeInto: bad targetUserId");
  if (fromId === toId) throw new Error("Cannot merge a user into itself");
  const now = Number.isFinite(Number(updatedAt)) ? Math.floor(Number(updatedAt)) : Date.now();
  return db().transaction(() => {
    const sourceRow = db().prepare(`SELECT * FROM users WHERE id = ?`).get(fromId);
    const targetRow = db().prepare(`SELECT * FROM users WHERE id = ?`).get(toId);
    if (!sourceRow) throw new Error("Source user not found");
    if (!targetRow) throw new Error("Target user not found");
    const characters = db().prepare(`SELECT * FROM user_characters WHERE user_id = ?`).all(fromId);
    for (const charRow of characters) {
      const duplicate = db()
        .prepare(`SELECT * FROM user_characters WHERE user_id = ? AND character_name_key = ?`)
        .get(toId, charRow.character_name_key);
      if (duplicate) {
        db().prepare(`DELETE FROM user_characters WHERE id = ?`).run(charRow.id);
        appendCharacterHistory({
          characterId: Number(charRow.id),
          userId: fromId,
          action: "remove",
          source,
          row: charRow,
          when: now,
        });
      } else {
        db().prepare(`UPDATE user_characters SET user_id = ?, is_main = 0, last_seen_at = ? WHERE id = ?`).run(toId, now, charRow.id);
        const moved = db().prepare(`SELECT * FROM user_characters WHERE id = ?`).get(charRow.id);
        appendCharacterHistory({ characterId: Number(charRow.id), userId: toId, action: "update", source, row: moved, when: now });
      }
    }
    for (const table of ["raid_attendance", "death_totals", "badge_state", "raid_appearances", "latest_raid_parse_summary"]) {
      db().prepare(`UPDATE OR IGNORE ${table} SET user_id = ? WHERE user_id = ?`).run(toId, fromId);
      db().prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(fromId);
    }
    for (const table of ["mvp_awards", "first_clear_participants", "best_time_roster", "loot_awards"]) {
      db().prepare(`UPDATE ${table} SET user_id = ? WHERE user_id = ?`).run(toId, fromId);
    }
    db().prepare(`DELETE FROM users WHERE id = ?`).run(fromId);
    appendUserHistory({ userId: toId, action: "merge", source, row: targetRow, when: now });
    return userRowToPublic(db().prepare(`SELECT * FROM users WHERE id = ?`).get(toId));
  })();
}

/** Update profile picture metadata + history on the canonical `users` row.
 *  Mirrors `profileSetPicture` for the legacy `user_profiles` table — kept
 *  separate while both tables coexist during the migration. */
export function userSetPicture(input) {
  const userId = Number(input?.userId);
  if (!Number.isInteger(userId) || userId <= 0) throw new Error("userSetPicture: bad userId");
  const filename = input?.pictureFilename ? String(input.pictureFilename) : null;
  const mime = input?.pictureMime ? String(input.pictureMime) : null;
  const size = Number.isFinite(Number(input?.pictureSizeBytes))
    ? Math.floor(Number(input.pictureSizeBytes))
    : null;
  const etag = input?.pictureEtag ? String(input.pictureEtag) : null;
  const now = Number.isFinite(Number(input?.updatedAt)) ? Math.floor(Number(input.updatedAt)) : Date.now();
  const source = String(input?.source || "");
  return db().transaction(() => {
    db()
      .prepare(
        `UPDATE users SET
           picture_filename = ?,
           picture_mime = ?,
           picture_size_bytes = ?,
           picture_etag = ?,
           picture_updated_at = ?,
           last_seen_at = ?
         WHERE id = ?`
      )
      .run(filename, mime, size, etag, filename ? now : null, now, userId);
    const userRow = db().prepare(`SELECT * FROM users WHERE id = ?`).get(userId);
    appendUserHistory({
      userId,
      action: filename ? "set-picture" : "clear-picture",
      source,
      row: userRow,
      when: now,
    });
    return userRowToPublic(userRow);
  })();
}

/** Recent identity history (audit feed). */
export function userGetHistory({ limit = 200, userId } = {}) {
  const cap = Math.max(1, Math.min(2000, Math.floor(Number(limit) || 200)));
  if (userId) {
    return db()
      .prepare(
        `SELECT id, user_id AS userId, action, discord_user_id AS discordUserId,
                raid_helper_name AS raidHelperName, display_name AS displayName,
                guild_role AS guildRole, main_character_id AS mainCharacterId,
                picture_filename AS pictureFilename, picture_etag AS pictureEtag,
                is_authenticated AS isAuthenticated, submitted_at AS submittedAt,
                source
         FROM users_history WHERE user_id = ?
         ORDER BY submitted_at DESC, id DESC LIMIT ?`
      )
      .all(Number(userId), cap);
  }
  return db()
    .prepare(
      `SELECT id, user_id AS userId, action, discord_user_id AS discordUserId,
              raid_helper_name AS raidHelperName, display_name AS displayName,
              guild_role AS guildRole, main_character_id AS mainCharacterId,
              picture_filename AS pictureFilename, picture_etag AS pictureEtag,
              is_authenticated AS isAuthenticated, submitted_at AS submittedAt,
              source
       FROM users_history
       ORDER BY submitted_at DESC, id DESC LIMIT ?`
    )
    .all(cap);
}

/**
 * One-shot helper for the migration script + sync workers. Upserts the
 * user, then upserts every character name in `characterNames`, then sets
 * `mainCharacterName` as main if provided. All in a single transaction.
 */
export function userUpsertWithCharacters(input) {
  const characterNames = Array.isArray(input?.characterNames) ? input.characterNames : [];
  const mainCharacterName = input?.mainCharacterName ? String(input.mainCharacterName).trim() : "";
  const source = String(input?.source || "");
  const now = Number.isFinite(Number(input?.updatedAt)) ? Math.floor(Number(input.updatedAt)) : Date.now();
  return db().transaction(() => {
    const user = userUpsert({ ...input, updatedAt: now });
    let mainCharacterId = null;
    for (const raw of characterNames) {
      const name = String(raw || "").trim();
      if (!name) continue;
      const isMain = mainCharacterName ? rhNameKey(name) === rhNameKey(mainCharacterName) : false;
      const character = characterUpsert({
        userId: user.id,
        characterName: name,
        discoveredVia: input?.discoveredVia || "rh-signup",
        source,
        updatedAt: now,
      });
      if (isMain) mainCharacterId = character.id;
    }
    if (mainCharacterName && !mainCharacterId) {
      const character = characterUpsert({
        userId: user.id,
        characterName: mainCharacterName,
        discoveredVia: input?.discoveredVia || "profile-main",
        source,
        updatedAt: now,
      });
      mainCharacterId = character.id;
    }
    if (mainCharacterId) {
      userSetMainCharacter({ userId: user.id, characterId: mainCharacterId, source, updatedAt: now });
    }
    return userGetById(user.id);
  })();
}

// ============================================================
// Phase 2 — SQL-backed name-resolution replacements
// ============================================================

/**
 * Replacement for the legacy `listLinkedWowCharactersForDiscordUserId`.
 * Returns an ordered, de-duplicated list of WoW character names belonging
 * to a Discord user. Order priority (matches the legacy heuristic):
 *   1. Main character (`is_main = 1`)
 *   2. Other linked characters in `user_characters`, most-recently-seen first
 *   3. The user's `raid_helper_name` if not already in the list
 *   4. (Fallback) names linked under any `users` row matching by RH key
 *      derived from `displayName`, when the Discord id has no row yet.
 */
export function identityListLinkedCharacterNames({ discordUserId, displayName } = {}) {
  const id = String(discordUserId || "").trim();
  const out = [];
  const seen = new Set();
  const push = (raw) => {
    const name = String(raw || "").trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(name);
  };

  let user = null;
  if (id) user = userGetByDiscordId(id);
  if (user) {
    const characters = charactersGetByUserId(user.id);
    for (const c of characters) {
      if (c.isMain) push(c.characterName);
    }
    for (const c of characters) push(c.characterName);
    if (user.raidHelperName) push(user.raidHelperName);
  }

  if (!out.length) {
    const dnKey = rhNameKey(String(displayName || ""));
    if (dnKey) {
      const fallbackUser = userGetByRaidHelperKey(dnKey);
      if (fallbackUser) {
        const characters = charactersGetByUserId(fallbackUser.id);
        for (const c of characters) {
          if (c.isMain) push(c.characterName);
        }
        for (const c of characters) push(c.characterName);
        if (fallbackUser.raidHelperName) push(fallbackUser.raidHelperName);
      }
      // Also match against any character-name-key (e.g. user logged in with
      // a Discord nick that happens to equal a known WoW character name).
      const charHits = charactersGetByNameKey(dnKey);
      for (const ch of charHits) {
        const owner = userGetById(ch.userId);
        if (!owner) continue;
        const allChars = charactersGetByUserId(owner.id);
        for (const c of allChars) push(c.characterName);
        if (owner.raidHelperName) push(owner.raidHelperName);
      }
    }
  }

  return out;
}

/**
 * Resolve profile-picture metadata for a list of WoW character names. Used
 * by `/api/profiles/by-character-names` so the leaderboard can show portrait
 * overrides for raiders we know via WCL but who haven't logged in via
 * Discord yet (and therefore have no `discordUserId` on their row).
 *
 * Returns an object keyed by the *original* requested name with the same
 * shape as the legacy endpoint: `{ userId, mainCharacterName, pictureUrl }`
 * plus an extra `dbUserId` (canonical `users.id`) so callers can switch off
 * Discord-id lookups in Phase 2.2.
 */
export function identityResolveProfilesByCharacterNames(names) {
  const namesIn = (Array.isArray(names) ? names : [])
    .map((n) => String(n || "").trim())
    .filter(Boolean)
    .slice(0, 200);
  if (!namesIn.length) return {};

  // Build wanted key -> first original name (so we can return the same
  // casing the caller asked about, like the legacy endpoint did).
  const wantedKeys = new Map();
  for (const name of namesIn) {
    const key = rhNameKey(name);
    if (!key || wantedKeys.has(key)) continue;
    wantedKeys.set(key, name);
  }
  if (!wantedKeys.size) return {};

  const placeholders = [...wantedKeys.keys()].map(() => "?").join(",");
  const wantedKeyArr = [...wantedKeys.keys()];

  // One query: every (character_name_key, picture_filename) pair where the
  // owning user has a picture. Picks main character first when multiple
  // characters of the same user could match (rare but possible).
  const rows = db()
    .prepare(
      `SELECT
         u.id              AS userId,
         u.discord_user_id AS discordUserId,
         u.picture_filename AS pictureFilename,
         u.picture_etag     AS pictureEtag,
         u.picture_updated_at AS pictureUpdatedAt,
         c.character_name   AS characterName,
         c.character_name_key AS characterNameKey,
         c.is_main          AS isMain
       FROM user_characters c
       INNER JOIN users u ON u.id = c.user_id
       WHERE u.picture_filename IS NOT NULL
         AND TRIM(u.picture_filename) <> ''
         AND c.character_name_key IN (${placeholders})

       UNION ALL

       SELECT
         u.id              AS userId,
         u.discord_user_id AS discordUserId,
         u.picture_filename AS pictureFilename,
         u.picture_etag     AS pictureEtag,
         u.picture_updated_at AS pictureUpdatedAt,
         u.raid_helper_name AS characterName,
         u.raid_helper_name_key AS characterNameKey,
         0                  AS isMain
       FROM users u
       WHERE u.picture_filename IS NOT NULL
         AND TRIM(u.picture_filename) <> ''
         AND u.raid_helper_name_key IN (${placeholders})`
    )
    .all(...wantedKeyArr, ...wantedKeyArr);

  // Pick the best row per wanted key — main character beats alt, alt beats
  // RH-name match. Stable ordering for equal scores.
  const scoreOf = (r) => (r.isMain ? 2 : r.characterName && r.characterNameKey === r.characterName.toLowerCase() ? 1 : 1);
  const bestByKey = new Map();
  for (const r of rows) {
    const k = String(r.characterNameKey || "").toLowerCase();
    if (!k) continue;
    const prev = bestByKey.get(k);
    if (!prev || scoreOf(r) > scoreOf(prev)) bestByKey.set(k, r);
  }

  const out = {};
  for (const [key, originalName] of wantedKeys.entries()) {
    const row = bestByKey.get(key);
    if (!row?.pictureFilename) continue;
    out[originalName] = {
      userId: row.discordUserId || null,
      dbUserId: Number(row.userId),
      mainCharacterName: row.isMain ? row.characterName : null,
      pictureUrl: row.discordUserId
        ? `/api/profile/picture/${encodeURIComponent(row.discordUserId)}?v=${row.pictureEtag || row.pictureUpdatedAt || 0}`
        : `/api/profile/picture/by-user/${row.userId}?v=${row.pictureEtag || row.pictureUpdatedAt || 0}`,
    };
  }
  return out;
}

/**
 * Build the full RH-key -> Discord-id map used by
 * `buildActiveRosterPlayersForGuild` to attach `discordUserId` onto roster
 * rows. Single SQL query; one row per `(character_name_key, discord_user_id)`
 * and `(raid_helper_name_key, discord_user_id)` pair.
 */
export function identityResolveDiscordIdsByRhKey() {
  const out = new Map();
  const remember = (key, id) => {
    if (!key || !id) return;
    if (!out.has(key)) out.set(key, id);
  };
  const charRows = db()
    .prepare(
      `SELECT u.discord_user_id AS discordUserId, c.character_name_key AS key
       FROM user_characters c
       INNER JOIN users u ON u.id = c.user_id
       WHERE u.discord_user_id IS NOT NULL`
    )
    .all();
  for (const r of charRows) remember(r.key, r.discordUserId);
  const userRows = db()
    .prepare(
      `SELECT discord_user_id AS discordUserId, raid_helper_name_key AS key
       FROM users
       WHERE discord_user_id IS NOT NULL AND raid_helper_name_key IS NOT NULL`
    )
    .all();
  for (const r of userRows) remember(r.key, r.discordUserId);
  return out;
}

/**
 * Resolve a single canonical character name for one Discord user. Mirror of
 * the legacy `resolveLinkedWowCharacterByDiscordUserId`. Picks the main
 * character if set, else the most-recently-seen linked character, else the
 * RH name. Returns `null` when nothing is known.
 */
export function identityResolveCharacterByDiscordId(discordUserId) {
  const id = String(discordUserId || "").trim();
  if (!id) return null;
  const user = userGetByDiscordId(id);
  if (!user) return null;
  const characters = charactersGetByUserId(user.id);
  const main = characters.find((c) => c.isMain);
  if (main?.characterName) return main.characterName;
  if (characters[0]?.characterName) return characters[0].characterName;
  if (user.raidHelperName) return user.raidHelperName;
  return null;
}

/**
 * Resolve the most-recently-known Raid Helper signup name for a Discord
 * user. Mirror of the legacy `resolveRaidHelperNameByDiscordUserId` (sync
 * variant). Returns `""` when nothing is known.
 */
export function identityResolveRaidHelperNameByDiscordId(discordUserId) {
  const id = String(discordUserId || "").trim();
  if (!id) return "";
  const user = userGetByDiscordId(id);
  return user?.raidHelperName || "";
}

// ============================================================
// Phase 3 — small JSON stores: helpers + bulk replace-from-state
// ============================================================
//
// Every helper here is designed to dual-write the in-memory state owned by
// `server.js` into SQLite without changing the JSON contract. Each
// `replaceXxxFromState` is called from the matching `persistXxx()` JSON
// writer and rebuilds the table from scratch in one transaction. Tables
// are small (votes / opt-ins / send logs) so a full replace per persist
// is the simplest correctness story; if traffic ever grew we'd switch to
// per-row upserts.

/** Replace `mvp_votes` from an in-memory `{ votes: Array<row> }` snapshot. */
export function mvpVotesReplaceFromState(state) {
  const votes = Array.isArray(state?.votes) ? state.votes : [];
  return db().transaction(() => {
    db().prepare(`DELETE FROM mvp_votes`).run();
    if (!votes.length) return { rows: 0 };
    const stmt = db().prepare(
      `INSERT INTO mvp_votes (round_key, user_id, candidate_name, raid_code, raid_start_time, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(round_key, user_id) DO UPDATE SET
         candidate_name = excluded.candidate_name,
         raid_code = excluded.raid_code,
         raid_start_time = excluded.raid_start_time,
         updated_at = excluded.updated_at`
    );
    let rows = 0;
    for (const v of votes) {
      const roundKey = String(v?.roundKey || "").trim();
      const userId = String(v?.userId || "").trim();
      const candidateName = String(v?.candidateName || "").trim();
      if (!roundKey || !userId || !candidateName) continue;
      stmt.run(
        roundKey,
        userId,
        candidateName,
        String(v?.raidCode || ""),
        Number(v?.raidStartTime || 0),
        Number(v?.createdAt || Date.now()),
        Number(v?.updatedAt || Date.now())
      );
      rows += 1;
    }
    return { rows };
  })();
}

/** Read every MVP vote — used by the hall-of-fame computation. */
export function mvpVotesGetAll() {
  return db()
    .prepare(
      `SELECT round_key AS roundKey, user_id AS userId, candidate_name AS candidateName,
              raid_code AS raidCode, raid_start_time AS raidStartTime,
              created_at AS createdAt, updated_at AS updatedAt
       FROM mvp_votes`
    )
    .all();
}

/**
 * Replace `mvp_awards` with the supplied list of winners (one row per
 * closed round). Idempotent — re-running with the same input produces the
 * same rows but refreshes `awarded_at`. Designed to be called from the
 * voting persist hook + a server-boot backfill, so the leaderboard's
 * "MVP hall of fame" badge can resolve straight from SQLite without
 * touching the live HoF pipeline.
 *
 * @param {{
 *   awards: Array<{
 *     roundKey: string,
 *     userId: number | null,
 *     characterName: string,
 *     raidCode?: string | null,
 *     raidStartTime?: number | null,
 *     winnerVotes?: number,
 *   }>,
 *   when?: number,
 * }} input
 */
export function mvpAwardsReplaceAll({ awards, when } = {}) {
  const list = Array.isArray(awards) ? awards : [];
  const now = Number.isFinite(Number(when)) ? Math.floor(Number(when)) : Date.now();
  return db().transaction(() => {
    db().prepare(`DELETE FROM mvp_awards`).run();
    if (!list.length) return { rows: 0 };
    const stmt = db().prepare(
      `INSERT INTO mvp_awards
         (round_key, user_id, character_name, raid_code, raid_start_time, winner_votes, awarded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(round_key) DO UPDATE SET
         user_id = excluded.user_id,
         character_name = excluded.character_name,
         raid_code = excluded.raid_code,
         raid_start_time = excluded.raid_start_time,
         winner_votes = excluded.winner_votes,
         awarded_at = excluded.awarded_at`
    );
    let rows = 0;
    for (const a of list) {
      const roundKey = String(a?.roundKey || "").trim();
      const characterName = String(a?.characterName || "").trim();
      if (!roundKey || !characterName) continue;
      const userId = Number.isInteger(Number(a?.userId)) && Number(a.userId) > 0 ? Number(a.userId) : null;
      const raidCode = a?.raidCode ? String(a.raidCode) : null;
      const raidStartTime = Number.isFinite(Number(a?.raidStartTime)) ? Math.floor(Number(a.raidStartTime)) : null;
      const winnerVotes = Math.max(0, Math.floor(Number(a?.winnerVotes) || 0));
      stmt.run(roundKey, userId, characterName, raidCode, raidStartTime, winnerVotes, now);
      rows += 1;
    }
    return { rows };
  })();
}

/** Map of canonical `userId` → number of MVP awards. Used by the leaderboard. */
export function mvpAwardsCountsByUser() {
  const rows = db()
    .prepare(
      `SELECT user_id AS userId, COUNT(*) AS n
         FROM mvp_awards
        WHERE user_id IS NOT NULL
        GROUP BY user_id`
    )
    .all();
  const out = new Map();
  for (const r of rows) {
    const uid = Number(r?.userId);
    if (Number.isInteger(uid) && uid > 0) out.set(uid, Number(r.n || 0));
  }
  return out;
}

/** Read every MVP award for one canonical user (newest first). */
export function mvpAwardsGetByUserId(userId) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return [];
  return db()
    .prepare(
      `SELECT round_key AS roundKey, user_id AS userId, character_name AS characterName,
              raid_code AS raidCode, raid_start_time AS raidStartTime,
              winner_votes AS winnerVotes, awarded_at AS awardedAt
         FROM mvp_awards
        WHERE user_id = ?
        ORDER BY (CASE WHEN raid_start_time IS NULL THEN 0 ELSE raid_start_time END) DESC`
    )
    .all(uid);
}

/** Read every MVP award row. Used by diagnostics and admin UIs. */
export function mvpAwardsGetAll() {
  return db()
    .prepare(
      `SELECT round_key AS roundKey, user_id AS userId, character_name AS characterName,
              raid_code AS raidCode, raid_start_time AS raidStartTime,
              winner_votes AS winnerVotes, awarded_at AS awardedAt
         FROM mvp_awards
        ORDER BY (CASE WHEN raid_start_time IS NULL THEN 0 ELSE raid_start_time END) DESC`
    )
    .all();
}

/**
 * Replace `dm_subscribers` + `dm_notified_events` from the in-memory
 * `{ subscribersByUserId, notifiedEventIds }` snapshot.
 */
export function dmSubscribersReplaceFromState(state) {
  const subsIn = state?.subscribersByUserId && typeof state.subscribersByUserId === "object" ? state.subscribersByUserId : {};
  const notifiedIn = Array.isArray(state?.notifiedEventIds) ? state.notifiedEventIds : [];
  return db().transaction(() => {
    db().prepare(`DELETE FROM dm_subscribers`).run();
    db().prepare(`DELETE FROM dm_notified_events`).run();
    let subRows = 0;
    const subStmt = db().prepare(
      `INSERT INTO dm_subscribers (user_id, username, global_name, subscribed, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         username = excluded.username,
         global_name = excluded.global_name,
         subscribed = excluded.subscribed,
         updated_at = excluded.updated_at`
    );
    for (const [userIdRaw, row] of Object.entries(subsIn)) {
      const userId = String(userIdRaw || row?.userId || "").trim();
      if (!userId) continue;
      subStmt.run(
        userId,
        String(row?.username || ""),
        String(row?.globalName || ""),
        row?.subscribed ? 1 : 0,
        Number(row?.updatedAt || Date.now())
      );
      subRows += 1;
    }
    let notifiedRows = 0;
    const notifStmt = db().prepare(
      `INSERT INTO dm_notified_events (event_id, notified_at)
       VALUES (?, ?)
       ON CONFLICT(event_id) DO UPDATE SET notified_at = MAX(dm_notified_events.notified_at, excluded.notified_at)`
    );
    const seen = new Set();
    for (const evRaw of notifiedIn) {
      const ev = String(evRaw || "").trim();
      if (!ev || seen.has(ev)) continue;
      seen.add(ev);
      notifStmt.run(ev, Date.now());
      notifiedRows += 1;
    }
    return { subRows, notifiedRows };
  })();
}

/** Read every DM subscriber row. */
export function dmSubscribersGetAll() {
  return db()
    .prepare(
      `SELECT user_id AS userId, username, global_name AS globalName,
              subscribed, updated_at AS updatedAt
       FROM dm_subscribers
       ORDER BY user_id`
    )
    .all();
}

/** Read every notified event id. */
export function dmNotifiedEventIdsGetAll() {
  return db()
    .prepare(`SELECT event_id AS eventId, notified_at AS notifiedAt FROM dm_notified_events ORDER BY notified_at DESC`)
    .all();
}

/**
 * Replace `role_alert_log` from the legacy
 * `{ byEventId: { [eventId]: { byUserId: { [userId]: sentAt } } } }` shape.
 */
export function roleAlertLogReplaceFromState(state) {
  const byEventId = state?.byEventId && typeof state.byEventId === "object" ? state.byEventId : {};
  return db().transaction(() => {
    db().prepare(`DELETE FROM role_alert_log`).run();
    const stmt = db().prepare(
      `INSERT INTO role_alert_log (event_id, user_id, sent_at)
       VALUES (?, ?, ?)
       ON CONFLICT(event_id, user_id) DO UPDATE SET
         sent_at = MAX(role_alert_log.sent_at, excluded.sent_at)`
    );
    let rows = 0;
    for (const [eventIdRaw, eventRow] of Object.entries(byEventId)) {
      const eventId = String(eventIdRaw || "").trim();
      if (!eventId) continue;
      const byUser = eventRow?.byUserId && typeof eventRow.byUserId === "object" ? eventRow.byUserId : {};
      for (const [userIdRaw, sentAtRaw] of Object.entries(byUser)) {
        const userId = String(userIdRaw || "").trim();
        const sentAt = Number(sentAtRaw);
        if (!userId || !Number.isFinite(sentAt) || sentAt <= 0) continue;
        stmt.run(eventId, userId, sentAt);
        rows += 1;
      }
    }
    return { rows };
  })();
}

/** Read every role-alert send row. */
export function roleAlertLogGetAll() {
  return db()
    .prepare(
      `SELECT event_id AS eventId, user_id AS userId, sent_at AS sentAt
       FROM role_alert_log
       ORDER BY sent_at DESC`
    )
    .all();
}

/** Replace `hof_notes` from the in-memory `{ byWinnerRaidKey: { ... } }` snapshot. */
export function hofNotesReplaceFromState(state) {
  const byKey = state?.byWinnerRaidKey && typeof state.byWinnerRaidKey === "object" ? state.byWinnerRaidKey : {};
  return db().transaction(() => {
    db().prepare(`DELETE FROM hof_notes`).run();
    const stmt = db().prepare(
      `INSERT INTO hof_notes (winner_raid_key, quote, updated_at, updated_by)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(winner_raid_key) DO UPDATE SET
         quote = excluded.quote,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`
    );
    let rows = 0;
    for (const [keyRaw, row] of Object.entries(byKey)) {
      const key = String(keyRaw || "").trim();
      if (!key) continue;
      stmt.run(
        key,
        String(row?.quote || ""),
        Number(row?.updatedAt || Date.now()),
        String(row?.updatedBy || "")
      );
      rows += 1;
    }
    return { rows };
  })();
}

/** Read every Hall of Fame note. */
export function hofNotesGetAll() {
  return db()
    .prepare(
      `SELECT winner_raid_key AS winnerRaidKey, quote, updated_at AS updatedAt, updated_by AS updatedBy
       FROM hof_notes`
    )
    .all();
}

// ============================================================
// Phase 4 — sync_state + badge_state helpers
// ============================================================

/** Mark a sync task as currently running. Returns the row state pre-update
 *  so callers can decide whether to skip when it was already running. */
export function syncStateMarkRunning(taskId) {
  const id = String(taskId || "").trim();
  if (!id) throw new Error("syncStateMarkRunning requires taskId");
  const now = Date.now();
  return db().transaction(() => {
    const prev = db().prepare(`SELECT * FROM sync_state WHERE task_id = ?`).get(id);
    db()
      .prepare(
        `INSERT INTO sync_state (task_id, status, last_started_at)
         VALUES (?, 'running', ?)
         ON CONFLICT(task_id) DO UPDATE SET
           status = 'running',
           last_started_at = excluded.last_started_at,
           last_error = NULL`
      )
      .run(id, now);
    return prev || null;
  })();
}

/** Mark a sync task as completed successfully. */
export function syncStateMarkComplete({ taskId, durationMs, rowsChanged = 0, nextDueAt } = {}) {
  const id = String(taskId || "").trim();
  if (!id) throw new Error("syncStateMarkComplete requires taskId");
  const now = Date.now();
  db()
    .prepare(
      `INSERT INTO sync_state (task_id, status, last_completed_at, last_duration_ms, rows_changed, next_due_at, last_error)
       VALUES (?, 'idle', ?, ?, ?, ?, NULL)
       ON CONFLICT(task_id) DO UPDATE SET
         status = 'idle',
         last_completed_at = excluded.last_completed_at,
         last_duration_ms = excluded.last_duration_ms,
         rows_changed = excluded.rows_changed,
         next_due_at = excluded.next_due_at,
         last_error = NULL`
    )
    .run(id, now, Math.max(0, Math.floor(Number(durationMs) || 0)), Math.max(0, Math.floor(Number(rowsChanged) || 0)), nextDueAt != null ? Number(nextDueAt) : null);
}

/** Mark a sync task as failed. Keeps last_completed_at intact so endpoints
 *  can still display the previous good run timestamp. */
export function syncStateMarkFailed({ taskId, error, nextDueAt } = {}) {
  const id = String(taskId || "").trim();
  if (!id) throw new Error("syncStateMarkFailed requires taskId");
  db()
    .prepare(
      `INSERT INTO sync_state (task_id, status, last_error, last_started_at, next_due_at)
       VALUES (?, 'failed', ?, ?, ?)
       ON CONFLICT(task_id) DO UPDATE SET
         status = 'failed',
         last_error = excluded.last_error,
         next_due_at = excluded.next_due_at`
    )
    .run(id, String(error || "").slice(0, 4000), Date.now(), nextDueAt != null ? Number(nextDueAt) : null);
}

/** Read every sync_state row (small N — one per task). */
export function syncStateGetAll() {
  return db()
    .prepare(
      `SELECT task_id AS taskId, status, last_started_at AS lastStartedAt,
              last_completed_at AS lastCompletedAt, last_duration_ms AS lastDurationMs,
              last_error AS lastError, next_due_at AS nextDueAt,
              rows_changed AS rowsChanged
       FROM sync_state
       ORDER BY task_id`
    )
    .all();
}

/** Read one sync_state row by task id. */
export function syncStateGet(taskId) {
  const id = String(taskId || "").trim();
  if (!id) return null;
  return db()
    .prepare(
      `SELECT task_id AS taskId, status, last_started_at AS lastStartedAt,
              last_completed_at AS lastCompletedAt, last_duration_ms AS lastDurationMs,
              last_error AS lastError, next_due_at AS nextDueAt,
              rows_changed AS rowsChanged
       FROM sync_state WHERE task_id = ?`
    )
    .get(id);
}

/**
 * Replace all badges for one user atomically. Preserves `first_earned_at`:
 * once true, always true. Pass `[{ badgeId, earned, evidence }]`.
 */
export function badgeStateReplaceForUser({ userId, rows, when } = {}) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) throw new Error("badgeStateReplaceForUser: bad userId");
  const now = Number.isFinite(Number(when)) ? Math.floor(Number(when)) : Date.now();
  const inputs = Array.isArray(rows) ? rows : [];
  return db().transaction(() => {
    const existing = db()
      .prepare(`SELECT badge_id AS badgeId, earned, first_earned_at AS firstEarnedAt FROM badge_state WHERE user_id = ?`)
      .all(uid);
    const existingByBadge = new Map(existing.map((r) => [r.badgeId, r]));
    const stmt = db().prepare(
      `INSERT INTO badge_state (user_id, badge_id, earned, first_earned_at, last_verified_at, evidence_json)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, badge_id) DO UPDATE SET
         earned = excluded.earned,
         first_earned_at = COALESCE(badge_state.first_earned_at, excluded.first_earned_at),
         last_verified_at = excluded.last_verified_at,
         evidence_json = excluded.evidence_json`
    );
    for (const row of inputs) {
      const badgeId = String(row?.badgeId || "").trim();
      if (!badgeId) continue;
      const earned = row?.earned ? 1 : 0;
      const prev = existingByBadge.get(badgeId);
      const firstEarnedAt = earned
        ? prev?.firstEarnedAt || now
        : prev?.firstEarnedAt || null;
      stmt.run(
        uid,
        badgeId,
        earned,
        firstEarnedAt,
        now,
        row?.evidence != null ? JSON.stringify(row.evidence) : null
      );
    }
    return { rowsTouched: inputs.length };
  })();
}

/** Earned badge rows for a set of badge ids, grouped by user. */
export function badgeStateListEarnedByBadgeIds(badgeIds) {
  const ids = (Array.isArray(badgeIds) ? badgeIds : [])
    .map((x) => String(x || "").trim())
    .filter(Boolean);
  if (!ids.length) return new Map();
  const placeholders = ids.map(() => "?").join(",");
  const rows = db()
    .prepare(
      `SELECT user_id AS userId, badge_id AS badgeId
         FROM badge_state
        WHERE earned = 1 AND badge_id IN (${placeholders})`
    )
    .all(...ids);
  const out = new Map();
  for (const row of rows) {
    const uid = Number(row?.userId);
    const badgeId = String(row?.badgeId || "").trim();
    if (!Number.isInteger(uid) || uid <= 0 || !badgeId) continue;
    if (!out.has(uid)) out.set(uid, []);
    out.get(uid).push(badgeId);
  }
  return out;
}

/** Read every badge state row for one user. */
export function badgeStateGetByUserId(userId) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return [];
  return db()
    .prepare(
      `SELECT badge_id AS badgeId, earned, first_earned_at AS firstEarnedAt,
              last_verified_at AS lastVerifiedAt, evidence_json AS evidenceJson
       FROM badge_state WHERE user_id = ? ORDER BY badge_id`
    )
    .all(uid);
}

// ============================================================
// Phase 5 — attendance / deaths / first-clears / best-time helpers
// ============================================================

/**
 * Resolve `characterName` to a canonical `(user_id, character_id)` pair via
 * `user_characters.character_name_key`. Returns `{ userId, characterId }`
 * or `null` when nothing matches. Used by sync workers to attach FK refs
 * to each materialised row.
 */
export function resolveOwnerForCharacterName(characterName) {
  const key = rhNameKey(characterName);
  if (!key) return null;
  const row = db()
    .prepare(
      `SELECT user_id AS userId, id AS characterId
       FROM user_characters WHERE character_name_key = ?
       ORDER BY is_main DESC, last_seen_at DESC LIMIT 1`
    )
    .get(key);
  return row || null;
}

/**
 * Replace `first_clear_participants` for a set of raid names. Called by
 * `syncAttendance` once per recompute.
 *
 * `entries` shape: `{ [raidName]: { reportCode, startTime, participants: [name, ...] } | null }`.
 */
export function firstClearParticipantsReplace({ raidEntries, raidNames, when } = {}) {
  const raidsIn = Array.isArray(raidNames) && raidNames.length ? raidNames : Object.keys(raidEntries || {});
  const now = Number.isFinite(Number(when)) ? Math.floor(Number(when)) : Date.now();
  return db().transaction(() => {
    const placeholders = raidsIn.map(() => "?").join(",");
    if (placeholders) {
      db().prepare(`DELETE FROM first_clear_participants WHERE raid_name IN (${placeholders})`).run(...raidsIn);
    }
    const stmt = db().prepare(
      `INSERT INTO first_clear_participants
         (raid_name, user_id, character_id, character_name, report_code, fight_id, cleared_at, computed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(raid_name, character_name) DO UPDATE SET
         user_id = excluded.user_id,
         character_id = excluded.character_id,
         report_code = excluded.report_code,
         fight_id = excluded.fight_id,
         cleared_at = excluded.cleared_at,
         computed_at = excluded.computed_at`
    );
    let rows = 0;
    for (const raidName of raidsIn) {
      const entry = raidEntries?.[raidName];
      if (!entry?.participants?.length) continue;
      for (const characterName of entry.participants) {
        const cn = String(characterName || "").trim();
        if (!cn) continue;
        const owner = resolveOwnerForCharacterName(cn);
        stmt.run(
          raidName,
          owner?.userId || null,
          owner?.characterId || null,
          cn,
          String(entry.reportCode || ""),
          entry.fightId != null ? Number(entry.fightId) : null,
          Number(entry.startTime || 0),
          now
        );
        rows += 1;
      }
    }
    return { rows };
  })();
}

/** Read first-clear participants by raid name (or all). */
export function firstClearParticipantsGet({ raidNames } = {}) {
  const raidsIn = Array.isArray(raidNames) ? raidNames : null;
  const rows = raidsIn?.length
    ? db()
        .prepare(
          `SELECT raid_name AS raidName, user_id AS userId, character_id AS characterId,
                  character_name AS characterName, report_code AS reportCode,
                  fight_id AS fightId, cleared_at AS clearedAt
           FROM first_clear_participants
           WHERE raid_name IN (${raidsIn.map(() => "?").join(",")})`
        )
        .all(...raidsIn)
    : db()
        .prepare(
          `SELECT raid_name AS raidName, user_id AS userId, character_id AS characterId,
                  character_name AS characterName, report_code AS reportCode,
                  fight_id AS fightId, cleared_at AS clearedAt
           FROM first_clear_participants`
        )
        .all();
  const grouped = {};
  for (const r of rows) {
    const raid = r.raidName;
    if (!grouped[raid]) {
      grouped[raid] = { reportCode: r.reportCode, startTime: r.clearedAt, participants: [] };
    }
    grouped[raid].participants.push(r.characterName);
  }
  return grouped;
}

/** Replace `death_totals` for the given window label. Inputs are
 *  `{ characterName, deaths }` rows; resolution to user_id is automatic.
 *  Unlinked WCL names are auto-adopted (same as `raidAttendanceReplaceForWindow`)
 *  so new raiders are not silently dropped from death rankings. */
export function deathTotalsReplaceForWindow({ windowLabel, rows, when } = {}) {
  const win = String(windowLabel || "").trim();
  if (!win) throw new Error("deathTotalsReplaceForWindow: windowLabel required");
  const now = Number.isFinite(Number(when)) ? Math.floor(Number(when)) : Date.now();
  return db().transaction(() => {
    db().prepare(`DELETE FROM death_totals WHERE window_label = ?`).run(win);
    if (!Array.isArray(rows) || !rows.length) return { rows: 0 };
    // Aggregate by user (multiple character names can resolve to one user).
    const totalByUserId = new Map();
    const orphanByName = new Map();
    const adoptedOwnerByNameKey = new Map();
    for (const r of rows) {
      const cn = String(r?.characterName || "").trim();
      const deaths = Math.max(0, Math.floor(Number(r?.deaths) || 0));
      if (!cn || deaths <= 0) continue;
      let owner = resolveOwnerForCharacterName(cn);
      if (!owner?.userId) {
        const cnKey = rhNameKey(cn);
        let adopted = cnKey ? adoptedOwnerByNameKey.get(cnKey) || null : null;
        if (!adopted && cnKey) {
          const seeded = userUpsertWithCharacters({
            raidHelperName: cn,
            displayName: cn,
            guildRole: "Peon",
            characterNames: [cn],
            mainCharacterName: cn,
            discoveredVia: "wcl-deaths",
            source: "sync:deaths:auto-adopt",
            updatedAt: now,
          });
          const userId = Number(seeded?.id || 0);
          if (Number.isInteger(userId) && userId > 0) {
            adopted = { userId };
            adoptedOwnerByNameKey.set(cnKey, adopted);
          }
        }
        owner = adopted || resolveOwnerForCharacterName(cn);
      }
      if (owner?.userId) {
        totalByUserId.set(owner.userId, (totalByUserId.get(owner.userId) || 0) + deaths);
      } else {
        orphanByName.set(cn, (orphanByName.get(cn) || 0) + deaths);
      }
    }
    const stmt = db().prepare(
      `INSERT INTO death_totals (user_id, window_label, death_count, computed_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, window_label) DO UPDATE SET
         death_count = excluded.death_count,
         computed_at = excluded.computed_at`
    );
    let written = 0;
    for (const [userId, deaths] of totalByUserId) {
      stmt.run(userId, win, deaths, now);
      written += 1;
    }
    return { rows: written, orphanCount: orphanByName.size };
  })();
}

/** Read death totals for one window, joined with users + main character name. */
export function deathTotalsGetByWindow(windowLabel) {
  const win = String(windowLabel || "").trim();
  if (!win) return [];
  return db()
    .prepare(
      `SELECT
         d.user_id AS userId,
         d.death_count AS deaths,
         u.discord_user_id AS discordUserId,
         u.display_name AS displayName,
         (SELECT character_name FROM user_characters c
            WHERE c.user_id = u.id ORDER BY c.is_main DESC, c.last_seen_at DESC LIMIT 1) AS mainCharacterName
       FROM death_totals d
       INNER JOIN users u ON u.id = d.user_id
       WHERE d.window_label = ?
       ORDER BY d.death_count DESC, u.id`
    )
    .all(win);
}

/**
 * Replace the `best_time_roster` table. `entries` shape:
 * `[{ encounterId, encounterName, characterName, reportCode, fightId, durationMs }, ...]`.
 *
 * One row per `(encounter_id, character_name)`. Rebuilt fully on every sync.
 */
export function bestTimeRosterReplace({ entries, when } = {}) {
  const now = Number.isFinite(Number(when)) ? Math.floor(Number(when)) : Date.now();
  return db().transaction(() => {
    db().prepare(`DELETE FROM best_time_roster`).run();
    if (!Array.isArray(entries) || !entries.length) return { rows: 0 };
    const stmt = db().prepare(
      `INSERT INTO best_time_roster
         (encounter_id, encounter_name, user_id, character_id, character_name,
          report_code, fight_id, duration_ms, computed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(encounter_id, character_name) DO UPDATE SET
         encounter_name = excluded.encounter_name,
         user_id = excluded.user_id,
         character_id = excluded.character_id,
         report_code = excluded.report_code,
         fight_id = excluded.fight_id,
         duration_ms = excluded.duration_ms,
         computed_at = excluded.computed_at`
    );
    let rows = 0;
    for (const e of entries) {
      const encounterId = Number(e?.encounterId);
      const characterName = String(e?.characterName || "").trim();
      if (!Number.isInteger(encounterId) || encounterId <= 0 || !characterName) continue;
      const owner = resolveOwnerForCharacterName(characterName);
      stmt.run(
        encounterId,
        String(e?.encounterName || ""),
        owner?.userId || null,
        owner?.characterId || null,
        characterName,
        e?.reportCode ? String(e.reportCode) : null,
        e?.fightId != null ? Number(e.fightId) : null,
        e?.durationMs != null ? Number(e.durationMs) : null,
        now
      );
      rows += 1;
    }
    return { rows };
  })();
}

/** Read best-time roster (optionally filtered by encounter id). */
export function bestTimeRosterGet({ encounterIds } = {}) {
  if (Array.isArray(encounterIds) && encounterIds.length) {
    const placeholders = encounterIds.map(() => "?").join(",");
    return db()
      .prepare(
        `SELECT encounter_id AS encounterId, encounter_name AS encounterName,
                user_id AS userId, character_id AS characterId,
                character_name AS characterName, report_code AS reportCode,
                fight_id AS fightId, duration_ms AS durationMs
         FROM best_time_roster
         WHERE encounter_id IN (${placeholders})
         ORDER BY encounter_id, duration_ms`
      )
      .all(...encounterIds.map((x) => Number(x)));
  }
  return db()
    .prepare(
      `SELECT encounter_id AS encounterId, encounter_name AS encounterName,
              user_id AS userId, character_id AS characterId,
              character_name AS characterName, report_code AS reportCode,
              fight_id AS fightId, duration_ms AS durationMs
       FROM best_time_roster
       ORDER BY encounter_id, duration_ms`
    )
    .all();
}

/**
 * Replace `raid_attendance` for one window label. Rows shape:
 * `[{ characterName, raidsAttended, raidsConsidered, attendanceHistory }, ...]`.
 * Aggregated to user; orphan character names without a canonical user are
 * dropped (they'll resurface on the next sync once Account Assignment links
 * are saved).
 */
export function raidAttendanceReplaceForWindow({ windowLabel, rows, when } = {}) {
  const win = String(windowLabel || "").trim();
  if (!win) throw new Error("raidAttendanceReplaceForWindow: windowLabel required");
  const now = Number.isFinite(Number(when)) ? Math.floor(Number(when)) : Date.now();
  return db().transaction(() => {
    db().prepare(`DELETE FROM raid_attendance WHERE window_label = ?`).run(win);
    if (!Array.isArray(rows) || !rows.length) return { rows: 0 };
    const byUserId = new Map();
    const adoptedOwnerByNameKey = new Map();
    for (const r of rows) {
      const cn = String(r?.characterName || "").trim();
      if (!cn) continue;
      const cnKey = rhNameKey(cn);
      if (!cnKey) continue;
      let owner = resolveOwnerForCharacterName(cn);
      if (!owner?.userId) {
        let adopted = adoptedOwnerByNameKey.get(cnKey) || null;
        if (!adopted) {
          // Keep leaderboard attendance complete even before Account Assignment
          // links are manually reviewed: if a fresh WCL name has no canonical
          // owner yet, seed a lightweight identity row on-the-fly.
          const seeded = userUpsertWithCharacters({
            raidHelperName: cn,
            displayName: cn,
            guildRole: "Peon",
            characterNames: [cn],
            mainCharacterName: cn,
            discoveredVia: "wcl-attendance",
            source: "sync:attendance:auto-adopt",
            updatedAt: now,
          });
          const userId = Number(seeded?.id || 0);
          if (Number.isInteger(userId) && userId > 0) {
            adopted = { userId };
            adoptedOwnerByNameKey.set(cnKey, adopted);
          }
        }
        owner = adopted || resolveOwnerForCharacterName(cn);
      }
      if (!owner?.userId) continue;
      const prev = byUserId.get(owner.userId);
      const incoming = {
        raidsAttended: Number(r?.raidsAttended || 0),
        raidsConsidered: Number(r?.raidsConsidered || 0),
        attendanceHistory: Array.isArray(r?.attendanceHistory) ? r.attendanceHistory : [],
      };
      if (!prev || incoming.raidsAttended > prev.raidsAttended) {
        byUserId.set(owner.userId, incoming);
      }
    }
    const stmt = db().prepare(
      `INSERT INTO raid_attendance
         (user_id, window_label, raids_attended, raids_considered,
          attendance_rate, attendance_history, computed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, window_label) DO UPDATE SET
         raids_attended = excluded.raids_attended,
         raids_considered = excluded.raids_considered,
         attendance_rate = excluded.attendance_rate,
         attendance_history = excluded.attendance_history,
         computed_at = excluded.computed_at`
    );
    let written = 0;
    for (const [userId, vals] of byUserId) {
      const considered = Math.max(0, Math.floor(vals.raidsConsidered));
      const attended = Math.max(0, Math.min(considered, Math.floor(vals.raidsAttended)));
      const rate = considered > 0 ? attended / considered : 0;
      stmt.run(userId, win, attended, considered, rate, JSON.stringify(vals.attendanceHistory), now);
      written += 1;
    }
    return { rows: written };
  })();
}

// ============================================================
// Phase 6 — parse summaries
// ============================================================

/**
 * Replace every parse_summary row in one transaction. `entries` shape:
 * `[{ characterId, bracket, bestValue, bestEncounter, bestReportCode,
 *     bestFightId, bestMetric, bestAt, raidsInBracket, encounterTopInBracket }]`
 *
 * Used by `runSyncParses`. Idempotent — re-runs against the same input
 * produce the same rows (but `computed_at` is refreshed).
 */
export function parseSummaryReplaceAll({ entries, when } = {}) {
  const now = Number.isFinite(Number(when)) ? Math.floor(Number(when)) : Date.now();
  return db().transaction(() => {
    db().prepare(`DELETE FROM parse_summary`).run();
    if (!Array.isArray(entries) || !entries.length) return { rows: 0 };
    const stmt = db().prepare(
      `INSERT INTO parse_summary
         (character_id, bracket, best_value, best_encounter, best_report_code,
          best_fight_id, best_metric, best_at, raids_in_bracket,
          encounter_top_in_bracket, computed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(character_id, bracket) DO UPDATE SET
         best_value = excluded.best_value,
         best_encounter = excluded.best_encounter,
         best_report_code = excluded.best_report_code,
         best_fight_id = excluded.best_fight_id,
         best_metric = excluded.best_metric,
         best_at = excluded.best_at,
         raids_in_bracket = excluded.raids_in_bracket,
         encounter_top_in_bracket = excluded.encounter_top_in_bracket,
         computed_at = excluded.computed_at`
    );
    let written = 0;
    for (const e of entries) {
      const characterId = Number(e?.characterId);
      const bracket = String(e?.bracket || "").trim().toLowerCase();
      if (!Number.isInteger(characterId) || characterId <= 0) continue;
      if (!bracket) continue;
      stmt.run(
        characterId,
        bracket,
        e?.bestValue != null ? Number(e.bestValue) : null,
        e?.bestEncounter ? String(e.bestEncounter) : null,
        e?.bestReportCode ? String(e.bestReportCode) : null,
        e?.bestFightId != null ? Number(e.bestFightId) : null,
        e?.bestMetric ? String(e.bestMetric) : null,
        e?.bestAt != null ? Number(e.bestAt) : null,
        Math.max(0, Math.floor(Number(e?.raidsInBracket) || 0)),
        Math.max(0, Math.floor(Number(e?.encounterTopInBracket) || 0)),
        now
      );
      written += 1;
    }
    return { rows: written };
  })();
}

/** Read parse_summary rows for one user (joined via user_characters). */
export function parseSummaryGetByUserId(userId) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return [];
  return db()
    .prepare(
      `SELECT
         p.character_id AS characterId,
         p.bracket,
         p.best_value AS bestValue,
         p.best_encounter AS bestEncounter,
         p.best_report_code AS bestReportCode,
         p.best_fight_id AS bestFightId,
         p.best_metric AS bestMetric,
         p.best_at AS bestAt,
         p.raids_in_bracket AS raidsInBracket,
         p.encounter_top_in_bracket AS encounterTopInBracket,
         c.character_name AS characterName,
         c.is_main AS isMain
       FROM parse_summary p
       INNER JOIN user_characters c ON c.id = p.character_id
       WHERE c.user_id = ?
       ORDER BY p.bracket`
    )
    .all(uid);
}

/**
 * Replace latest participated-raid highest parse rows. `entries` shape:
 * `[{ userId, characterId, characterName, reportCode, reportStartedAt,
 *     bracket, bestValue, bestEncounter, bestFightId, bestMetric }]`
 */
export function latestRaidParseSummaryReplaceAll({ entries, when } = {}) {
  const now = Number.isFinite(Number(when)) ? Math.floor(Number(when)) : Date.now();
  return db().transaction(() => {
    db().prepare(`DELETE FROM latest_raid_parse_summary`).run();
    if (!Array.isArray(entries) || !entries.length) return { rows: 0 };
    const stmt = db().prepare(
      `INSERT INTO latest_raid_parse_summary
         (user_id, character_id, character_name, report_code, report_started_at,
          bracket, best_value, best_encounter, best_fight_id, best_metric, computed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         character_id = excluded.character_id,
         character_name = excluded.character_name,
         report_code = excluded.report_code,
         report_started_at = excluded.report_started_at,
         bracket = excluded.bracket,
         best_value = excluded.best_value,
         best_encounter = excluded.best_encounter,
         best_fight_id = excluded.best_fight_id,
         best_metric = excluded.best_metric,
         computed_at = excluded.computed_at`
    );
    let written = 0;
    for (const e of entries) {
      const userId = Number(e?.userId);
      const reportCode = String(e?.reportCode || "").trim();
      const bestValue = e?.bestValue != null ? Number(e.bestValue) : null;
      if (!Number.isInteger(userId) || userId <= 0 || !reportCode) continue;
      if (bestValue == null || !Number.isFinite(bestValue) || bestValue <= 0) continue;
      stmt.run(
        userId,
        e?.characterId != null ? Number(e.characterId) : null,
        e?.characterName ? String(e.characterName) : "",
        reportCode,
        e?.reportStartedAt != null ? Number(e.reportStartedAt) : null,
        e?.bracket ? String(e.bracket) : "",
        bestValue,
        e?.bestEncounter ? String(e.bestEncounter) : null,
        e?.bestFightId != null ? Number(e.bestFightId) : null,
        e?.bestMetric ? String(e.bestMetric) : null,
        now
      );
      written += 1;
    }
    return { rows: written };
  })();
}

export function latestRaidParseSummaryGetAll() {
  return db()
    .prepare(
      `SELECT
         user_id AS userId,
         character_id AS characterId,
         character_name AS characterName,
         report_code AS reportCode,
         report_started_at AS reportStartedAt,
         bracket,
         best_value AS bestValue,
         best_encounter AS bestEncounter,
         best_fight_id AS bestFightId,
         best_metric AS bestMetric,
         computed_at AS computedAt
       FROM latest_raid_parse_summary`
    )
    .all();
}

/** Best parse_summary row set per canonical user (all characters). */
export function parseSummaryListByUser() {
  return db()
    .prepare(
      `SELECT
         c.user_id AS userId,
         p.bracket,
         p.best_value AS bestValue,
         p.best_encounter AS bestEncounter,
         p.best_report_code AS bestReportCode,
         p.best_fight_id AS bestFightId,
         p.best_metric AS bestMetric,
         c.character_name AS characterName,
         c.wow_class AS wowClass
       FROM parse_summary p
       INNER JOIN user_characters c ON c.id = p.character_id
       WHERE p.best_value IS NOT NULL`
    )
    .all();
}

export function parseSummaryGetByMainCharacterIds(characterIds) {
  const ids = (Array.isArray(characterIds) ? characterIds : [])
    .map((x) => Number(x))
    .filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(",");
  return db()
    .prepare(
      `SELECT character_id AS characterId, bracket,
              best_value AS bestValue, best_encounter AS bestEncounter,
              best_report_code AS bestReportCode, best_fight_id AS bestFightId,
              best_metric AS bestMetric, best_at AS bestAt,
              raids_in_bracket AS raidsInBracket,
              encounter_top_in_bracket AS encounterTopInBracket
       FROM parse_summary
       WHERE character_id IN (${placeholders})`
    )
    .all(...ids);
}

/**
 * Return the freshest non-empty raid_attendance window label, or null if
 * the table has no rows. Used by the live attendance endpoint to pick
 * the most recent materialised snapshot without hardcoding a label.
 */
export function raidAttendanceGetFreshestWindow() {
  const row = db()
    .prepare(
      `SELECT window_label AS windowLabel,
              MAX(computed_at) AS computedAt,
              COUNT(*) AS rowCount
         FROM raid_attendance
         GROUP BY window_label
         ORDER BY computedAt DESC
         LIMIT 1`
    )
    .get();
  if (!row || !Number(row.rowCount)) return null;
  return {
    windowLabel: String(row.windowLabel || ""),
    computedAt: Number(row.computedAt || 0),
    rowCount: Number(row.rowCount || 0),
  };
}

/**
 * Replace `raid_appearances` rows for the given report codes in one
 * transaction. `entries` shape: `[{ characterName, reportCode, reportStartedAt }]`.
 *
 * Each character is resolved to a canonical user via `resolveOwnerForCharacterName`
 * (same path as `raid_attendance`); orphan character names without a
 * canonical user are dropped. When two alts of the same user appear in
 * the same report we keep one row (the conflict clause keeps the latest
 * character name observed, which is fine for diagnostics).
 *
 * Idempotent — re-running with the same set of `(user, report_code)`
 * pairs only refreshes `computed_at`.
 */
export function raidAppearancesReplaceForReports({ reportCodes, entries, when } = {}) {
  const codes = (Array.isArray(reportCodes) ? reportCodes : [])
    .map((x) => String(x || "").trim())
    .filter(Boolean);
  if (!codes.length) return { rows: 0 };
  const now = Number.isFinite(Number(when)) ? Math.floor(Number(when)) : Date.now();
  return db().transaction(() => {
    const placeholders = codes.map(() => "?").join(",");
    db()
      .prepare(`DELETE FROM raid_appearances WHERE report_code IN (${placeholders})`)
      .run(...codes);
    if (!Array.isArray(entries) || !entries.length) return { rows: 0 };
    const stmt = db().prepare(
      `INSERT INTO raid_appearances
         (user_id, report_code, report_started_at, character_name, computed_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, report_code) DO UPDATE SET
         report_started_at = excluded.report_started_at,
         character_name = excluded.character_name,
         computed_at = excluded.computed_at`
    );
    let written = 0;
    for (const e of entries) {
      const cn = String(e?.characterName || "").trim();
      const rc = String(e?.reportCode || "").trim();
      if (!cn || !rc) continue;
      const owner = resolveOwnerForCharacterName(cn);
      if (!owner?.userId) continue;
      const startedAt = Number.isFinite(Number(e?.reportStartedAt))
        ? Math.floor(Number(e.reportStartedAt))
        : null;
      stmt.run(owner.userId, rc, startedAt, cn, now);
      written += 1;
    }
    return { rows: written };
  })();
}

/**
 * Return a `Map<userId, count>` of distinct WCL report appearances per
 * canonical user. When `reportCodes` is provided, the count is
 * restricted to that set (use it to honour the admin Event Management
 * curated list); when omitted, every report in `raid_appearances` is
 * counted.
 */
export function raidAppearancesCountsByUser({ reportCodes } = {}) {
  const filter = Array.isArray(reportCodes)
    ? reportCodes.map((x) => String(x || "").trim()).filter(Boolean)
    : null;
  let rows;
  if (filter && filter.length) {
    const placeholders = filter.map(() => "?").join(",");
    rows = db()
      .prepare(
        `SELECT user_id AS userId, COUNT(DISTINCT report_code) AS n
           FROM raid_appearances
          WHERE report_code IN (${placeholders})
          GROUP BY user_id`
      )
      .all(...filter);
  } else if (filter && filter.length === 0) {
    return new Map();
  } else {
    rows = db()
      .prepare(
        `SELECT user_id AS userId, COUNT(DISTINCT report_code) AS n
           FROM raid_appearances
          GROUP BY user_id`
      )
      .all();
  }
  const out = new Map();
  for (const r of rows) {
    out.set(Number(r.userId), Number(r.n || 0));
  }
  return out;
}

/** Number of distinct WCL report codes currently materialised. */
/** Map of reportCode → Set(userId) for the given WCL codes. */
export function raidAppearancesUserIdsByReportCodes(reportCodes) {
  const codes = (Array.isArray(reportCodes) ? reportCodes : [])
    .map((x) => String(x || "").trim())
    .filter(Boolean);
  const out = new Map();
  if (!codes.length) return out;
  const placeholders = codes.map(() => "?").join(",");
  const rows = db()
    .prepare(
      `SELECT report_code AS reportCode, user_id AS userId
         FROM raid_appearances
        WHERE report_code IN (${placeholders})`
    )
    .all(...codes);
  for (const row of rows) {
    const code = String(row?.reportCode || "").trim();
    const uid = Number(row?.userId);
    if (!code || !Number.isInteger(uid) || uid <= 0) continue;
    if (!out.has(code)) out.set(code, new Set());
    out.get(code).add(uid);
  }
  return out;
}

export function raidAppearancesDistinctReportCount() {
  const row = db()
    .prepare(`SELECT COUNT(DISTINCT report_code) AS n FROM raid_appearances`)
    .get();
  return Number(row?.n || 0);
}

/**
 * Distinct canonical users with at least one row in `raid_appearances`.
 * When `reportCodes` is provided, only appearances in those reports count
 * (admin Event Management selection); when omitted, counts across all
 * materialised reports. Empty `reportCodes` array returns 0.
 */
export function raidAppearancesDistinctUserCount({ reportCodes } = {}) {
  const filter = Array.isArray(reportCodes)
    ? reportCodes.map((x) => String(x || "").trim()).filter(Boolean)
    : null;
  if (filter && filter.length === 0) return 0;
  let row;
  if (filter && filter.length) {
    const placeholders = filter.map(() => "?").join(",");
    row = db()
      .prepare(
        `SELECT COUNT(DISTINCT user_id) AS n
           FROM raid_appearances
          WHERE report_code IN (${placeholders})`
      )
      .get(...filter);
  } else {
    row = db().prepare(`SELECT COUNT(DISTINCT user_id) AS n FROM raid_appearances`).get();
  }
  return Number(row?.n || 0);
}

/**
 * Distinct canonical `user_id`s that have at least one row in
 * `raid_appearances` whose `report_started_at` falls in `[startMs, endMs)`,
 * AND/OR whose `report_code` is in `reportCodes`. Either filter may be
 * omitted; passing both ORs them together so callers can scope by date and
 * still hand-pin specific reports.
 *
 * `report_started_at` is normalised at query time: rows historically
 * written as Unix seconds (raw `<` 100 billion) are multiplied by 1000
 * before comparison, so callers can always pass milliseconds without
 * worrying about the on-disk encoding. Rows where the column is NULL are
 * dropped from the date-range branch.
 *
 * Used by event-specific attendance badges (e.g. "AOE Cleave — attended
 * the May 7 raid") so we can resolve the awarded set straight from the
 * materialised WCL appearance log without re-fetching reports.
 */
export function raidAppearancesUserIdsInDateRange({ startMs, endMs, reportCodes } = {}) {
  const startNum = Number(startMs);
  const endNum = Number(endMs);
  const hasStart = Number.isFinite(startNum);
  const hasEnd = Number.isFinite(endNum);
  const codes = Array.isArray(reportCodes)
    ? reportCodes.map((x) => String(x || "").trim()).filter(Boolean)
    : [];
  if (!hasStart && !hasEnd && codes.length === 0) {
    return new Set();
  }
  /* `report_started_at` was historically stored as Unix seconds in some
     branches and Unix milliseconds in others. Normalise on read: any value
     below 100 billion is treated as seconds and scaled up. Keeps callers
     from having to know the on-disk encoding and matches the same
     heuristic `reportStartTimeMs` uses on write. */
  const normalisedStartedAt = `(CASE WHEN report_started_at < 100000000000
                                        THEN report_started_at * 1000
                                        ELSE report_started_at END)`;
  const dateClauses = [];
  const params = [];
  if (hasStart) {
    dateClauses.push(`${normalisedStartedAt} >= ?`);
    params.push(Math.floor(startNum));
  }
  if (hasEnd) {
    dateClauses.push(`${normalisedStartedAt} < ?`);
    params.push(Math.floor(endNum));
  }
  const whereParts = [];
  if (dateClauses.length) {
    whereParts.push(`(report_started_at IS NOT NULL AND ${dateClauses.join(" AND ")})`);
  }
  if (codes.length) {
    const placeholders = codes.map(() => "?").join(",");
    whereParts.push(`(report_code IN (${placeholders}))`);
    params.push(...codes);
  }
  const sql = `SELECT DISTINCT user_id AS userId
                 FROM raid_appearances
                WHERE ${whereParts.join(" OR ")}`;
  const rows = db().prepare(sql).all(...params);
  const out = new Set();
  for (const r of rows) {
    const uid = Number(r?.userId);
    if (Number.isInteger(uid) && uid > 0) out.add(uid);
  }
  return out;
}

/**
 * One row per distinct WCL report we have at least one appearance for,
 * ordered by start time (newest first). Used by the loot-history
 * fallback to surface every WCL guild raid we know about in the admin
 * Event Management list, even when no loot was awarded in that report.
 */
export function raidAppearancesListReports({ limit = 500 } = {}) {
  const lim = Math.max(1, Math.min(2000, Math.floor(Number(limit) || 500)));
  return db()
    .prepare(
      `SELECT report_code AS reportCode,
              MAX(report_started_at) AS reportStartedAt,
              COUNT(DISTINCT user_id) AS userCount
         FROM raid_appearances
         GROUP BY report_code
         ORDER BY (CASE WHEN MAX(report_started_at) IS NULL THEN 0 ELSE MAX(report_started_at) END) DESC
         LIMIT ?`
    )
    .all(lim);
}

/** Normalise `raid_appearances.report_started_at` (seconds or ms) to epoch ms. */
export function normaliseRaidAppearanceStartedAtMs(raw) {
  const n = Number(raw || 0);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n < 100_000_000_000) return Math.round(n * 1000);
  return Math.round(n);
}

/** Newest `report_started_at` for one WCL report code, or null when unknown. */
export function raidAppearancesReportStartedAtMs(reportCode) {
  const code = String(reportCode || "").trim();
  if (!code) return null;
  const row = db()
    .prepare(
      `SELECT MAX(report_started_at) AS reportStartedAt
         FROM raid_appearances
        WHERE report_code = ?`
    )
    .get(code);
  return normaliseRaidAppearanceStartedAtMs(row?.reportStartedAt);
}

/** Recent appearance rows for diagnostics / admin DB drill-down. */
export function raidAppearancesRecent({ limit = 50 } = {}) {
  const lim = Math.max(1, Math.min(500, Math.floor(Number(limit) || 50)));
  return db()
    .prepare(
      `SELECT user_id AS userId, report_code AS reportCode,
              report_started_at AS reportStartedAt,
              character_name AS characterName,
              computed_at AS computedAt
         FROM raid_appearances
         ORDER BY (CASE WHEN report_started_at IS NULL THEN 0 ELSE report_started_at END) DESC
         LIMIT ?`
    )
    .all(lim);
}

/** Read raid attendance for one window joined with users. */
export function raidAttendanceGetByWindow(windowLabel) {
  const win = String(windowLabel || "").trim();
  if (!win) return [];
  return db()
    .prepare(
      `SELECT
         a.user_id AS userId,
         a.raids_attended AS raidsAttended,
         a.raids_considered AS raidsConsidered,
         a.attendance_rate AS attendanceRate,
         a.attendance_history AS attendanceHistoryJson,
         u.discord_user_id AS discordUserId,
         u.display_name AS displayName,
         u.guild_role AS guildRole
       FROM raid_attendance a
       INNER JOIN users u ON u.id = a.user_id
       WHERE a.window_label = ?
       ORDER BY a.raids_attended DESC, u.id`
    )
    .all(win)
    .map((r) => {
      let attendanceHistory = [];
      try {
        attendanceHistory = JSON.parse(r.attendanceHistoryJson || "[]");
      } catch {
        attendanceHistory = [];
      }
      const { attendanceHistoryJson, ...rest } = r;
      return { ...rest, attendanceHistory };
    });
}

/**
 * Build per-user attendance signals straight from `raid_appearances`,
 * scoped to a curated report set. The result mirrors the shape of
 * `raid_attendance` rows the leaderboard consumes:
 *
 *   { perUser: Map<userId, { raidsAttended, raidsConsidered, attendanceHistory }>,
 *     orderedReportCodes: string[] // newest-first, length === raidsConsidered
 *   }
 *
 * - `reportCodes` (optional): restrict the considered set; when omitted,
 *   every distinct report in `raid_appearances` participates.
 * - `recentLimit` (default 6): caps the window to the N most-recent
 *   reports in the considered set, keeping the same shape the rank-pill
 *   logic expects (`attendanceTierGuildRoleFromRaids` clamps at 6).
 *
 * `attendanceHistory[i] === 1` when the user has a row in
 * `raid_appearances` for `orderedReportCodes[i]`. Index 0 is newest.
 *
 * Used by the leaderboard bundle to align `raidsAttended`,
 * `attendanceHistory`, `attendanceRate` and the Peon/Grunt/Veteran rank
 * pill with the admin Event Management selection that drives the
 * `wclEventCount` ("Events") column.
 */
export function raidAppearancesAttendanceWindowByUser({ reportCodes, recentLimit } = {}) {
  const filter = Array.isArray(reportCodes)
    ? reportCodes.map((x) => String(x || "").trim()).filter(Boolean)
    : null;
  if (filter && filter.length === 0) {
    return { perUser: new Map(), orderedReportCodes: [], latestReport: null };
  }
  const cap = Math.max(
    1,
    Math.min(40, Math.floor(Number(recentLimit) || 6))
  );
  // Collect distinct report codes in the considered set, ordered newest first.
  let codeRows;
  if (filter && filter.length) {
    const placeholders = filter.map(() => "?").join(",");
    codeRows = db()
      .prepare(
        `SELECT report_code AS reportCode,
                MAX(report_started_at) AS reportStartedAt
           FROM raid_appearances
          WHERE report_code IN (${placeholders})
          GROUP BY report_code
          ORDER BY (CASE WHEN MAX(report_started_at) IS NULL THEN 0
                         ELSE MAX(report_started_at) END) DESC
          LIMIT ?`
      )
      .all(...filter, cap);
  } else {
    codeRows = db()
      .prepare(
        `SELECT report_code AS reportCode,
                MAX(report_started_at) AS reportStartedAt
           FROM raid_appearances
          GROUP BY report_code
          ORDER BY (CASE WHEN MAX(report_started_at) IS NULL THEN 0
                         ELSE MAX(report_started_at) END) DESC
          LIMIT ?`
      )
      .all(cap);
  }
  const orderedReportCodes = codeRows
    .map((r) => String(r?.reportCode || ""))
    .filter(Boolean);
  const latestRow = codeRows[0] || null;
  const latestReport = latestRow
    ? {
        reportCode: String(latestRow.reportCode || "").trim(),
        reportStartedAt: Number(latestRow.reportStartedAt || 0) || null,
      }
    : null;
  if (!orderedReportCodes.length) {
    return { perUser: new Map(), orderedReportCodes: [], latestReport: null };
  }
  const indexByCode = new Map();
  orderedReportCodes.forEach((code, idx) => indexByCode.set(code, idx));
  const placeholders = orderedReportCodes.map(() => "?").join(",");
  const presenceRows = db()
    .prepare(
      `SELECT user_id AS userId, report_code AS reportCode
         FROM raid_appearances
        WHERE report_code IN (${placeholders})`
    )
    .all(...orderedReportCodes);
  /** @type {Map<number, { raidsAttended: number, raidsConsidered: number, attendanceHistory: number[] }>} */
  const perUser = new Map();
  const totalRaids = orderedReportCodes.length;
  for (const row of presenceRows) {
    const uid = Number(row?.userId);
    if (!Number.isInteger(uid) || uid <= 0) continue;
    const idx = indexByCode.get(String(row?.reportCode || ""));
    if (!Number.isInteger(idx)) continue;
    let entry = perUser.get(uid);
    if (!entry) {
      entry = {
        raidsAttended: 0,
        raidsConsidered: totalRaids,
        attendanceHistory: new Array(totalRaids).fill(0),
      };
      perUser.set(uid, entry);
    }
    if (entry.attendanceHistory[idx] !== 1) {
      entry.attendanceHistory[idx] = 1;
      entry.raidsAttended += 1;
    }
  }
  return { perUser, orderedReportCodes, latestReport };
}

// ============================================================
// Phase 7 — loot awards
// ============================================================

/**
 * Replace every `loot_awards` row with a fresh batch produced by
 * `runSyncLoot`. Idempotent — duplicate `(source, source_ref, item_id,
 * character_name)` rows in `entries` are deduped server-side.
 *
 * Each entry shape:
 *   { userId, characterId, characterName, itemId, awardedAt, source, sourceRef }
 *
 * `userId` and `characterId` may be `null` for orphans we couldn't resolve.
 */
const LOOT_AWARDS_SELECT_COLS = `
  id,
  user_id AS userId,
  character_id AS characterId,
  character_name AS characterName,
  item_id AS itemId,
  item_name AS itemName,
  awarded_at AS awardedAt,
  source,
  source_ref AS sourceRef,
  report_code AS reportCode,
  report_title AS reportTitle,
  report_raid_name AS reportRaidName,
  report_uploader AS reportUploader,
  raw_type AS rawType
`;

export function lootAwardsReplaceAll({ entries } = {}) {
  return db().transaction(() => {
    db().prepare(`DELETE FROM loot_awards`).run();
    if (!Array.isArray(entries) || !entries.length) return { rows: 0 };
    const stmt = db().prepare(
      `INSERT OR IGNORE INTO loot_awards
         (user_id, character_id, character_name, item_id, item_name, awarded_at,
          source, source_ref, report_code, report_title, report_raid_name,
          report_uploader, raw_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    let written = 0;
    for (const e of entries) {
      const itemId = Number(e?.itemId);
      const characterName = String(e?.characterName || "").trim();
      const source = String(e?.source || "").trim();
      if (!Number.isInteger(itemId) || itemId <= 0) continue;
      if (!characterName) continue;
      if (!source) continue;
      const userId = Number.isInteger(Number(e?.userId)) && Number(e.userId) > 0 ? Number(e.userId) : null;
      const characterId =
        Number.isInteger(Number(e?.characterId)) && Number(e.characterId) > 0 ? Number(e.characterId) : null;
      const awardedAt = Number.isFinite(Number(e?.awardedAt)) ? Math.floor(Number(e.awardedAt)) : Date.now();
      const sourceRef = e?.sourceRef ? String(e.sourceRef) : null;
      const itemName = e?.itemName ? String(e.itemName) : null;
      const reportCode = e?.reportCode ? String(e.reportCode) : null;
      const reportTitle = e?.reportTitle ? String(e.reportTitle) : null;
      const reportRaidName = e?.reportRaidName ? String(e.reportRaidName) : null;
      const reportUploader = e?.reportUploader ? String(e.reportUploader) : null;
      const rawType = e?.rawType ? String(e.rawType) : null;
      const info = stmt.run(
        userId,
        characterId,
        characterName,
        itemId,
        itemName,
        awardedAt,
        source,
        sourceRef,
        reportCode,
        reportTitle,
        reportRaidName,
        reportUploader,
        rawType
      );
      written += info.changes || 0;
    }
    return { rows: written };
  })();
}

/** Read every loot award (used by `/api/loot-history` cutover). */
export function lootAwardsGetAll({ limit } = {}) {
  const cap =
    Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.min(20000, Math.floor(Number(limit))) : 20000;
  return db()
    .prepare(
      `SELECT ${LOOT_AWARDS_SELECT_COLS}
       FROM loot_awards
       ORDER BY awarded_at DESC, id DESC
       LIMIT ?`
    )
    .all(cap);
}

/** Distinct raids covered by `loot_awards` (newest first). */
export function lootAwardsListRaids() {
  return db()
    .prepare(
      `SELECT
         report_code AS reportCode,
         MAX(report_title) AS reportTitle,
         MAX(report_raid_name) AS reportRaidName,
         MAX(report_uploader) AS reportUploader,
         MAX(awarded_at) AS reportStartTime,
         COUNT(*) AS itemCount
       FROM loot_awards
       WHERE report_code IS NOT NULL AND report_code <> ''
       GROUP BY report_code
       ORDER BY reportStartTime DESC`
    )
    .all();
}

/** Read every loot award for a user's linked characters. */
export function lootAwardsGetByUserId(userId) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return [];
  return db()
    .prepare(
      `SELECT ${LOOT_AWARDS_SELECT_COLS}
       FROM loot_awards
       WHERE user_id = ?
       ORDER BY awarded_at DESC, id DESC`
    )
    .all(uid);
}

/** Read every loot award for a list of character ids. */
export function lootAwardsGetByCharacterIds(characterIds) {
  const ids = (Array.isArray(characterIds) ? characterIds : [])
    .map((x) => Number(x))
    .filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(",");
  return db()
    .prepare(
      `SELECT ${LOOT_AWARDS_SELECT_COLS}
       FROM loot_awards
       WHERE character_id IN (${placeholders})
       ORDER BY awarded_at DESC, id DESC`
    )
    .all(...ids);
}

// ============================================================
// Phase 8 — readiness counts (used by /api/admin/cutover-readiness)
// ============================================================

/**
 * Return non-zero row counts for each materialised table that backs an
 * already-cutover read path. A `0` here means the corresponding sync
 * worker has not produced any rows yet, so the legacy fallback path is
 * still serving production traffic — it is NOT yet safe to remove
 * dual-write writers for that store.
 */
export function cutoverReadinessCounts() {
  const tables = [
    "users",
    "user_characters",
    "raid_attendance",
    "raid_appearances",
    "death_totals",
    "first_clear_participants",
    "best_time_roster",
    "parse_summary",
    "badge_state",
    "loot_awards",
    "mvp_votes",
    "mvp_awards",
    "dm_subscribers",
    "role_alert_log",
    "hof_notes",
  ];
  const out = {};
  for (const name of tables) {
    try {
      const row = db().prepare(`SELECT COUNT(*) AS n FROM ${name}`).get();
      out[name] = Number(row?.n || 0);
    } catch (error) {
      out[name] = { error: error?.message || "unknown" };
    }
  }
  return out;
}

// ============================================================
// Migration from legacy JSON files (one-shot, idempotent)
// ============================================================

function migrateLegacyJson(dataDir) {
  const flagRow = db()
    .prepare(`SELECT value FROM schema_meta WHERE key = ?`)
    .get("legacy_json_migrated");
  if (flagRow?.value === "1") return;

  const nvJsonPath = path.join(dataDir, "nether-vortex-needs.json");
  if (existsSync(nvJsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(nvJsonPath, "utf8"));
      const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
      for (const entry of entries) {
        if (!entry?.userId) continue;
        nvUpsertCurrent({
          userId: String(entry.userId),
          displayName: String(entry.displayName || "Unknown"),
          items: entry.items,
          neededCount: Number(entry.neededCount) || 0,
          updatedAt: Number(entry.updatedAt) || Date.now(),
          requestCharacterName: entry.requestCharacterName,
          requestCharacterRole: entry.requestCharacterRole,
        });
        db()
          .prepare(`UPDATE nv_needs_history SET action = 'migrate' WHERE id = (SELECT MAX(id) FROM nv_needs_history WHERE user_id = ?)`)
          .run(String(entry.userId));
      }
    } catch (error) {
      console.warn("[item-needs-db] failed to migrate nether-vortex-needs.json:", error?.message || error);
    }
  }

  const p2JsonPath = path.join(dataDir, "p2-materials.json");
  if (existsSync(p2JsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(p2JsonPath, "utf8"));
      const map = parsed?.currentById && typeof parsed.currentById === "object" ? parsed.currentById : {};
      const entries = Object.entries(map);
      const now = Date.now();
      for (const [matId, val] of entries) {
        const v = Number(val);
        if (!matId || !Number.isFinite(v)) continue;
        p2UpsertMaterial({
          materialId: String(matId),
          currentValue: Math.max(0, Math.floor(v)),
          updatedAt: now,
        });
      }
    } catch (error) {
      console.warn("[item-needs-db] failed to migrate p2-materials.json:", error?.message || error);
    }
  }

  db()
    .prepare(`INSERT INTO schema_meta (key, value) VALUES ('legacy_json_migrated', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
    .run();
}
