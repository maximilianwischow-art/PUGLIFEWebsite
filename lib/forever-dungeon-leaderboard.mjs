/**
 * High-tier Forever dungeon groups.
 * A wing counts as cleared when its last boss has at least one kill on the
 * Blizzard statistics tab. Group rank is wings cleared, then total last-boss kills.
 */

/** @typedef {{ id: string, name: string, short: string, boss: string, pattern: RegExp, image: string, focus: string }} DungeonWing */
/** @typedef {{ id: string, name: string, blurb: string, image: string, dungeons: DungeonWing[] }} DungeonGroup */

/** @type {DungeonGroup[]} */
export const HIGH_TIER_DUNGEON_GROUPS = [
  {
    id: "blackrock-spire",
    name: "Blackrock Spire",
    blurb: "Lower and Upper Blackrock Spire.",
    image: "/images/dungeons/blackrock-spire.jpg",
    dungeons: [
      {
        id: "lower-blackrock-spire",
        name: "Lower Blackrock Spire",
        short: "LBRS",
        boss: "Overlord Wyrmthalak",
        pattern: /wyrmthalak/i,
        image: "/images/dungeons/blackrock-spire.jpg",
        focus: "left",
      },
      {
        id: "upper-blackrock-spire",
        name: "Upper Blackrock Spire",
        short: "UBRS",
        boss: "General Drakkisath",
        pattern: /drakkisath/i,
        image: "/images/dungeons/blackrock-spire.jpg",
        focus: "right",
      },
    ],
  },
  {
    id: "blackrock-depths",
    name: "Blackrock Depths",
    blurb: "The Dark Iron city under Blackrock Mountain.",
    image: "/images/dungeons/blackrock-depths.jpg",
    dungeons: [
      {
        id: "blackrock-depths",
        name: "Blackrock Depths",
        short: "BRD",
        boss: "Emperor Dagran Thaurissan",
        pattern: /dagran thaurissan/i,
        image: "/images/dungeons/blackrock-depths.jpg",
        focus: "center",
      },
    ],
  },
  {
    id: "dire-maul",
    name: "Dire Maul",
    blurb: "East, West, and North wings.",
    image: "/images/dungeons/dire-maul.jpg",
    dungeons: [
      {
        id: "dire-maul-east",
        name: "Dire Maul East",
        short: "DM East",
        boss: "Alzzin the Wildshaper",
        pattern: /alzzin/i,
        image: "/images/dungeons/dire-maul.jpg",
        focus: "left",
      },
      {
        id: "dire-maul-west",
        name: "Dire Maul West",
        short: "DM West",
        boss: "Prince Tortheldrin",
        pattern: /tortheldrin/i,
        image: "/images/dungeons/dire-maul.jpg",
        focus: "center",
      },
      {
        id: "dire-maul-north",
        name: "Dire Maul North",
        short: "DM North",
        boss: "King Gordok",
        pattern: /gordok/i,
        image: "/images/dungeons/dire-maul.jpg",
        focus: "right",
      },
    ],
  },
  {
    id: "stratholme",
    name: "Stratholme",
    blurb: "Living and Undead sides.",
    image: "/images/dungeons/stratholme.jpg",
    dungeons: [
      {
        id: "stratholme-live",
        name: "Stratholme Live",
        short: "Strat Live",
        boss: "Balnazzar",
        pattern: /balnazzar/i,
        image: "/images/dungeons/stratholme.jpg",
        focus: "left",
      },
      {
        id: "stratholme-undead",
        name: "Stratholme Undead",
        short: "Strat UD",
        boss: "Baron Rivendare",
        pattern: /rivendare/i,
        image: "/images/dungeons/stratholme.jpg",
        focus: "right",
      },
    ],
  },
  {
    id: "scholomance",
    name: "Scholomance",
    blurb: "The school of necromancy in the Western Plaguelands.",
    image: "/images/dungeons/scholomance.jpg",
    dungeons: [
      {
        id: "scholomance",
        name: "Scholomance",
        short: "Scholo",
        boss: "Darkmaster Gandling",
        pattern: /gandling/i,
        image: "/images/dungeons/scholomance.jpg",
        focus: "bottom",
      },
    ],
  },
];

const WING_BY_ID = new Map(
  HIGH_TIER_DUNGEON_GROUPS.flatMap((group) => group.dungeons.map((dungeon) => [dungeon.id, dungeon]))
);

function walkStatistics(node, out = []) {
  if (!node || typeof node !== "object") return out;
  const category = String(node.name || "");
  for (const stat of node.statistics || []) {
    out.push({
      name: String(stat?.name || ""),
      quantity: Number(stat?.quantity) || 0,
      category,
    });
  }
  for (const sub of node.sub_categories || []) walkStatistics(sub, out);
  return out;
}

/**
 * Last-boss kill counts keyed by wing id. Zero kills are omitted.
 * @param {object | null} statistics
 * @returns {Map<string, number>}
 */
export function wingKillsFromStatistics(statistics) {
  const kills = new Map();
  const stats = [];
  for (const category of statistics?.categories || []) walkStatistics(category, stats);
  for (const stat of stats) {
    if (stat.quantity <= 0 || !/kill/i.test(stat.name)) continue;
    for (const group of HIGH_TIER_DUNGEON_GROUPS) {
      for (const dungeon of group.dungeons) {
        if (!dungeon.pattern.test(stat.name)) continue;
        kills.set(dungeon.id, (kills.get(dungeon.id) || 0) + stat.quantity);
      }
    }
  }
  return kills;
}

