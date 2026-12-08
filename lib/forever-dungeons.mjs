/**
 * Dungeon groups from missing Forever BiS and Pre-BiS.
 * Raid, quest, craft, and world-drop sources are ignored.
 */

import { CLASS_ROLES } from "./wow-forever-data.mjs";

/** Classic instance zone id → dungeon id. Shared instances stay on the parent until a boss splits them. */
const ZONE_DUNGEON = {
  2437: "ragefire-chasm",
  718: "wailing-caverns",
  1581: "deadmines",
  209: "shadowfang-keep",
  717: "stockades",
  719: "blackfathom-deeps",
  721: "gnomeregan",
  491: "razorfen-kraul",
  722: "razorfen-downs",
  796: "scarlet-monastery",
  1337: "uldaman",
  1176: "zul-farrak",
  2100: "maraudon",
  1477: "sunken-temple",
  1584: "blackrock-depths",
  1583: "blackrock-spire",
  2557: "dire-maul",
  2017: "stratholme",
  2057: "scholomance",
};

const DUNGEON_NAME = {
  "ragefire-chasm": "Ragefire Chasm",
  "wailing-caverns": "Wailing Caverns",
  deadmines: "The Deadmines",
  "shadowfang-keep": "Shadowfang Keep",
  stockades: "The Stockade",
  "blackfathom-deeps": "Blackfathom Deeps",
  gnomeregan: "Gnomeregan",
  "razorfen-kraul": "Razorfen Kraul",
  "razorfen-downs": "Razorfen Downs",
  "scarlet-monastery": "Scarlet Monastery",
  "scarlet-monastery-graveyard": "Scarlet Monastery Graveyard",
  "scarlet-monastery-library": "Scarlet Monastery Library",
  "scarlet-monastery-armory": "Scarlet Monastery Armory",
  "scarlet-monastery-cathedral": "Scarlet Monastery Cathedral",
  uldaman: "Uldaman",
  "zul-farrak": "Zul'Farrak",
  maraudon: "Maraudon",
  "sunken-temple": "Sunken Temple",
  "blackrock-depths": "Blackrock Depths",
  "blackrock-spire": "Blackrock Spire",
  "lower-blackrock-spire": "Lower Blackrock Spire",
  "upper-blackrock-spire": "Upper Blackrock Spire",
  "dire-maul": "Dire Maul",
  "dire-maul-east": "Dire Maul East",
  "dire-maul-west": "Dire Maul West",
  "dire-maul-north": "Dire Maul North",
  stratholme: "Stratholme",
  "stratholme-live": "Stratholme Live",
  "stratholme-undead": "Stratholme Undead",
  scholomance: "Scholomance",
};

/** Plain source text → dungeon id. Longer phrases come first. */
const SOURCE_ALIAS = [
  ["upper blackrock spire", "upper-blackrock-spire"],
  ["lower blackrock spire", "lower-blackrock-spire"],
  ["blackrock depths", "blackrock-depths"],
  ["stratholme live", "stratholme-live"],
  ["strat live", "stratholme-live"],
  ["stratholme undead", "stratholme-undead"],
  ["strat ud", "stratholme-undead"],
  ["dire maul east", "dire-maul-east"],
  ["dm east", "dire-maul-east"],
  ["dire maul west", "dire-maul-west"],
  ["dm west", "dire-maul-west"],
  ["dire maul north", "dire-maul-north"],
  ["dire maul tribute", "dire-maul-north"],
  ["dm north", "dire-maul-north"],
  ["dire maul", "dire-maul"],
  ["scarlet monastery cathedral", "scarlet-monastery-cathedral"],
  ["scarlet monastery armory", "scarlet-monastery-armory"],
  ["scarlet monastery library", "scarlet-monastery-library"],
  ["scarlet monastery graveyard", "scarlet-monastery-graveyard"],
  ["scarlet monastery", "scarlet-monastery"],
  ["scholomance", "scholomance"],
  ["scholo", "scholomance"],
  ["ubrs", "upper-blackrock-spire"],
  ["lbrs", "lower-blackrock-spire"],
  ["brd", "blackrock-depths"],
  ["sunken temple", "sunken-temple"],
  ["zul'farrak", "zul-farrak"],
  ["zul farrak", "zul-farrak"],
];

/** Boss npc id → wing, for instances that share one zone id. */
const BOSS_DUNGEON = new Map();

function addBosses(dungeonId, npcIds) {
  for (const npcId of npcIds) BOSS_DUNGEON.set(npcId, dungeonId);
}

