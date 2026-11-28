/**
 * Weekly dungeon points. A week starts Sunday 00:00 Europe/Berlin.
 * Points come from last-boss kills gained since that week's baseline.
 * 1st / 2nd / 3rd in each high-tier group earn 3 / 2 / 1. Tied scores share the place.
 */

import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { buildHighTierDungeonLeaderboards } from "./forever-dungeon-leaderboard.mjs";

export const DUNGEON_WEEK_TIME_ZONE = "Europe/Berlin";
const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const GROUP_SHORT = {
  "blackrock-spire": "Spire",
  "blackrock-depths": "Depths",
  "dire-maul": "Dire Maul",
  "stratholme": "Strat",
  "scholomance": "Scholo",
};

export function emptyDungeonWeekStore() {
  return {
    timeZone: DUNGEON_WEEK_TIME_ZONE,
    weekId: "",
    baseline: {},
    latest: {},
    current: null,
    baselineCounters: {},
    archive: [],
  };
}

export const WEEKLY_COUNTER_BOARDS = [
  {
    id: "recipes",
    name: "Recipes learned",
    unit: "learned",
    blurb: "Patterns, plans, formulae, schematics, cooking recipes, and first aid manuals.",
  },
  {
    id: "fish",
    name: "Fish caught",
    unit: "fish",
    blurb: "Fish caught.",
  },
  {
    id: "epics",
    name: "Epics looted",
    unit: "epics",
    blurb: "Epic items looted.",
  },
  {
    id: "social",
    name: "Emotes",
    unit: "emotes",
    blurb: "Hugs, cheers, waves, LOL, facepalms, and violins.",
  },
  {
    id: "deaths",
    name: "Deaths",
    unit: "deaths",
    blurb: "Total deaths.",
  },
];

function zonedParts(date, timeZone) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const map = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return map;
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function ymd(year, month, day) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Calendar date of the Sunday that opened the week containing `date`. */
export function dungeonWeekId(date = new Date(), timeZone = DUNGEON_WEEK_TIME_ZONE) {
  const parts = zonedParts(date, timeZone);
  const weekday = WEEKDAYS[parts.weekday] ?? 0;
  const utc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  const sunday = new Date(utc - weekday * 86400000);
  return ymd(sunday.getUTCFullYear(), sunday.getUTCMonth() + 1, sunday.getUTCDate());
}

function addCalendarDays(isoDate, days) {
  const [year, month, day] = String(isoDate || "").split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return ymd(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

function formatDay(isoDate) {
  const [year, month, day] = String(isoDate || "").split("-").map(Number);
  if (!year || !month || !day) return "";
  return `${day} ${MONTHS[month - 1]}`;
}

/** Instant of midnight at the start of `isoDate` in Europe/Berlin. */
export function berlinMidnight(isoDate) {
  const [year, month, day] = String(isoDate || "").split("-").map(Number);
  let guess = Date.UTC(year, month - 1, day, 0, 0, 0);
  for (let pass = 0; pass < 3; pass += 1) {
    const parts = zonedParts(new Date(guess), DUNGEON_WEEK_TIME_ZONE);
    const got = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second)
    );
    const target = Date.UTC(year, month - 1, day, 0, 0, 0);
    const delta = got - target;
    if (delta === 0) return new Date(guess).toISOString();
    guess -= delta;
  }
  return new Date(guess).toISOString();
}

export function describeDungeonWeek(weekId) {
  const endsOn = addCalendarDays(weekId, 6);
  const resetsOn = addCalendarDays(weekId, 7);
  return {
    id: weekId,
    timeZone: DUNGEON_WEEK_TIME_ZONE,
    startsOn: weekId,
    endsOn,
    label: `${formatDay(weekId)} – ${formatDay(endsOn)}`,
    resetsAt: berlinMidnight(resetsOn),
    resetsLabel: "Sunday 00:00",
  };
}

function plainKills(kills) {
  const out = {};
  const source = kills instanceof Map ? [...kills.entries()] : Object.entries(kills || {});
  for (const [wing, value] of source) {
    const n = Number(value) || 0;
    if (n > 0) out[String(wing)] = n;
  }
  return out;
}

function deltaKills(current, baseline) {
  const out = new Map();
  for (const [wing, value] of Object.entries(current || {})) {
    const gain = (Number(value) || 0) - (Number(baseline?.[wing]) || 0);
    if (gain > 0) out.set(wing, gain);
  }
  return out;
}

