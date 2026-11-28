/**
 * Best-in-slot lists from Wowhead's WoW: Forever class guides.
 * Phase sections feed the BiS glow. A heading that says pre-raid feeds Pre-BiS.
 * Worn gear matches on item id or on the item name, because Forever ids are not
 * always the classic ids Wowhead prints.
 */

import { readForeverBisCache, writeForeverBisCache } from "./forever-gear-db.mjs";

const BIS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const BIS_EMPTY_TTL_MS = 6 * 60 * 60 * 1000;

/** Catalog spec key → Wowhead Forever guide path under /forever/guide/classes/ */
const GUIDE_PATH = {
  "warrior:arms": "warrior/arms/bis-gear",
  "warrior:fury": "warrior/fury/bis-gear",
  "warrior:protection": "warrior/protection/bis-gear",
  "paladin:holy": "paladin/holy/bis-gear",
  "paladin:protection": "paladin/protection/bis-gear",
  "paladin:retribution": "paladin/retribution/bis-gear",
  "hunter:beast-mastery": "hunter/beast-mastery/bis-gear",
  "hunter:marksmanship": "hunter/marksmanship/bis-gear",
  "hunter:survival": "hunter/survival/bis-gear",
  "rogue:assassination": "rogue/assassination/bis-gear",
  "rogue:combat": "rogue/combat/bis-gear",
  "rogue:subtlety": "rogue/subtlety/bis-gear",
  "priest:discipline": "priest/discipline/bis-gear",
  "priest:holy": "priest/holy/bis-gear",
  "priest:shadow": "priest/shadow/bis-gear",
  "shaman:elemental": "shaman/elemental/bis-gear",
  "shaman:enhancement": "shaman/enhancement/bis-gear",
  "shaman:restoration": "shaman/restoration/bis-gear",
  "mage:arcane": "mage/arcane/bis-gear",
  "mage:fire": "mage/fire/bis-gear",
  "mage:frost": "mage/frost/bis-gear",
  "warlock:affliction": "warlock/affliction/bis-gear",
  "warlock:demonology": "warlock/demonology/bis-gear",
  "warlock:destruction": "warlock/destruction/bis-gear",
  "druid:balance": "druid/balance/bis-gear",
  "druid:feral-cat": "druid/feral/bis-gear-dps",
  "druid:feral-bear": "druid/feral/bis-gear-tank",
  "druid:restoration": "druid/restoration/bis-gear",
};

const SPEC_BY_NAME = {
  arms: "arms",
  fury: "fury",
  protection: "protection",
  holy: "holy",
  retribution: "retribution",
  "beast mastery": "beast-mastery",
  marksmanship: "marksmanship",
  survival: "survival",
  assassination: "assassination",
  combat: "combat",
  subtlety: "subtlety",
  discipline: "discipline",
  shadow: "shadow",
  elemental: "elemental",
  enhancement: "enhancement",
  restoration: "restoration",
  arcane: "arcane",
  fire: "fire",
  frost: "frost",
  affliction: "affliction",
  demonology: "demonology",
  destruction: "destruction",
  balance: "balance",
  feral: "feral-cat",
  "feral combat": "feral-cat",
  guardian: "feral-bear",
  bear: "feral-bear",
  "shadow magic": "shadow",
};

const SLOT_BY_TOC = {
  head: ["HEAD"],
  shoulder: ["SHOULDER"],
  shoulders: ["SHOULDER"],
  back: ["BACK"],
  cloak: ["BACK"],
  chest: ["CHEST"],
  wrist: ["WRIST"],
  wrists: ["WRIST"],
  hand: ["HANDS"],
  hands: ["HANDS"],
  waist: ["WAIST"],
  belt: ["WAIST"],
  leg: ["LEGS"],
  legs: ["LEGS"],
  feet: ["FEET"],
  boots: ["FEET"],
  neck: ["NECK"],
  ring: ["FINGER"],
  rings: ["FINGER"],
  finger: ["FINGER"],
  trinket: ["TRINKET"],
  trinkets: ["TRINKET"],
  "1h weapons": ["MAIN_HAND"],
  "1h weapon": ["MAIN_HAND"],
  "one handed weapons": ["MAIN_HAND"],
  "one handed weapon": ["MAIN_HAND"],
  "2h weapons": ["TWO_HAND"],
  "2h weapon": ["TWO_HAND"],
  "two handed weapons": ["TWO_HAND"],
  "two handed weapon": ["TWO_HAND"],
  offhands: ["OFF_HAND"],
  offhand: ["OFF_HAND"],
  "off hands": ["OFF_HAND"],
  "off hand": ["OFF_HAND"],
  shields: ["OFF_HAND"],
  shield: ["OFF_HAND"],
  ranged: ["RANGED"],
  "ranged weapons": ["RANGED"],
  "ranged weapon": ["RANGED"],
  wands: ["RANGED"],
  wand: ["RANGED"],
  relics: ["RANGED"],
  relic: ["RANGED"],
  idols: ["RANGED"],
  idol: ["RANGED"],
  librams: ["RANGED"],
  libram: ["RANGED"],
  totems: ["RANGED"],
  totem: ["RANGED"],
  sigils: ["RANGED"],
  sigil: ["RANGED"],
};