addBosses("lower-blackrock-spire", [
  9196, 9217, 9218, 9219, 9236, 9237, 9568, 9596, 9718, 9736, 10220, 10263, 10268, 10376, 10584, 10596, 16080,
]);
addBosses("upper-blackrock-spire", [
  9816, 10264, 10339, 10363, 10366, 10371, 10372, 10429, 10430, 10442, 10447, 10509, 10742, 10814, 10899, 16042,
]);
addBosses("dire-maul-east", [11490, 11492, 13280, 14327, 14349, 14354]);
addBosses("dire-maul-west", [11486, 11487, 11488, 11489, 11496, 14506]);
addBosses("dire-maul-north", [11501, 14321, 14322, 14323, 14324, 14325, 14326]);
addBosses("stratholme-live", [10516, 10558, 10808, 10811, 10812, 10813, 10997, 11032, 11120, 11143]);
addBosses("stratholme-undead", [10393, 10435, 10436, 10437, 10438, 10439, 10440, 10809, 11082, 11121]);
addBosses("scarlet-monastery-graveyard", [3983, 4543, 6488, 6489, 6490]);
addBosses("scarlet-monastery-library", [3974, 6487]);
addBosses("scarlet-monastery-armory", [3975]);
addBosses("scarlet-monastery-cathedral", [3976, 3977, 4542]);

const SLOT_FAMILY = {
  HEAD: { worn: ["HEAD"], capacity: 1 },
  NECK: { worn: ["NECK"], capacity: 1 },
  SHOULDER: { worn: ["SHOULDER"], capacity: 1 },
  BACK: { worn: ["BACK"], capacity: 1 },
  CHEST: { worn: ["CHEST"], capacity: 1 },
  WRIST: { worn: ["WRIST"], capacity: 1 },
  HANDS: { worn: ["HANDS"], capacity: 1 },
  WAIST: { worn: ["WAIST"], capacity: 1 },
  LEGS: { worn: ["LEGS"], capacity: 1 },
  FEET: { worn: ["FEET"], capacity: 1 },
  FINGER: { worn: ["FINGER_1", "FINGER_2"], capacity: 2 },
  TRINKET: { worn: ["TRINKET_1", "TRINKET_2"], capacity: 2 },
  MAIN_HAND: { worn: ["MAIN_HAND", "OFF_HAND"], capacity: 1 },
  TWO_HAND: { worn: ["MAIN_HAND"], capacity: 1 },
  OFF_HAND: { worn: ["OFF_HAND"], capacity: 1 },
  RANGED: { worn: ["RANGED"], capacity: 1 },
};

const PARTY_SEATS = [
  ["tank", 1],
  ["heal", 1],
  ["dps", 3],
];

function normName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function rowMatchesItem(row, item) {
  const itemId = Number(item?.itemId) || 0;
  const name = normName(item?.name);
  return (itemId && Number(row?.itemId) === itemId) || (name && normName(row?.name) === name);
}

/**
 * @param {string} classId
 * @param {string} specId
 * @returns {"tank"|"heal"|"dps"|""}
 */
export function roleForForeverSpec(classId, specId) {
  const spec = String(specId || "").trim();
  const roles = CLASS_ROLES[String(classId || "").trim().toLowerCase()] || {};
  for (const roleId of ["tank", "heal", "dps"]) {
    if ((roles[roleId] || []).some((row) => row.id === spec)) return roleId;
  }
  return "";
}

/**
 * @param {{ npcId?: number, zoneId?: number, sourceKind?: string }} row
 * @returns {{ id: string, name: string } | null}
 */
export function dungeonFromBisRow(row) {
  if (!row || row.sourceKind === "craft" || row.sourceKind === "quest" || row.sourceKind === "world") return null;
  const npcId = Number(row.npcId) || 0;
  const zoneId = Number(row.zoneId) || 0;
  const fromText = dungeonIdFromSourceText(row.sourceText);
  const id = (npcId && BOSS_DUNGEON.get(npcId)) || ZONE_DUNGEON[zoneId] || fromText || "";
  const name = DUNGEON_NAME[id];
  return name ? { id, name } : null;
}

function dungeonIdFromSourceText(text) {
  const plain = String(text || "").toLowerCase();
  if (!plain) return "";
  for (const [alias, id] of SOURCE_ALIAS) {
    const pattern = alias.length <= 4 ? new RegExp(`\\b${alias}\\b`) : null;
    if (pattern ? pattern.test(plain) : plain.includes(alias)) return id;
  }
  return "";
}

/**
 * How many gear families currently wear Pre-BiS or BiS for the given list.
 * Used for guild campaign readiness (not dungeon-drop limited).
 * @param {Array<object>} wornItems
 * @param {Array<object>} rows
 * @returns {number}
 */