function slimRow(row) {
  return {
    characterName: row.characterName,
    classId: row.classId || "",
    className: row.className || "",
    level: Number(row.level) || 0,
    discordLinked: Boolean(row.discordLinked),
    userId: String(row.userId || ""),
    clears: Number(row.clears) || 0,
    kills: Number(row.kills) || 0,
    rank: Number(row.rank) || 0,
    points: Number(row.points) || 0,
  };
}

export function consolidateDungeonPoints(groups) {
  const byName = new Map();
  for (const group of groups || []) {
    for (const row of group.podium || []) {
      const key = String(row.characterName || "").trim().toLowerCase();
      if (!key || !(Number(row.points) > 0)) continue;
      let acc = byName.get(key);
      if (!acc) {
        acc = {
          characterName: row.characterName,
          classId: row.classId || "",
          className: row.className || "",
          level: Number(row.level) || 0,
          discordLinked: Boolean(row.discordLinked),
          userId: String(row.userId || ""),
          points: 0,
          firsts: 0,
          placements: [],
        };
        byName.set(key, acc);
      }
      acc.points += Number(row.points) || 0;
      if (Number(row.rank) === 1) acc.firsts += 1;
      if ((Number(row.level) || 0) > acc.level) acc.level = Number(row.level) || 0;
      acc.placements.push({
        groupId: group.id,
        groupName: group.name,
        short: GROUP_SHORT[group.id] || group.name,
        rank: Number(row.rank) || 0,
        points: Number(row.points) || 0,
      });
    }
  }
  const ordered = [...byName.values()].sort(
    (a, b) => b.points - a.points || b.firsts - a.firsts || a.characterName.localeCompare(b.characterName)
  );
  let place = 0;
  let prevPoints = null;
  return ordered.map((row, index) => {
    if (row.points !== prevPoints) {
      place = index + 1;
      prevPoints = row.points;
    }
    return { place, ...row };
  });
}

function snapshotCharacter(character) {
  return {
    characterName: String(character.characterName || "").trim(),
    classId: String(character.classId || "").trim().toLowerCase(),
    className: String(character.className || "").trim(),
    level: Number(character.level) || 0,
    discordLinked: Boolean(character.discordLinked),
    userId: String(character.userId || "").trim(),
    kills: plainKills(character.kills),
    counters: {
      recipes: Number(character.counters?.recipes) || 0,
      fish: Number(character.counters?.fish) || 0,
      epics: Number(character.counters?.epics) || 0,
      social: Number(character.counters?.social) || 0,
      deaths: Number(character.counters?.deaths) || 0,
    },
  };
}

const COUNTER_KEYS = ["recipes", "fish", "epics", "social", "deaths"];

function deltaCounter(current, baseline, key) {
  return Math.max(0, (Number(current?.[key]) || 0) - (Number(baseline?.[key]) || 0));
}

/** First time a character is seen, their current lifetime total is the baseline, so only later gains score. */
function seedCounterBaseline(priorCounters, snapCounters) {
  const base = {};
  for (const key of COUNTER_KEYS) {
    if (priorCounters && priorCounters[key] != null) base[key] = Number(priorCounters[key]) || 0;
    else base[key] = Number(snapCounters?.[key]) || 0;
  }
  return base;
}

function weeklyCounterBoards(latest, baselineCounters) {
  return WEEKLY_COUNTER_BOARDS.map((board) => {
    const ranked = Object.entries(latest || {})
      .map(([slug, row]) => ({
        characterName: row.characterName,
        classId: row.classId || "",
        className: row.className || "",
        level: Number(row.level) || 0,
        discordLinked: Boolean(row.discordLinked),
        userId: String(row.userId || ""),
        total: Number(row?.counters?.[board.id]) || 0,
        gain: deltaCounter(row?.counters, baselineCounters?.[slug], board.id),
      }))
      .filter((row) => row.gain > 0)
      .sort((a, b) => b.gain - a.gain || a.characterName.localeCompare(b.characterName));
    let place = 0;
    let prev = null;
    const placed = ranked.map((row, index) => {
      if (row.gain !== prev) {
        place = index + 1;
        prev = row.gain;
      }
      return { place, ...row };
    });
    return {
      id: board.id,
      name: board.name,
      unit: board.unit,
      blurb: board.blurb,
      total: placed.length,
      top: placed.slice(0, 5),
    };
  });
}

/**
 * Close the stored week when Sunday midnight has passed.
 * The closed board is the last scored snapshot, and its kill counts become the next baseline.
 */
