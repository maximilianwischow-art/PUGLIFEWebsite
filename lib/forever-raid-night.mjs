/**
 * Forever raid-night snapshot: Raid Helper signups matched onto the Bulwark roster,
 * plus Warcraft Logs Forever when the API key is opted in.
 */

import { normalizeForeverNameKey } from "./wow-forever-guild.mjs";
import { fetchForeverWclGuildSnapshot, FOREVER_WCL_GUILD } from "./forever-wcl.mjs";

const ABSENT_CLASSES = new Set(["absence", "bench", "tentative", "late"]);
const FOREVER_TITLE = /barrow|burrow|hyjal|onyxia|deeps|forever|bulwark/i;

export function cleanRaidHelperSignupName(raw) {
  let s = String(raw || "").trim();
  s = s.replace(/\s+\([^)]*\)\s*$/u, "");
  s = s.replace(/\s+[-–—|]\s+.*$/u, "");
  s = s.replace(/\s+\/\s+.*$/u, "");
  return s.trim();
}

function givenNameKey(member) {
  return normalizeForeverNameKey(member?.givenName || String(member?.characterName || "").split(/\s+/)[0] || "");
}

export function matchSignupToRoster(signupName, members) {
  const cleaned = cleanRaidHelperSignupName(signupName);
  const key = normalizeForeverNameKey(cleaned);
  if (!key) return null;
  const list = Array.isArray(members) ? members : [];

  const exact = list.filter((m) => m.nameKey === key);
  if (exact.length === 1) return { member: exact[0], kind: "exact" };

  const prefix = list.filter((m) => {
    const nameKey = String(m.nameKey || "");
    return nameKey.startsWith(key) || key.startsWith(nameKey);
  });
  if (prefix.length === 1 && key.length >= 4) return { member: prefix[0], kind: "prefix" };

  const given = list.filter((m) => givenNameKey(m) === key);
  if (given.length === 1) return { member: given[0], kind: "given" };

  return null;
}

function isForeverEvent(event, nowMs) {
  const title = String(event?.title || event?.displayTitle || "");
  if (!FOREVER_TITLE.test(title)) return false;
  const startSec = Number(event?.startTime || 0);
  if (!startSec) return true;
  const startMs = startSec > 1e12 ? startSec : startSec * 1000;
  const ageDays = (nowMs - startMs) / 86_400_000;
  return ageDays <= 45 && ageDays >= -21;
}

function signupIsPresent(signup) {
  const cls = String(signup?.className || signup?.cClassName || "").trim().toLowerCase();
  if (ABSENT_CLASSES.has(cls)) return false;
  const status = String(signup?.status || "").trim().toLowerCase();
  if (status && status !== "primary" && status !== "accepted") return false;
  return true;
}

function attachRosterClasses(wcl, members) {
  const fill = (row) => {
    if (!row || row.className) return;
    const match = matchSignupToRoster(row.name, members);
    if (match?.member?.className) row.className = match.member.className;
  };
  for (const report of Array.isArray(wcl?.reportFacts) ? wcl.reportFacts : []) {
    fill(report?.bestParse);
    for (const parse of Array.isArray(report?.playerParses) ? report.playerParses : []) fill(parse);
  }
  const brackets = wcl?.facts?.brackets && typeof wcl.facts.brackets === "object" ? wcl.facts.brackets : {};
  for (const bracket of Object.values(brackets)) {
    fill(bracket?.bestParse);
    for (const parse of Array.isArray(bracket?.playerParses) ? bracket.playerParses : []) fill(parse);
  }
  fill(wcl?.facts?.bestParse);
}

