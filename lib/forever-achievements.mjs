/**
 * Forever (Bulwark) account-wide achievement badges + portrait frame tiers.
 * Pure helpers — no server.js / DB imports.
 */

/** @typedef {{ id: string, name: string, description: string, icon: string, category: "forever", sortOrder: number }} ForeverBadgeCatalogEntry */
/** @typedef {{ tier: number, min: number, id: string, label: string }} ForeverFrameTier */

/** Portrait frame unlock thresholds (achievement count → tier). Matches site. */
export const FOREVER_FRAME_TIERS = Object.freeze([
  { tier: 1, min: 0, id: "initiate", label: "Initiate" },
  { tier: 2, min: 1, id: "proven", label: "Proven" },
  { tier: 3, min: 3, id: "veteran", label: "Veteran" },
  { tier: 4, min: 5, id: "champion", label: "Champion" },
  { tier: 5, min: 7, id: "legend", label: "Legend" },
]);

/**
 * Account-wide Forever badges (Main + Twink claims).
 * `forever-first-60-guild` omitted — roster members have no firstLevel60 / inLevel60Race field.
 * @type {ReadonlyArray<ForeverBadgeCatalogEntry>}
 */
export const FOREVER_BADGE_CATALOG = Object.freeze([
  {
    id: "forever-linked",
    name: "Linked",
    description: "Claim at least one Bulwark character to your Discord account.",
    icon: "/images/forever-badges/forever-linked.png",
    category: "forever",
    sortOrder: 10,
  },
  {
    id: "forever-main-claimed",
    name: "Main Claimed",
    description: "Set a Forever main on your Discord account.",
    icon: "/images/forever-badges/forever-main-claimed.png",
    category: "forever",
    sortOrder: 20,
  },
  {
    id: "forever-level-30",
    name: "Level 30",
    description: "Any claimed character reaches level 30.",
    icon: "/images/forever-badges/forever-level-30.png",
    category: "forever",
    sortOrder: 30,
  },
  {
    id: "forever-level-60",
    name: "Level 60",
    description: "Any claimed character reaches level 60.",
    icon: "/images/forever-badges/forever-level-60.png",
    category: "forever",
    sortOrder: 40,
  },
  {
    id: "forever-prof-150",
    name: "Profession 150",
    description: "Any primary profession on a claimed character reaches skill 150.",
    icon: "/images/forever-badges/forever-prof-150.png",
    category: "forever",
    sortOrder: 50,
  },
  {
    id: "forever-prof-300",
    name: "Profession Cap",
    description: "Any primary profession reaches skill 300, or fills its cap when max skill is at least 300.",
    icon: "/images/forever-badges/forever-prof-300.png",
    category: "forever",
    sortOrder: 60,
  },
  {
    id: "forever-dual-prof",
    name: "Dual Craft",
    description: "A claimed character has both primary professions at skill 10 or higher.",
    icon: "/images/forever-badges/forever-dual-prof.png",
    category: "forever",
    sortOrder: 70,
  },
  {
    id: "forever-rank-member",
    name: "Guild Member",
    description: "Any claimed character holds Member rank or better (rank ≤ 3).",
    icon: "/images/forever-badges/forever-rank-member.png",
    category: "forever",
    sortOrder: 80,
  },
  {
    id: "forever-rank-veteran",
    name: "Guild Veteran",
    description: "Any claimed character holds Veteran rank or better (rank ≤ 2).",
    icon: "/images/forever-badges/forever-rank-veteran.png",
    category: "forever",
    sortOrder: 90,
  },
]);

/**
 * @param {number} count
 * @returns {{ achievementCount: number, frameTier: number, frameId: string, frameLabel: string }}
 */
export function foreverFrameFromCount(count) {
  const n = Math.max(0, Number(count) || 0);
  let chosen = FOREVER_FRAME_TIERS[0];
  for (const row of FOREVER_FRAME_TIERS) {
    if (n >= row.min) chosen = row;
  }
  return {
    achievementCount: n,
    frameTier: chosen.tier,
    frameId: chosen.id,
    frameLabel: chosen.label,
  };
}

function lookupMember(membersByNameKey, nameKey) {
  const key = String(nameKey || "").trim();
  if (!key || membersByNameKey == null) return null;
  if (typeof membersByNameKey.get === "function") {
    return membersByNameKey.get(key) || null;
  }
  if (Object.prototype.hasOwnProperty.call(membersByNameKey, key)) {
    return membersByNameKey[key];
  }
  return null;
}