export function coveredForeverPrebisSlots(wornItems, rows) {
  const worn = Array.isArray(wornItems) ? wornItems : [];
  const list = Array.isArray(rows) ? rows : [];
  if (!worn.length || !list.length) return 0;

  const bySlot = new Map();
  for (const row of list) {
    const slot = String(row?.slot || "");
    if (!SLOT_FAMILY[slot]) continue;
    if (!bySlot.has(slot)) bySlot.set(slot, []);
    bySlot.get(slot).push(row);
  }

  const mainHand = worn.find((item) => item?.slot === "MAIN_HAND");
  const twoHandRows = bySlot.get("TWO_HAND") || [];
  const twoHandTier = !mainHand
    ? ""
    : twoHandRows.some((row) => row.tier === "bis" && rowMatchesItem(row, mainHand))
      ? "bis"
      : twoHandRows.some((row) => row.tier === "prebis" && rowMatchesItem(row, mainHand))
        ? "prebis"
        : "";

  let covered = 0;
  const counted = new Set();
  for (const [slot, slotRows] of bySlot) {
    if (twoHandTier && (slot === "MAIN_HAND" || slot === "OFF_HAND" || slot === "TWO_HAND")) {
      if (!counted.has("WEAPON")) {
        counted.add("WEAPON");
        covered += 1;
      }
      continue;
    }
    const family = SLOT_FAMILY[slot];
    const familyKey = family.worn.join("|");
    if (counted.has(familyKey)) continue;
    const equipped = worn.filter((item) => family.worn.includes(String(item?.slot || "")));
    const bis = slotRows.filter((row) => row.tier === "bis" || row.tier === "prebis");
    const hits = equipped.filter((item) => bis.some((row) => rowMatchesItem(row, item))).length;
    if (hits >= family.capacity) {
      counted.add(familyKey);
      covered += 1;
    }
  }
  return covered;
}

/**
 * BiS and Pre-BiS pieces this character is not already wearing, limited to dungeon drops.
 * A worn BiS piece clears that slot. A worn Pre-BiS piece still leaves the BiS upgrade.
 * @param {Array<object>} wornItems
 * @param {Array<object>} rows
 */