export function rollDungeonWeek(store, now = new Date()) {
  const current = store && typeof store === "object" ? store : emptyDungeonWeekStore();
  const weekId = dungeonWeekId(now);
  if (current.weekId && current.weekId !== weekId) {
    const archive = Array.isArray(current.archive) ? current.archive.slice() : [];
    if (current.current && current.current.weekId === current.weekId) {
      archive.unshift({
        weekId: current.weekId,
        closedAt: now.getTime(),
        guild: current.current.guild || [],
        groups: current.current.groups || [],
      });
    }
    const baseline = {};
    const baselineCounters = {};
    for (const [slug, row] of Object.entries(current.latest || {})) {
      baseline[slug] = { ...(row?.kills || {}) };
      baselineCounters[slug] = { ...(row?.counters || {}) };
    }
    return {
      store: {
        ...current,
        weekId,
        baseline,
        baselineCounters,
        current: null,
        archive: archive.slice(0, 12),
      },
      rolled: true,
      closedWeekId: current.weekId,
    };
  }
  return {
    store: { ...emptyDungeonWeekStore(), ...current, weekId: current.weekId || weekId },
    rolled: false,
    closedWeekId: "",
  };
}

/**
 * Fold a live roster into the open week and score points from kills since Sunday.
 * A character whose statistics failed keeps their previous kill snapshot.
 */
export function applyDungeonWeek(store, characters, now = new Date()) {
  const rolled = rollDungeonWeek(store, now);
  const next = {
    ...rolled.store,
    baseline: { ...(rolled.store.baseline || {}) },
    baselineCounters: { ...(rolled.store.baselineCounters || {}) },
    latest: { ...(rolled.store.latest || {}) },
    archive: Array.isArray(rolled.store.archive) ? rolled.store.archive : [],
  };
  const openingWeek = Object.keys(next.baseline).length === 0;
  if (openingWeek) next.baselineCounters = {};
  for (const character of characters || []) {
    const slug = String(character?.slug || "").trim().toLowerCase();
    if (!slug || !character?.statsAvailable) continue;
    const snap = snapshotCharacter(character);
    if (!openingWeek && !next.baselineCounters[slug]) {
      next.baselineCounters[slug] = seedCounterBaseline(next.latest[slug]?.counters, snap.counters);
    }
    next.latest[slug] = snap;
  }
  const scoredCharacters = Object.entries(next.latest).map(([slug, row]) => ({
    characterName: row.characterName,
    classId: row.classId,
    className: row.className,
    level: row.level,
    discordLinked: row.discordLinked,
    userId: row.userId,
    kills: deltaKills(row.kills, next.baseline[slug]),
  }));
  const groups = buildHighTierDungeonLeaderboards(scoredCharacters);
  const guild = consolidateDungeonPoints(groups);
  const counters = weeklyCounterBoards(next.latest, next.baselineCounters);
  next.current = {
    weekId: next.weekId,
    scoredAt: now.getTime(),
    guild: guild.map((row) => ({
      place: row.place,
      characterName: row.characterName,
      classId: row.classId,
      className: row.className,
      level: row.level,
      discordLinked: row.discordLinked,
      userId: row.userId,
      points: row.points,
      firsts: row.firsts,
      placements: row.placements,
    })),
    groups: groups.map((group) => ({
      id: group.id,
      name: group.name,
      podium: (group.podium || []).map(slimRow),
    })),
    counters: counters.map((board) => ({
      id: board.id,
      name: board.name,
      top: board.top.slice(0, 3).map((row) => ({
        characterName: row.characterName,
        gain: row.gain,
        place: row.place,
      })),
    })),
  };
  const previous = next.archive[0] || null;
  return {
    store: next,
    rolled: rolled.rolled,
    groups,
    guild,
    counters,
    week: {
      ...describeDungeonWeek(next.weekId),
      opening: Object.keys(next.baseline).length === 0,
    },
    lastWeek: previous
      ? {
          ...describeDungeonWeek(previous.weekId),
          closedAt: previous.closedAt || null,
          guild: Array.isArray(previous.guild) ? previous.guild.slice(0, 3) : [],
        }
      : null,
  };
}

export function readDungeonWeekStore(filePath) {
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object") return emptyDungeonWeekStore();
    return { ...emptyDungeonWeekStore(), ...parsed };
  } catch {
    return emptyDungeonWeekStore();
  }
}

export function writeDungeonWeekStore(filePath, store) {
  const tmp = `${filePath}.tmp`;
  writeFileSync(tmp, JSON.stringify(store, null, 2));
  renameSync(tmp, filePath);
}