/** Best numeric skill from a profession blob (skill / skillPoints / level). */
function professionSkill(prof) {
  if (!prof || typeof prof !== "object") return 0;
  for (const field of ["skill", "skillPoints", "level"]) {
    const n = Number(prof[field]);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function professionMaxSkill(prof) {
  if (!prof || typeof prof !== "object") return 0;
  const n = Number(prof.maxSkillPoints ?? prof.maxSkill ?? prof.max);
  return Number.isFinite(n) ? n : 0;
}

function professionLabel(prof) {
  if (!prof || typeof prof !== "object") return "";
  return String(prof.name || prof.profession || "").trim();
}

function characterLabel(claim, member) {
  return String(member?.characterName || claim?.characterName || claim?.nameKey || "").trim();
}

function resolvedLevel(claim, member) {
  const fromMember = Number(member?.level);
  if (Number.isFinite(fromMember) && fromMember > 0) return fromMember;
  const fromClaim = Number(claim?.level);
  if (Number.isFinite(fromClaim) && fromClaim > 0) return fromClaim;
  return 0;
}

function resolvedRank(member) {
  const n = Number(member?.rank);
  return Number.isFinite(n) ? n : null;
}

function primaryProfessions(member) {
  return [member?.profession1 || null, member?.profession2 || null];
}

/**
 * Resolve account-wide Forever badges from Discord claims + roster members.
 * @param {{ claims?: Array<{ nameKey?: string, role?: string, characterName?: string, level?: number }>, membersByNameKey?: Map<string, object>|Record<string, object> }} input
 */
export function resolveForeverBadges({ claims = [], membersByNameKey = null } = {}) {
  const list = Array.isArray(claims) ? claims.filter(Boolean) : [];
  const evidenceById = Object.create(null);

  const mark = (id, evidence) => {
    if (!evidenceById[id]) evidenceById[id] = evidence;
  };

  if (list.length > 0) {
    mark("forever-linked", `Claimed ${list.length} character${list.length === 1 ? "" : "s"}`);
  }

  for (const claim of list) {
    if (String(claim?.role || "").toLowerCase() === "main") {
      mark("forever-main-claimed", characterLabel(claim, lookupMember(membersByNameKey, claim?.nameKey)) || "Main set");
      break;
    }
  }

  for (const claim of list) {
    const member = lookupMember(membersByNameKey, claim?.nameKey);
    const label = characterLabel(claim, member);
    const level = resolvedLevel(claim, member);
    const rank = resolvedRank(member);

    if (level >= 30) mark("forever-level-30", `${label || "Character"} · L${level}`);
    if (level >= 60) mark("forever-level-60", `${label || "Character"} · L${level}`);

    if (rank != null && rank <= 3) {
      mark("forever-rank-member", `${label || "Character"} · rank ${rank}`);
    }
    if (rank != null && rank <= 2) {
      mark("forever-rank-veteran", `${label || "Character"} · rank ${rank}`);
    }

    const [p1, p2] = primaryProfessions(member);
    for (const prof of [p1, p2]) {
      if (!prof) continue;
      const skill = professionSkill(prof);
      const maxSkill = professionMaxSkill(prof);
      const name = professionLabel(prof) || "Profession";
      if (skill >= 150) {
        mark("forever-prof-150", `${label || "Character"} · ${name} ${skill}`);
      }
      if (skill >= 300 || (maxSkill >= 300 && skill >= maxSkill && skill > 0)) {
        mark(
          "forever-prof-300",
          maxSkill >= 300 && skill >= maxSkill
            ? `${label || "Character"} · ${name} ${skill}/${maxSkill}`
            : `${label || "Character"} · ${name} ${skill}`
        );
      }
    }

    const s1 = professionSkill(p1);
    const s2 = professionSkill(p2);
    if (p1 && p2 && s1 >= 10 && s2 >= 10) {
      const n1 = professionLabel(p1) || "Prof 1";
      const n2 = professionLabel(p2) || "Prof 2";
      mark("forever-dual-prof", `${label || "Character"} · ${n1} ${s1} / ${n2} ${s2}`);
    }
  }

  const badges = FOREVER_BADGE_CATALOG.map((entry) => {
    const evidence = evidenceById[entry.id];
    const earned = Boolean(evidence);
    return earned ? { ...entry, earned: true, evidence } : { ...entry, earned: false };
  });

  const earnedIds = badges.filter((b) => b.earned).map((b) => b.id);
  const achievementCount = earnedIds.length;
  const frame = foreverFrameFromCount(achievementCount);

  return {
    earnedIds,
    badges,
    achievementCount,
    frame,
  };
}

/** Suggest matching: lowercase, strip spaces + apostrophes. */
function normalizeSuggestKey(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[''`´]/g, "")
    .replace(/\s+/g, "");
}

function bestNameScore(needle, haystack) {
  if (!needle || !haystack) return { score: 0, reason: "" };
  if (needle === haystack) return { score: 100, reason: "exact" };
  if (haystack.startsWith(needle) || needle.startsWith(haystack)) {
    return { score: 70, reason: "startsWith" };
  }
  if (haystack.includes(needle) || needle.includes(haystack)) {
    return { score: 50, reason: "includes" };
  }
  return { score: 0, reason: "" };
}

/**
 * Rank available roster members by Discord name similarity for claim suggestions.
 * @param {{ discordGlobalName?: string, discordUsername?: string, availableMembers?: object[] }} input
 * @returns {Array<object & { suggestScore: number, suggestReason: string }>}
 */
export function scoreClaimSuggestions({
  discordGlobalName = "",
  discordUsername = "",
  availableMembers = [],
} = {}) {
  const needles = [normalizeSuggestKey(discordGlobalName), normalizeSuggestKey(discordUsername)].filter(Boolean);
  const members = Array.isArray(availableMembers) ? availableMembers : [];

  const scored = members.map((member) => {
    const candidates = [
      member?.characterName,
      member?.givenName,
      member?.familyName,
      member?.nameKey,
    ]
      .map(normalizeSuggestKey)
      .filter(Boolean);

    let best = { score: 0, reason: "" };
    for (const needle of needles) {
      for (const hay of candidates) {
        const hit = bestNameScore(needle, hay);
        if (hit.score > best.score) best = hit;
      }
    }

    return {
      ...member,
      suggestScore: best.score,
      suggestReason: best.reason,
    };
  });

  scored.sort((a, b) => {
    if (b.suggestScore !== a.suggestScore) return b.suggestScore - a.suggestScore;
    const an = String(a.characterName || a.nameKey || "");
    const bn = String(b.characterName || b.nameKey || "");
    return an.localeCompare(bn);
  });

  return scored;
}
