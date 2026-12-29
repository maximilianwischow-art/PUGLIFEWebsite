/**
 * Bulwark Forever guild campaign ladder.
 * Phase I–III are live and auto-tracked. Phase IV–V stay locked story teases
 * until later raid/PvP chapters. Persistence (sticky completions) lives in the caller.
 */

const CREST_BASE = "/images/forever-tiers";
const ICON_BASE = "/images/forever-icons";

/** Soft-reset marker — changing this clears prior campaign sticky progress. */
export const FOREVER_CAMPAIGN_ID = "bulwark-campaign-v3";

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}

/**
 * @typedef {{
 *   id: string,
 *   label: string,
 *   description: string,
 *   action?: string,
 *   metric: string,
 *   icon: string,
 *   target: number
 * }} GuildChallengeDef
 *
 * @typedef {{
 *   index: number,
 *   id: string,
 *   name: string,
 *   motto: string,
 *   crest: string,
 *   tease?: boolean,
 *   teaseBlurb?: string,
 *   challenges: GuildChallengeDef[]
 * }} GuildTierDef
 */

/** @type {GuildTierDef[]} */
export const GUILD_TIERS = deepFreeze([
  {
    index: 1,
    id: "foundation",
    name: "Foundation of the Bulwark",
    motto: "Raise the walls before the war begins.",
    crest: `${CREST_BASE}/tier-1.webp`,
    challenges: [
      {
        id: "linked-15",
        label: "15 characters linked to Discord",
        description: "Bind Discord to the roster so the guild hall can see who stands ready.",
        action: "Claim your Forever main on Profile",
        metric: "linkedCount",
        icon: `${ICON_BASE}/challenge-linkedCount.jpg`,
        target: 15,
      },
      {
        id: "level60-20",
        label: "20 characters at level 60",
        description: "A first company at the Forever cap — the core of the chapter.",
        action: "Level a character to 60",
        metric: "level60Count",
        icon: `${ICON_BASE}/challenge-level60Count.jpg`,
        target: 20,
      },
      {
        id: "dualprof-12",
        label: "12 characters with both professions",
        description: "Every adventurer should carry two trades into the field.",
        action: "Train both primary professions (skill 10+)",
        metric: "dualProfessionCount",
        icon: `${ICON_BASE}/challenge-professionCaps.jpg`,
        target: 12,
      },
      {
        id: "profcaps-20",
        label: "20 primary professions at 300",
        description: "Cap the forges, looms, and alembics that will supply the Keep.",
        action: "Cap a primary profession at 300",
        metric: "professionCaps",
        icon: `${ICON_BASE}/challenge-professionCaps.jpg`,
        target: 20,
      },
      {
        id: "classes60-all",
        label: "A level 60 of every class",
        description: "Blade, spell, and prayer alike — every Alliance calling at the summit.",
        action: "Bring an under-represented class to 60",
        metric: "classesAt60",
        icon: `${ICON_BASE}/challenge-classesAt60.jpg`,
        target: 9,
      },
    ],
  },
  {
    index: 2,
    id: "keys",
    name: "Keys of the Keep",
    motto: "Dungeon steel and trade goods before the first raid horn.",
    crest: `${CREST_BASE}/tier-2.webp`,
    challenges: [
      {
        id: "level60-40",
        label: "40 characters at level 60",
        description: "A raid-sized chapter standing at the Forever cap.",
        action: "Level another character to 60 or recruit",
        metric: "level60Count",
        icon: `${ICON_BASE}/challenge-level60Count.jpg`,
        target: 40,
      },
      {
        id: "linked-30",
        label: "30 characters linked to Discord",
        description: "The war council needs every voice accounted for.",
        action: "Claim remaining mains and twinks on Profile",
        metric: "linkedCount",
        icon: `${ICON_BASE}/challenge-linkedCount.jpg`,
        target: 30,
      },
      {
        id: "secondarycaps-20",
        label: "20 secondary skills at 300",
        description: "Cooking, Fishing, and First Aid keep a campaign fed and mended.",
        action: "Cap Cooking, Fishing, or First Aid",
        metric: "secondaryCaps",
        icon: `${ICON_BASE}/challenge-secondaryCaps.jpg`,
        target: 20,
      },
      {
        id: "prebis-ready-8",
        label: "8 characters Pre-BiS ready",
        description: "At least four gear slots in Pre-BiS or better — dungeon farm pays off.",
        action: "Farm Scholo / Strat / LBRS Pre-BiS for your main",
        metric: "prebisReadyCount",
        icon: `${ICON_BASE}/challenge-achievementsEarned.jpg`,
        target: 8,
      },
      {
        id: "dungeon-farmers-15",
        label: "15 dungeon farmers",
        description: "Characters with high-tier last-boss kills on the dungeon boards.",
        action: "Run high-tier dungeons (Scholo, Strat, Spire, DM, BRD)",
        metric: "dungeonFarmerCount",
        icon: `${ICON_BASE}/challenge-memberCount.jpg`,
        target: 15,
      },
    ],
  },
  {
    index: 3,
    id: "first-thunder",
    name: "First Thunder",
    motto: "When the Keep's keys are forged, the raid horn sounds.",
    crest: `${CREST_BASE}/tier-3.webp`,
    challenges: [
      {
        id: "raid-log-1",
        label: "First Warcraft Logs report",
        description: "The raid horn is on the record — Bulwark’s Forever logs are live.",
        action: "Upload a Forever raid log to Warcraft Logs",
        metric: "raidReportCount",
        icon: `${ICON_BASE}/challenge-achievementsEarned.jpg`,
        target: 1,
      },
      {
        id: "raid-boss-kill-1",
        label: "First raid boss kill",
        description: "A Forever boss falls and the guild log records the kill.",
        action: "Clear a Forever raid boss",
        metric: "raidBossKillCount",
        icon: `${ICON_BASE}/challenge-level60Count.jpg`,
        target: 1,
      },
      {
        id: "raid-nights-5",
        label: "Five logged raid nights",
        description: "The chapter shows up again and again — raid identity starts with attendance.",
        action: "Log more Forever raid nights",
        metric: "raidNightCount",
        icon: `${ICON_BASE}/challenge-memberCount.jpg`,
        target: 5,
      },
      {
        id: "raid-raiders-30",
        label: "30 raiders on the logs",
        description: "A real raid chapter, not a scouting party.",
        action: "Bring more of the roster onto a logged night",
        metric: "raidUniqueRaiderCount",
        icon: `${ICON_BASE}/challenge-linkedCount.jpg`,
        target: 30,
      },
      {
        id: "raid-kills-40",
        label: "40 raid boss kills",
        description: "Barrow Deeps and Hyjal start to look farmed, not merely visited.",
        action: "Keep clearing Forever bosses",
        metric: "raidBossKillCount",
        icon: `${ICON_BASE}/challenge-level60Count.jpg`,
        target: 40,
      },
      {
        id: "raid-parse-90",
        label: "A parse of 90 or better",
        description: "Someone in Bulwark posts a standout Forever parse.",
        action: "Push a boss parse to 90+",
        metric: "raidBestParse",
        icon: `${ICON_BASE}/challenge-classesAt60.jpg`,
        target: 90,
      },
    ],
  },
  {
    index: 4,
    id: "bastion-rising",
    name: "Bastion Rising",
    motto: "Where the Bulwark stands, the line holds.",
    crest: `${CREST_BASE}/tier-4.webp`,
    tease: true,
    teaseBlurb:
      "Mid-tier war — the next raid chapter, deeper BiS, organized PvP identity, and Legend frames on the wall.",
    challenges: [],
  },
  {
    index: 5,
    id: "eternal",
    name: "Bulwark Eternal",
    motto: "Kingdoms fall. The Bulwark endures.",
    crest: `${CREST_BASE}/tier-5.webp`,
    tease: true,
    teaseBlurb:
      "Endgame prestige — late-raid farm, deep BiS, long-term attendance, and the living legends of the Bulwark.",
    challenges: [],
  },
]);