const WORN_SLOTS = {
  HEAD: ["HEAD"],
  NECK: ["NECK"],
  SHOULDER: ["SHOULDER"],
  BACK: ["BACK"],
  CHEST: ["CHEST"],
  WRIST: ["WRIST"],
  HANDS: ["HANDS"],
  WAIST: ["WAIST"],
  LEGS: ["LEGS"],
  FEET: ["FEET"],
  FINGER_1: ["FINGER"],
  FINGER_2: ["FINGER"],
  TRINKET_1: ["TRINKET"],
  TRINKET_2: ["TRINKET"],
  MAIN_HAND: ["MAIN_HAND", "TWO_HAND"],
  OFF_HAND: ["OFF_HAND", "MAIN_HAND"],
  RANGED: ["RANGED"],
};

/** @type {Map<string, Promise<Array<object>>>} */
const inflight = new Map();

function plainMarkup(value) {
  return String(value || "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\\[rnt]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tocKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&amp;/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function sectionFromHeading(toc) {
  const text = String(toc || "").toLowerCase();
  if (/pre[-\s]?raid|pre[-\s]?bis/.test(text)) return "prebis";
  if (/phase|\bbis\b|best in slot|current best/.test(text)) return "bis";
  return "";
}

function itemNamesFromHtml(html) {
  const names = new Map();
  const re = /"(\d+)":\{"name_enus":"((?:\\.|[^"\\])*)"/g;
  for (const match of String(html || "").matchAll(re)) {
    const id = Number(match[1]);
    if (!id || names.has(id)) continue;
    try {
      names.set(id, JSON.parse(`"${match[2]}"`));
    } catch {
      names.set(id, match[2]);
    }
  }
  return names;
}

/**
 * Source column of a guide row. Quests, crafts, and bare world drops are not dungeons.
 * @param {string} raw
 * @returns {{ npcId: number, zoneId: number, sourceKind: "drop"|"quest"|"craft"|"world" }}
 */
function sourceFromCell(raw) {
  const text = String(raw || "");
  const npcId = Number(text.match(/\[npc=(\d+)\]/)?.[1] || 0) || 0;
  const zoneId = Number(text.match(/\[zone=(\d+)\]/)?.[1] || 0) || 0;
  const plain = plainMarkup(text).toLowerCase();
  let sourceKind = "drop";
  if (/\[skill=/.test(text) || /\[spell=/.test(text)) sourceKind = "craft";
  else if (/\[quest=/.test(text) || /\bquest(?:line)?\b/.test(plain)) sourceKind = "quest";
  else if (
    !npcId &&
    !zoneId &&
    (/^(drop|world drop|vendor|reputation|pvp|boe|bop)$/.test(plain.replace(/[^a-z ]/g, "").trim()) || !plain)
  ) {
    sourceKind = "world";
  }
  return { npcId, zoneId, sourceKind };
}

/**
 * Pull BiS / Pre-BiS rows out of a Wowhead Forever guide page.
 * @param {string} html
 * @returns {Array<{ slot: string, tier: "bis"|"prebis", itemId: number, name: string, npcId: number, zoneId: number, sourceKind: string }>}
 */
export function parseWowheadBisHtml(html) {
  const source = String(html || "");
  const names = itemNamesFromHtml(source);
  const tokenRe =
    /\[(h2|h3)[^\]]*toc=\\"([^\\"]+)\\"[\s\S]*?\[\\\/\1\]|\[table[\s\S]*?\[\\\/table\]/g;
  /** @type {Array<{ slot: string, tier: "bis"|"prebis", itemId: number, name: string, npcId: number, zoneId: number, sourceKind: string }>} */
  const rows = [];
  const seen = new Set();
  let section = "";
  let slots = [];
  for (const match of source.matchAll(tokenRe)) {
    if (match[1] === "h2") {
      section = sectionFromHeading(match[2]);
      slots = [];
      continue;
    }
    if (match[1] === "h3") {
      slots = SLOT_BY_TOC[tocKey(match[2])] || [];
      continue;
    }
    if (!section || !slots.length) continue;
    const table = match[0];
    if (!/\[item=\d+\]/.test(table)) continue;
    let listed = 0;
    for (const row of table.matchAll(/\[tr\]([\s\S]*?)\[\\\/tr\]/g)) {
      const cells = [...row[1].matchAll(/\[td[^\]]*\]([\s\S]*?)\[\\\/td\]/g)];
      if (!cells[1] || !/\[item=\d+\]/.test(cells[1][1])) continue;
      listed += 1;
      if (listed > 5) continue;
      const rank = plainMarkup(cells[0][1]).toLowerCase().replace(/[^a-z]/g, "");
      let tier = "optional";
      if (rank.startsWith("prebis") || rank.startsWith("preraid")) tier = "prebis";
      else if (section && (rank === "best" || rank.startsWith("bis"))) tier = section;
      const dropped = sourceFromCell(cells[2]?.[1] || "");
      const ids = [...cells[1][1].matchAll(/\[item=(\d+)\]/g)].map((item) => Number(item[1]));
      for (const itemId of ids) {
        if (!itemId) continue;
        for (const slot of slots) {
          const key = `${tier}:${slot}:${itemId}`;
          if (seen.has(key)) continue;
          seen.add(key);
          rows.push({
            slot,
            tier,
            rank: listed,
            itemId,
            name: names.get(itemId) || "",
            npcId: dropped.npcId,
            zoneId: dropped.zoneId,
            sourceKind: dropped.sourceKind,
            sourceText: plainMarkup(cells[2]?.[1] || ""),
          });
        }
      }
    }
  }
  return rows;
}