const LEARNED_STAT = /(?:recipes known|recipes learned|patterns learned|plans learned|formulae learned|formulas learned|schematics learned|manuals learned)$/i;

/**
 * Weekly craft and loot counters from the statistics tab.
 * Recipes includes patterns, plans, formulae, schematics, cooking recipes, and first aid manuals.
 * @param {object | null} statistics
 * Social emotes are every statistic in the Social category.
 * Deaths is the single "Total deaths" counter, not the cause-by-cause lines under it.
 * @returns {{ recipes: number, fish: number, epics: number, social: number, deaths: number }}
 */
export function weeklyCountersFromStatistics(statistics) {
  const stats = [];
  for (const category of statistics?.categories || []) walkStatistics(category, stats);
  const counters = { recipes: 0, fish: 0, epics: 0, social: 0, deaths: 0 };
  for (const stat of stats) {
    const name = String(stat.name || "").trim();
    const category = String(stat.category || "").trim();
    const quantity = Number(stat.quantity) || 0;
    if (quantity <= 0 || !name) continue;
    if (/^fish caught$/i.test(name)) counters.fish += quantity;
    else if (/^epic items looted$/i.test(name)) counters.epics += quantity;
    else if (LEARNED_STAT.test(name)) counters.recipes += quantity;
    else if (/^social$/i.test(category)) counters.social += quantity;
    else if (/^deaths$/i.test(category) && /^total deaths$/i.test(name)) counters.deaths += quantity;
  }
  return counters;
}

function publicCharacter(row) {
  return {
    characterName: String(row?.characterName || "").trim(),
    classId: String(row?.classId || "").trim().toLowerCase(),
    className: String(row?.className || "").trim(),
    level: Number(row?.level) || 0,
    discordLinked: Boolean(row?.discordLinked),
    userId: String(row?.userId || "").trim(),
  };
}

function compareRaiders(a, b) {
  return b.clears - a.clears || b.kills - a.kills || a.characterName.localeCompare(b.characterName);
}

/** 1st, 2nd, and 3rd in a dungeon group. Tied scores share the place. */
export const DUNGEON_PLACE_POINTS = Object.freeze({ 1: 3, 2: 2, 3: 1 });

function withCompetitionRank(ranked) {
  let rank = 0;
  let prev = "";
  return ranked.map((row, index) => {
    const key = `${row.clears}:${row.kills}`;
    if (key !== prev) {
      rank = index + 1;
      prev = key;
    }
    return { ...row, rank, points: DUNGEON_PLACE_POINTS[rank] || 0 };
  });
}

/**
 * @param {Array<{ characterName: string, classId?: string, className?: string, level?: number, discordLinked?: boolean, userId?: string, kills: Map<string, number> | Record<string, number> }>} characters
 */
export function buildHighTierDungeonLeaderboards(characters) {
  const rows = (Array.isArray(characters) ? characters : [])
    .map((character) => {
      const source = character?.kills;
      const kills = source instanceof Map ? source : new Map(Object.entries(source || {}));
      return { ...publicCharacter(character), kills };
    })
    .filter((character) => character.characterName);

  return HIGH_TIER_DUNGEON_GROUPS.map((group) => {
    const ranked = rows
      .map((character) => {
        const wings = group.dungeons.map((dungeon) => ({
          id: dungeon.id,
          short: dungeon.short,
          kills: Number(character.kills.get(dungeon.id)) || 0,
        }));
        const clears = wings.filter((wing) => wing.kills > 0).length;
        const kills = wings.reduce((sum, wing) => sum + wing.kills, 0);
        return { ...publicCharacter(character), clears, kills, wings };
      })
      .filter((character) => character.clears > 0)
      .sort(compareRaiders);
    const placed = withCompetitionRank(ranked);

    const leader = placed[0] || null;
    const owners = leader ? ranked.filter((row) => row.clears === leader.clears && row.kills === leader.kills) : [];
    const dungeons = group.dungeons.map((dungeon) => {
      const holders = rows
        .map((character) => ({
          ...publicCharacter(character),
          kills: Number(character.kills.get(dungeon.id)) || 0,
        }))
        .filter((character) => character.kills > 0)
        .sort((a, b) => b.kills - a.kills || a.characterName.localeCompare(b.characterName));
      const holder = holders[0] || null;
      const tied = Boolean(holder && holders[1] && holders[1].kills === holder.kills);
      return {
        id: dungeon.id,
        name: dungeon.name,
        short: dungeon.short,
        boss: dungeon.boss,
        image: dungeon.image,
        focus: dungeon.focus,
        holder: holder ? { ...holder, tied } : null,
        top: holders.slice(0, 3).map((row, index) => ({ rank: index + 1, ...row })),
      };
    });

    return {
      id: group.id,
      name: group.name,
      blurb: group.blurb,
      image: group.image,
      wings: group.dungeons.length,
      owners: owners.map((row) => ({
        characterName: row.characterName,
        classId: row.classId,
        className: row.className,
        level: row.level,
        discordLinked: row.discordLinked,
        userId: row.userId,
        clears: row.clears,
        kills: row.kills,
      })),
      top: placed.slice(0, 5),
      podium: placed.filter((row) => row.points > 0),
      dungeons,
      raiders: placed.length,
    };
  });
}

export function knownWingIds() {
  return [...WING_BY_ID.keys()];
}