export const GUILD_MAX_TIER = GUILD_TIERS.length;

function skillOf(prof) {
  const n = Number(prof?.skillPoints);
  return Number.isFinite(n) ? n : 0;
}

function textKey(value) {
  return String(value || "").trim().toLowerCase();
}

/**
 * @param {{ members?: object[], achievementMembers?: object[], extras?: Record<string, number> }} args
 */
export function computeGuildMetrics({ members, achievementMembers, extras } = {}) {
  const roster = Array.isArray(members) ? members : [];
  const accounts = Array.isArray(achievementMembers) ? achievementMembers : [];
  const extra = extras && typeof extras === "object" ? extras : {};

  let level60Count = 0;
  let linkedCount = 0;
  let professionCaps = 0;
  let secondaryCaps = 0;
  let dualProfessionCount = 0;
  const classes = new Set();
  const races = new Set();

  for (const member of roster) {
    if (!member) continue;
    const level = Number(member.level) || 0;
    if (level >= 60) {
      level60Count += 1;
      const cls = textKey(member.className);
      const race = textKey(member.raceName);
      if (cls) classes.add(cls);
      if (race) races.add(race);
    }
    if (member.discordLinked) linkedCount += 1;
    const p1 = skillOf(member.profession1);
    const p2 = skillOf(member.profession2);
    if (p1 >= 10 && p2 >= 10) dualProfessionCount += 1;
    for (const prof of [member.profession1, member.profession2]) {
      if (prof && skillOf(prof) >= 300) professionCaps += 1;
    }
    for (const sec of Array.isArray(member.secondaries) ? member.secondaries : []) {
      if (sec && skillOf(sec) >= 300) secondaryCaps += 1;
    }
  }

  let achievementsEarned = 0;
  let legendCount = 0;
  for (const account of accounts) {
    achievementsEarned += Number(account?.achievementCount) || 0;
    if (account?.frameId === "legend") legendCount += 1;
  }

  return {
    memberCount: roster.length,
    level60Count,
    linkedCount,
    professionCaps,
    secondaryCaps,
    dualProfessionCount,
    classesAt60: classes.size,
    racesAt60: races.size,
    achievementsEarned,
    accountCount: accounts.length,
    legendCount,
    prebisReadyCount: Number(extra.prebisReadyCount) || 0,
    dungeonFarmerCount: Number(extra.dungeonFarmerCount) || 0,
    raidReportCount: Number(extra.raidReportCount) || 0,
    raidNightCount: Number(extra.raidNightCount) || 0,
    raidBossKillCount: Number(extra.raidBossKillCount) || 0,
    raidUniqueRaiderCount: Number(extra.raidUniqueRaiderCount) || 0,
    raidBestParse: Number(extra.raidBestParse) || 0,
    raidZonesCleared: Number(extra.raidZonesCleared) || 0,
  };
}