export function missingForeverBis(wornItems, rows) {
  const worn = Array.isArray(wornItems) ? wornItems : [];
  const list = Array.isArray(rows) ? rows : [];
  const bySlot = new Map();
  for (const row of list) {
    const slot = String(row?.slot || "");
    if (!SLOT_FAMILY[slot]) continue;
    if (!bySlot.has(slot)) bySlot.set(slot, []);
    bySlot.get(slot).push(row);
  }
  const mainHand = worn.find((item) => item?.slot === "MAIN_HAND");
  const twoHandRows = bySlot.get("TWO_HAND") || [];
  const twoHandTier = !mainHand
    ? ""
    : twoHandRows.some((row) => row.tier === "bis" && rowMatchesItem(row, mainHand))
      ? "bis"
      : twoHandRows.some((row) => row.tier === "prebis" && rowMatchesItem(row, mainHand))
        ? "prebis"
        : "";

  /** @type {Array<object>} */
  const needs = [];
  const seen = new Set();
  for (const [slot, slotRows] of bySlot) {
    if (twoHandTier === "bis" && (slot === "MAIN_HAND" || slot === "OFF_HAND" || slot === "TWO_HAND")) continue;
    if (twoHandTier === "prebis" && (slot === "MAIN_HAND" || slot === "OFF_HAND")) continue;
    const family = SLOT_FAMILY[slot];
    const equipped = worn.filter((item) => family.worn.includes(String(item?.slot || "")));
    const bis = slotRows.filter((row) => row.tier === "bis");
    const prebis = slotRows.filter((row) => row.tier === "prebis");
    const bisWorn = equipped.filter((item) => bis.some((row) => rowMatchesItem(row, item)));
    const prebisWorn = equipped.filter(
      (item) => !bisWorn.includes(item) && prebis.some((row) => rowMatchesItem(row, item))
    );
    if (bisWorn.length >= family.capacity) continue;
    const unowned = (candidates) =>
      candidates.filter((row) => !equipped.some((item) => rowMatchesItem(row, item)));
    const wanted = unowned(bis);
    const open = family.capacity - bisWorn.length - prebisWorn.length;
    if (open > 0) wanted.push(...unowned(prebis));
    const top = slotRows
      .filter((row) => row.tier === "optional" && Number(row.rank) >= 1 && Number(row.rank) <= 5)
      .sort((a, b) => Number(a.rank) - Number(b.rank));
    const wornRanks = equipped
      .map((item) => slotRows.find((row) => rowMatchesItem(row, item)))
      .filter(Boolean)
      .map((row) => Number(row.rank) || 99);
    const slotsFilled = wornRanks.length >= family.capacity;
    const worstWorn = wornRanks.length ? Math.max(...wornRanks) : 99;
    for (const row of unowned(top)) {
      if (slotsFilled && Number(row.rank) >= worstWorn) continue;
      wanted.push(row);
    }
    for (const row of wanted) {
      const dungeon = dungeonFromBisRow(row);
      if (!dungeon) continue;
      const key = `${row.tier}:${slot}:${row.itemId}:${dungeon.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const tier = row.tier === "prebis" ? "prebis" : row.tier === "optional" ? "optional" : "bis";
      needs.push({
        itemId: Number(row.itemId) || 0,
        name: String(row.name || ""),
        slot,
        tier,
        dungeonId: dungeon.id,
        dungeonName: dungeon.name,
      });
    }
  }
  return needs;
}

function publicCharacter(character) {
  return {
    slug: String(character?.slug || ""),
    name: String(character?.name || ""),
    classId: String(character?.classId || ""),
    className: String(character?.className || ""),
    specId: String(character?.specId || ""),
    specName: String(character?.specName || ""),
    role: String(character?.role || ""),
  };
}

function lootScore(items) {
  return (items || []).reduce((sum, item) => sum + (item.tier === "optional" ? 1 : 10), 0);
}

function byNeedThenName(a, b) {
  return lootScore(b.items) - lootScore(a.items) || a.character.name.localeCompare(b.character.name);
}

/**
 * One party per dungeon, ranked by how many characters still need a drop there.
 * @param {Array<{ slug: string, name: string, classId: string, className: string, specId: string, specName: string, role: string, needs: Array<object> }>} characters
 */
export function suggestDungeonGroups(characters) {
  const roster = Array.isArray(characters) ? characters.filter((row) => row && row.slug) : [];
  const fillers = {
    tank: roster.filter((row) => row.role === "tank").sort((a, b) => a.name.localeCompare(b.name)),
    heal: roster.filter((row) => row.role === "heal").sort((a, b) => a.name.localeCompare(b.name)),
    dps: roster.filter((row) => row.role === "dps").sort((a, b) => a.name.localeCompare(b.name)),
  };
  /** @type {Map<string, { id: string, name: string, people: Map<string, { character: object, items: Array<object> }> }>} */
  const dungeons = new Map();
  for (const character of roster) {
    for (const item of character.needs || []) {
      if (!item?.dungeonId) continue;
      if (!dungeons.has(item.dungeonId)) {
        dungeons.set(item.dungeonId, {
          id: item.dungeonId,
          name: item.dungeonName || DUNGEON_NAME[item.dungeonId] || item.dungeonId,
          people: new Map(),
        });
      }
      const dungeon = dungeons.get(item.dungeonId);
      if (!dungeon.people.has(character.slug)) dungeon.people.set(character.slug, { character, items: [] });
      dungeon.people.get(character.slug).items.push({
        itemId: Number(item.itemId) || 0,
        name: String(item.name || ""),
        slot: String(item.slot || ""),
        tier: item.tier === "prebis" ? "prebis" : item.tier === "optional" ? "optional" : "bis",
      });
    }
  }

  return [...dungeons.values()]
    .map((dungeon) => {
      const needers = [...dungeon.people.values()].sort(byNeedThenName);
      const used = new Set();
      const party = [];
      for (const [role, count] of PARTY_SEATS) {
        const pool = needers.filter((row) => row.character.role === role && !used.has(row.character.slug));
        for (let seat = 0; seat < count; seat += 1) {
          const pick = pool.shift();
          if (pick) {
            used.add(pick.character.slug);
            party.push({ ...publicCharacter(pick.character), noLoot: false, open: false, items: pick.items });
            continue;
          }
          const fill = (fillers[role] || []).find((row) => !used.has(row.slug));
          if (fill) {
            used.add(fill.slug);
            party.push({ ...publicCharacter(fill), noLoot: true, open: false, items: [] });
          } else {
            party.push({
              slug: "",
              name: "",
              classId: "",
              className: "",
              specId: "",
              specName: "",
              role,
              noLoot: false,
              open: true,
              items: [],
            });
          }
        }
      }
      const alternates = needers
        .filter((row) => !used.has(row.character.slug))
        .map((row) => ({ ...publicCharacter(row.character), noLoot: false, open: false, items: row.items }));
      const pieces = needers.reduce((sum, row) => sum + row.items.length, 0);
      return {
        id: dungeon.id,
        name: dungeon.name,
        overlap: needers.length,
        pieces,
        party,
        alternates,
      };
    })
    .sort((a, b) => b.overlap - a.overlap || b.pieces - a.pieces || a.name.localeCompare(b.name));
}