export function foreverGuideUrl(specKey) {
  const path = GUIDE_PATH[String(specKey || "")];
  return path ? `https://www.wowhead.com/forever/guide/classes/${path}` : "";
}

/**
 * Map a Blizzard specialization name onto a Forever guide key.
 * @returns {{ key: string, classId: string, specId: string, name: string } | null}
 */
export function foreverSpecFromBlizzard(classId, specName) {
  const cls = String(classId || "").trim().toLowerCase();
  const label = String(specName || "").trim();
  const name = label
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let specId = SPEC_BY_NAME[name] || "";
  if (!specId) {
    const keys = Object.keys(SPEC_BY_NAME).sort((a, b) => b.length - a.length);
    const hit = keys.find((key) => name.startsWith(key));
    specId = hit ? SPEC_BY_NAME[hit] : "";
  }
  if (!cls || !specId) return null;
  const key = `${cls}:${specId}`;
  if (!GUIDE_PATH[key]) return null;
  const displayName = specId
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  return { key, classId: cls, specId, name: displayName || label };
}

function normName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function listHit(list, itemId, name) {
  return (list || []).some((row) => (itemId && row.itemId === itemId) || (name && normName(row.name) === name));
}

/**
 * Copy equipped items and mark worn BiS / Pre-BiS pieces.
 * BiS wins when a piece is on both lists.
 */
export function annotateForeverGearBis(items, rows) {
  const lists = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const key = `${row.slot}:${row.tier}`;
    if (!lists.has(key)) lists.set(key, []);
    lists.get(key).push(row);
  }
  return (Array.isArray(items) ? items : []).map((item) => {
    const slots = WORN_SLOTS[String(item?.slot || "")] || [];
    const itemId = Number(item?.itemId) || 0;
    const name = normName(item?.name);
    let tier = "";
    for (const slot of slots) {
      if (listHit(lists.get(`${slot}:bis`), itemId, name)) {
        tier = "bis";
        break;
      }
      if (!tier && listHit(lists.get(`${slot}:prebis`), itemId, name)) tier = "prebis";
    }
    return { ...item, bis: tier };
  });
}

async function fetchForeverBis(specKey) {
  const url = foreverGuideUrl(specKey);
  if (!url) return [];
  const cached = readForeverBisCache(specKey);
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0",
      Accept: "text/html",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok || !String(res.url || "").includes("/forever/")) {
    if (cached) return cached.rows;
    throw new Error(`Wowhead BiS guide failed (${res.status})`);
  }
  const html = await res.text();
  const rows = parseWowheadBisHtml(html);
  writeForeverBisCache(specKey, url, rows);
  return rows;
}

/**
 * Cached Wowhead BiS rows for one spec key (`warrior:fury`).
 * @returns {Promise<Array<object>>}
 */
function bisRowsHaveSource(rows) {
  return (Array.isArray(rows) ? rows : []).every(
    (row) =>
      row &&
      Object.prototype.hasOwnProperty.call(row, "npcId") &&
      Object.prototype.hasOwnProperty.call(row, "zoneId") &&
      Object.prototype.hasOwnProperty.call(row, "rank")
  );
}

export async function loadForeverBis(specKey) {
  const key = String(specKey || "").trim();
  if (!GUIDE_PATH[key]) return [];
  const cached = readForeverBisCache(key);
  const age = cached ? Date.now() - cached.fetchedAt : Infinity;
  const ttl = cached && cached.rows.length === 0 ? BIS_EMPTY_TTL_MS : BIS_TTL_MS;
  if (cached && age < ttl && bisRowsHaveSource(cached.rows)) return cached.rows;
  if (inflight.has(key)) return inflight.get(key);
  const job = fetchForeverBis(key)
    .catch((error) => {
      if (cached) return cached.rows;
      throw error;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}