export function countForeverLoggedRaidNights(members, wcl) {
  const counts = Object.create(null);
  for (const member of Array.isArray(members) ? members : []) {
    if (member?.nameKey) counts[member.nameKey] = 0;
  }
  const nights = [];
  if (Array.isArray(wcl?.attendance) && wcl.attendance.length) {
    for (const row of wcl.attendance) {
      nights.push((row.players || []).map((p) => p.name).filter(Boolean));
    }
  } else if (Array.isArray(wcl?.reportFacts)) {
    for (const row of wcl.reportFacts) {
      if (row?.error) continue;
      nights.push(Array.isArray(row.raiderNames) ? row.raiderNames : []);
    }
  }
  for (const names of nights) {
    const seen = new Set();
    for (const name of names) {
      const match = matchSignupToRoster(name, members);
      const key = match?.member?.nameKey || normalizeForeverNameKey(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (counts[key] == null) counts[key] = 0;
      counts[key] += 1;
    }
  }
  return counts;
}

/**
 * @param {{
 *   members: object[],
 *   claims?: object[],
 *   listEvents: () => Promise<object[]>,
 *   getEvent: (id: string) => Promise<object|null>,
 *   identityName?: (userId: string) => string,
 * }} args
 */
export async function buildForeverRaidNightSnapshot({
  members = [],
  claims = [],
  listEvents,
  getEvent,
  identityName = () => "",
} = {}) {
  const nowMs = Date.now();
  const claimByName = new Map((claims || []).map((c) => [c.nameKey, c]));
  const wcl = await fetchForeverWclGuildSnapshot();

  let events = [];
  try {
    events = typeof listEvents === "function" ? await listEvents() : [];
  } catch (error) {
    events = [];
    var rhError = error?.message || "Raid Helper unavailable";
  }

  const foreverEvents = (Array.isArray(events) ? events : [])
    .filter((event) => isForeverEvent(event, nowMs))
    .sort((a, b) => Number(b.startTime || 0) - Number(a.startTime || 0))
    .slice(0, 8);

  const nights = [];
  const raidsByNameKey = new Map();
  const suggestionMap = new Map();

  for (const event of foreverEvents) {
    const id = String(event.id || event.raidId || "").trim();
    if (!id) continue;
    let detail = null;
    try {
      detail = typeof getEvent === "function" ? await getEvent(id) : null;
    } catch {
      detail = null;
    }
    const signUps = Array.isArray(detail?.signUps)
      ? detail.signUps
      : Array.isArray(detail?.signups)
        ? detail.signups
        : [];
    const startSec = Number(detail?.startTime || event.startTime || 0);
    const startMs = startSec > 1e12 ? startSec : startSec * 1000;
    const present = [];
    const unmatched = [];

    for (const signup of signUps) {
      if (!signupIsPresent(signup)) continue;
      const discordUserId = String(signup.userId || "").trim();
      const signupName = String(signup.name || "").trim();
      const match = matchSignupToRoster(signupName, members);
      if (!match) {
        unmatched.push({ signupName, cleanedName: cleanRaidHelperSignupName(signupName) });
        continue;
      }
      const member = match.member;
      const claim = claimByName.get(member.nameKey) || null;
      const row = {
        characterName: member.characterName,
        nameKey: member.nameKey,
        className: member.className || "",
        level: Number(member.level) || 0,
        signupName,
        matchKind: match.kind,
        linked: Boolean(claim),
        role: String(signup.className || signup.cClassName || "").trim(),
      };
      present.push(row);
      if (startMs && startMs <= nowMs) {
        raidsByNameKey.set(member.nameKey, (raidsByNameKey.get(member.nameKey) || 0) + 1);
      }

      if (discordUserId && !claim) {
        const sugKey = `${member.nameKey}::${discordUserId}`;
        if (!suggestionMap.has(sugKey)) {
          suggestionMap.set(sugKey, {
            nameKey: member.nameKey,
            characterName: member.characterName,
            discordUserId,
            displayName: identityName(discordUserId) || cleanRaidHelperSignupName(signupName),
            signupName,
            matchKind: match.kind,
            source: "raid-helper",
            eventTitle: String(detail?.title || event.title || ""),
          });
        }
      }
    }

    nights.push({
      id,
      title: String(detail?.displayTitle || detail?.title || event.title || "Raid"),
      startTime: startMs,
      upcoming: startMs > nowMs,
      signed: present.length,
      unmatched: unmatched.length,
      present: present.sort((a, b) => a.characterName.localeCompare(b.characterName)),
      unmatchedNames: unmatched.slice(0, 12),
    });
  }

  const lastNight = nights.find((n) => !n.upcoming) || nights[0] || null;
  const upcoming = nights.filter((n) => n.upcoming).slice(0, 3);
  const loggedRaidCounts = countForeverLoggedRaidNights(members, wcl);
  attachRosterClasses(wcl, members);

  return {
    ok: true,
    fetchedAt: nowMs,
    rhError: typeof rhError === "string" ? rhError : "",
    wcl: {
      ok: Boolean(wcl.ok),
      stale: Boolean(wcl.stale),
      needsOptIn: Boolean(wcl.needsOptIn),
      error: wcl.error || "",
      pageUrl: wcl.pageUrl || FOREVER_WCL_GUILD.pageUrl,
      reports: wcl.reports || [],
      facts: wcl.facts || null,
      metrics: wcl.metrics || null,
      reportFacts: Array.isArray(wcl.reportFacts) ? wcl.reportFacts : [],
      attendance: Array.isArray(wcl.attendance) ? wcl.attendance : [],
    },
    lastNight,
    upcoming,
    nights,
    raidsByNameKey: loggedRaidCounts,
    signupRaidNightsByNameKey: Object.fromEntries(raidsByNameKey),
    suggestions: [...suggestionMap.values()].sort(
      (a, b) => a.characterName.localeCompare(b.characterName) || a.displayName.localeCompare(b.displayName)
    ),
  };
}