function stickyTime(map, key) {
  const n = Number(map?.[key]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function emptyForeverGuildSticky() {
  return {
    campaignId: FOREVER_CAMPAIGN_ID,
    tiers: {},
    challenges: {},
  };
}

export function normalizeForeverGuildSticky(parsed) {
  if (!parsed || typeof parsed !== "object") return emptyForeverGuildSticky();
  if (String(parsed.campaignId || "") !== FOREVER_CAMPAIGN_ID) {
    return emptyForeverGuildSticky();
  }
  return {
    campaignId: FOREVER_CAMPAIGN_ID,
    tiers: parsed.tiers && typeof parsed.tiers === "object" ? { ...parsed.tiers } : {},
    challenges:
      parsed.challenges && typeof parsed.challenges === "object" ? { ...parsed.challenges } : {},
  };
}

export function evaluateGuildProgress({ metrics, sticky, now } = {}) {
  const at = Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const m = metrics || {};
  const base = normalizeForeverGuildSticky(sticky);
  const nextSticky = {
    campaignId: FOREVER_CAMPAIGN_ID,
    tiers: { ...base.tiers },
    challenges: { ...base.challenges },
  };
  let changed =
    !sticky ||
    String(sticky.campaignId || "") !== FOREVER_CAMPAIGN_ID ||
    Object.keys(sticky.tiers || {}).some((id) => !GUILD_TIERS.some((t) => t.id === id)) ||
    Object.keys(sticky.challenges || {}).some(
      (id) => !GUILD_TIERS.some((t) => t.challenges.some((c) => c.id === id))
    );

  // Drop sticky keys from the previous campaign / retired challenges.
  if (changed) {
    const liveTierIds = new Set(GUILD_TIERS.map((t) => t.id));
    const liveChallengeIds = new Set(
      GUILD_TIERS.flatMap((t) => t.challenges.map((c) => c.id))
    );
    for (const id of Object.keys(nextSticky.tiers)) {
      if (!liveTierIds.has(id)) delete nextSticky.tiers[id];
    }
    for (const id of Object.keys(nextSticky.challenges)) {
      if (!liveChallengeIds.has(id)) delete nextSticky.challenges[id];
    }
  }

  let previousUnlocked = true;

  const tiers = GUILD_TIERS.map((tier) => {
    if (tier.tease) {
      previousUnlocked = false;
      return {
        index: tier.index,
        id: tier.id,
        name: tier.name,
        motto: tier.motto,
        crest: tier.crest,
        unlocked: false,
        unlockedAt: null,
        tease: true,
        teaseBlurb: tier.teaseBlurb || "",
        challenges: [],
      };
    }

    const challenges = tier.challenges.map((challenge) => {
      const current = Number(m[challenge.metric]) || 0;
      const stuck = stickyTime(nextSticky.challenges, challenge.id);
      const done = stuck != null || current >= challenge.target;
      let completedAt = stuck;
      if (done && completedAt == null) {
        completedAt = at;
        nextSticky.challenges[challenge.id] = at;
        changed = true;
      }
      return {
        id: challenge.id,
        label: challenge.label,
        description: challenge.description,
        action: challenge.action || "",
        metric: challenge.metric,
        icon: challenge.icon,
        current,
        target: challenge.target,
        done,
        completedAt: done ? completedAt : null,
      };
    });

    const stuckTier = stickyTime(nextSticky.tiers, tier.id);
    const raidEraOpen = tier.id === "first-thunder" && Number(m.raidReportCount) > 0;
    const earned = (previousUnlocked || raidEraOpen) && challenges.length > 0 && challenges.every((c) => c.done);
    const unlocked = stuckTier != null || earned || raidEraOpen;
    let unlockedAt = stuckTier;
    if (unlocked && unlockedAt == null) {
      unlockedAt = at;
      nextSticky.tiers[tier.id] = at;
      changed = true;
    }
    previousUnlocked = unlocked;

    return {
      index: tier.index,
      id: tier.id,
      name: tier.name,
      motto: tier.motto,
      crest: tier.crest,
      unlocked,
      unlockedAt: unlocked ? unlockedAt : null,
      tease: false,
      teaseBlurb: "",
      challenges,
    };
  });

  let currentTier = null;
  for (const tier of tiers) if (tier.unlocked) currentTier = tier;
  const nextTier = currentTier
    ? tiers.find((tier) => tier.index > currentTier.index) || tiers.find((tier) => !tier.unlocked) || null
    : tiers.find((tier) => !tier.unlocked) || null;

  return {
    campaignId: FOREVER_CAMPAIGN_ID,
    tiers,
    tier: {
      current: currentTier
        ? {
            index: currentTier.index,
            id: currentTier.id,
            name: currentTier.name,
            crest: currentTier.crest,
            unlockedAt: currentTier.unlockedAt,
          }
        : null,
      next: nextTier
        ? {
            index: nextTier.index,
            id: nextTier.id,
            name: nextTier.name,
            crest: nextTier.crest,
            tease: Boolean(nextTier.tease),
            completed: nextTier.challenges.filter((c) => c.done).length,
            total: nextTier.challenges.length,
          }
        : null,
      maxTier: GUILD_MAX_TIER,
    },
    sticky: nextSticky,
    changed,
  };
}
