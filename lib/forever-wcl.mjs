/**
 * Warcraft Logs Forever (forever.warcraftlogs.com) public GraphQL client.
 * Client-credentials only — public reports/guild data.
 */

export const FOREVER_WCL_TOKEN_URL = "https://forever.warcraftlogs.com/oauth/token";
export const FOREVER_WCL_GRAPHQL_URL = "https://forever.warcraftlogs.com/api/v2/client";
export const FOREVER_WCL_GUILD = Object.freeze({
  name: "Bulwark",
  serverSlug: "normal",
  serverRegion: "EU",
  pageUrl: "https://forever.warcraftlogs.com/guild/eu/normal/bulwark",
});

let cachedToken = "";
let cachedTokenExpiresAt = 0;
let lastGoodGuildSnapshot = null;
let wclBackoffUntil = 0;

const WCL_RATE_LIMIT_BACKOFF_MS = 10 * 60_000;

function isWclRateLimitError(error) {
  return (
    error?.code === "WCL_RATE_LIMIT" ||
    Number(error?.status) === 429 ||
    /too many requests/i.test(String(error?.message || ""))
  );
}

function envCreds() {
  return {
    clientId: String(process.env.WCL_CLIENT_ID || "").trim(),
    clientSecret: String(process.env.WCL_CLIENT_SECRET || "").trim(),
  };
}

export async function getForeverWclAccessToken() {
  const now = Date.now();
  if (cachedToken && cachedTokenExpiresAt > now + 30_000) return cachedToken;
  const { clientId, clientSecret } = envCreds();
  if (!clientId || !clientSecret) {
    const err = new Error("Missing WCL_CLIENT_ID or WCL_CLIENT_SECRET");
    err.code = "WCL_CREDS_MISSING";
    throw err;
  }
  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch(FOREVER_WCL_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.access_token) {
    const err = new Error(`Forever WCL token failed (${res.status})`);
    err.code = "WCL_TOKEN_FAILED";
    throw err;
  }
  cachedToken = String(json.access_token);
  cachedTokenExpiresAt = now + Number(json.expires_in || 3600) * 1000;
  return cachedToken;
}

export async function queryForeverWcl(query, variables = {}) {
  const token = await getForeverWclAccessToken();
  const res = await fetch(FOREVER_WCL_GRAPHQL_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: text.slice(0, 240) };
  }
  if (!res.ok) {
    const message = String(json?.error || json?.errors?.[0]?.message || text.slice(0, 240) || `HTTP ${res.status}`);
    const err = new Error(message);
    err.code = /opted into the new API rate limits/i.test(message)
      ? "WCL_FOREVER_OPT_IN"
      : res.status === 429 || /too many requests/i.test(message)
        ? "WCL_RATE_LIMIT"
        : "WCL_HTTP";
    err.status = res.status;
    throw err;
  }
  if (Array.isArray(json?.errors) && json.errors.length) {
    const message = String(json.errors[0]?.message || "Forever WCL GraphQL error");
    const err = new Error(message);
    err.code = /too many requests/i.test(message) ? "WCL_RATE_LIMIT" : "WCL_GRAPHQL";
    throw err;
  }
  return json?.data || {};
}

const GUILD_SNAPSHOT_QUERY = `
query ForeverBulwark($name: String!, $serverSlug: String!, $serverRegion: String!) {
  guildData {
    guild(name: $name, serverSlug: $serverSlug, serverRegion: $serverRegion) {
      id
      name
      attendance(limit: 10) {
        data {
          code
          startTime
          zone { id name }
          players { name presence }
        }
      }
    }
  }
  reportData {
    reports(guildName: $name, guildServerSlug: $serverSlug, guildServerRegion: $serverRegion, limit: 12) {
      total
      data {
        code
        title
        startTime
        endTime
        zone { id name }
      }
    }
  }
}
`;

function parseMaybeJson(value) {
  if (value == null) return null;
  if (typeof value === "object") return value;
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function rankingPercentile(entry) {
  if (!entry || typeof entry !== "object") return null;
  for (const value of [entry.rankPercent, entry.percentile, entry.rank?.percentile, entry.rank?.rankPercent]) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function rankingName(entry) {
  const direct = String(entry?.name || "").trim();
  if (direct) return direct;
  return String(entry?.character?.name || "").trim();
}

function rankingClassName(entry) {
  return String(entry?.class || entry?.type || entry?.character?.class || "").trim();
}

export const FOREVER_RAID_BRACKETS = Object.freeze([
  { id: "ten", label: "10-man" },
  { id: "twenty", label: "20-man" },
  { id: "onyxia", label: "Onyxia" },
]);

export function foreverRaidBracket({ zoneName = "", title = "", raidSize = 0, uniqueRaiders = 0 } = {}) {
  const text = `${zoneName} ${title}`.toLowerCase();
  if (text.includes("onyxia")) return "onyxia";
  const size = Number(raidSize) || 0;
  if (size > 0) return size <= 12 ? "ten" : "twenty";
  if (/barrow|deeps/.test(text)) return "ten";
  if (/hyjal/.test(text)) return "twenty";
  const logged = Number(uniqueRaiders) || 0;
  if (logged > 0 && logged <= 12) return "ten";
  if (logged > 12) return "twenty";
  return "";
}

function isForeverRaidSummary(row) {
  if (!row || row.error) return false;
  if (row.bracket) return true;
  return (Number(row.bossKills) || 0) > 0 || (Number(row.uniqueRaiders) || 0) > 0 || (Number(row.raidSize) || 0) > 0;
}

function emptyBracketFacts(id, label) {
  return {
    id,
    label,
    reportCount: 0,
    bossKillCount: 0,
    uniqueRaiderCount: 0,
    deathTotal: 0,
    bestParse: null,
    mostDeaths: null,
    latestKill: null,
    fastestKill: null,
    playerParses: [],
    reports: [],
  };
}

function walkRankingCharacters(node, visit) {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const row of node) walkRankingCharacters(row, visit);
    return;
  }
  if (typeof node !== "object") return;
  if (rankingName(node) && (rankingPercentile(node) != null || node.amount != null || node.total != null)) {
    visit(node);
  }
  for (const value of Object.values(node)) {
    if (value && typeof value === "object") walkRankingCharacters(value, visit);
  }
}

function deathCountFromEntry(entry) {
  const candidates = [entry?.deaths, entry?.total, entry?.count, entry?.value];
  for (const value of candidates) {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return 0;
}

const REPORT_FIGHTS_QUERY = `
query ForeverReportFights($code: String!) {
  reportData {
    report(code: $code) {
      code
      title
      startTime
      endTime
      zone { id name }
      fights {
        id
        name
        encounterID
        kill
        size
        startTime
        endTime
      }
    }
  }
}
`;

const REPORT_TABLES_QUERY = `
query ForeverReportTables($code: String!, $fightIds: [Int!]) {
  reportData {
    report(code: $code) {
      dpsRankings: rankings(fightIDs: $fightIds, playerMetric: dps)
      hpsRankings: rankings(fightIDs: $fightIds, playerMetric: hps)
      deaths: table(dataType: Deaths, fightIDs: $fightIds)
    }
  }
}
`;

function summarizeReportFacts(report) {
  const fights = Array.isArray(report?.fights) ? report.fights : [];
  const bossFights = fights.filter((fight) => Number(fight?.encounterID) > 0);
  const kills = bossFights.filter((fight) => fight?.kill);
  const wipes = bossFights.filter((fight) => fight && fight.kill === false);
  const fightById = new Map(bossFights.map((fight) => [Number(fight.id), fight]));

  let bestParse = null;
  const raiders = new Set();
  const playerBest = new Map();
  const considerPlayerParse = (entry, metric, boss) => {
    const name = rankingName(entry);
    if (name) raiders.add(name);
    const amount = Number(entry.amount ?? entry.total);
    if (Number.isFinite(amount) && amount === 0) return;
    const percentile = rankingPercentile(entry);
    if (percentile == null || !name) return;
    const value = Math.round(percentile * 10) / 10;
    const className = rankingClassName(entry);
    if (!bestParse || percentile > bestParse.value) {
      bestParse = { name, className, value, metric, boss };
    }
    const prev = playerBest.get(name);
    if (!prev || value > prev.value) {
      playerBest.set(name, { name, className: className || prev?.className || "", value, metric, boss });
    } else if (className && !prev.className) {
      prev.className = className;
    }
  };
  const considerParse = (payload, metric) => {
    const parsed = parseMaybeJson(payload);
    const fightsPayload = Array.isArray(parsed?.data) ? parsed.data : [];
    if (fightsPayload.length) {
      for (const fightRow of fightsPayload) {
        const boss = String(fightRow?.encounter?.name || fightById.get(Number(fightRow?.fightID))?.name || "");
        const roles = fightRow?.roles && typeof fightRow.roles === "object" ? fightRow.roles : {};
        for (const role of Object.values(roles)) {
          const characters = Array.isArray(role?.characters) ? role.characters : [];
          for (const entry of characters) considerPlayerParse(entry, metric, boss);
        }
      }
      return;
    }
    walkRankingCharacters(parsed, (entry) => {
      considerPlayerParse(entry, metric, String(entry.boss || ""));
    });
  };
  considerParse(report?.dpsRankings, "dps");
  considerParse(report?.hpsRankings, "hps");

  const deathTable = parseMaybeJson(report?.deaths);
  const deathEntries = Array.isArray(deathTable?.data?.entries)
    ? deathTable.data.entries
    : Array.isArray(deathTable?.entries)
      ? deathTable.entries
      : [];
  const deathsByName = new Map();
  for (const entry of deathEntries) {
    const name = rankingName(entry);
    if (!name) continue;
    raiders.add(name);
    const counted = deathCountFromEntry(entry);
    deathsByName.set(name, (deathsByName.get(name) || 0) + (counted > 0 ? counted : 1));
  }
  let mostDeaths = null;
  let deathTotal = 0;
  for (const [name, deaths] of deathsByName) {
    deathTotal += deaths;
    if (!mostDeaths || deaths > mostDeaths.deaths) mostDeaths = { name, deaths };
  }

  const fightSizes = bossFights.map((fight) => Number(fight?.size) || 0).filter((size) => size > 0);
  const raidSize = fightSizes.length ? Math.max(...fightSizes) : raiders.size;
  const bracket = foreverRaidBracket({
    zoneName: report?.zone?.name,
    title: report?.title,
    raidSize,
    uniqueRaiders: raiders.size,
  });
  const playerParses = [...playerBest.values()].sort(
    (a, b) => b.value - a.value || a.name.localeCompare(b.name)
  );

  const lastKill = [...kills].sort((a, b) => Number(b.endTime || 0) - Number(a.endTime || 0))[0] || null;
  const fastestKill = [...kills]
    .map((fight) => ({
      fight,
      durationMs: Math.max(0, Number(fight.endTime || 0) - Number(fight.startTime || 0)),
    }))
    .filter((row) => row.durationMs > 0)
    .sort((a, b) => a.durationMs - b.durationMs)[0];

  return {
    code: String(report?.code || ""),
    title: String(report?.title || ""),
    zoneName: String(report?.zone?.name || ""),
    startTime: Number(report?.startTime) || 0,
    url: report?.code ? `https://forever.warcraftlogs.com/reports/${report.code}` : FOREVER_WCL_GUILD.pageUrl,
    raidSize,
    bracket,
    bossPulls: bossFights.length,
    bossKills: kills.length,
    wipes: wipes.length,
    uniqueRaiders: raiders.size,
    raiderNames: [...raiders].sort((a, b) => a.localeCompare(b)),
    deathTotal,
    bestParse,
    playerParses,
    mostDeaths,
    lastKill: lastKill
      ? { boss: String(lastKill.name || ""), kill: true, at: Number(lastKill.endTime) || 0 }
      : null,
    fastestKill: fastestKill
      ? {
          boss: String(fastestKill.fight.name || ""),
          durationMs: fastestKill.durationMs,
        }
      : null,
    killedBosses: [...new Set(kills.map((fight) => String(fight.name || "").trim()).filter(Boolean))],
  };
}

async function fetchReportFightsBatch(list) {
  if (list.length === 1) {
    const fightData = await queryForeverWcl(REPORT_FIGHTS_QUERY, { code: list[0].code });
    return [fightData?.reportData?.report || null];
  }
  const decls = list.map((_, i) => `$c${i}: String!`).join(", ");
  const fields = list
    .map(
      (_, i) => `
    r${i}: report(code: $c${i}) {
      code
      title
      startTime
      endTime
      zone { id name }
      fights {
        id
        name
        encounterID
        kill
        size
        startTime
        endTime
      }
    }`
    )
    .join("\n");
  const variables = {};
  list.forEach((row, i) => {
    variables[`c${i}`] = row.code;
  });
  const data = await queryForeverWcl(`query ForeverReportFightsBatch(${decls}) { reportData { ${fields} } }`, variables);
  return list.map((_, i) => data?.reportData?.[`r${i}`] || null);
}

async function fetchReportTablesBatch(items) {
  if (!items.length) return {};
  if (items.length === 1) {
    const tableData = await queryForeverWcl(REPORT_TABLES_QUERY, {
      code: items[0].code,
      fightIds: items[0].fightIds,
    });
    return { [items[0].index]: tableData?.reportData?.report || {} };
  }
  const decls = items.map((_, i) => `$c${i}: String!, $f${i}: [Int!]`).join(", ");
  const fields = items
    .map(
      (item, i) => `
    r${item.index}: report(code: $c${i}) {
      dpsRankings: rankings(fightIDs: $f${i}, playerMetric: dps)
      hpsRankings: rankings(fightIDs: $f${i}, playerMetric: hps)
      deaths: table(dataType: Deaths, fightIDs: $f${i})
    }`
    )
    .join("\n");
  const variables = {};
  items.forEach((item, i) => {
    variables[`c${i}`] = item.code;
    variables[`f${i}`] = item.fightIds;
  });
  const data = await queryForeverWcl(`query ForeverReportTablesBatch(${decls}) { reportData { ${fields} } }`, variables);
  const byIndex = {};
  for (const item of items) {
    byIndex[item.index] = data?.reportData?.[`r${item.index}`] || {};
  }
  return byIndex;
}

export async function fetchForeverWclReportFacts(reports = []) {
  const list = (Array.isArray(reports) ? reports : []).filter((row) => row?.code).slice(0, 8);
  const summaries = [];
  if (!list.length) {
    return emptyReportFactsResult();
  }
  const fightReports = await fetchReportFightsBatch(list);
  const tableJobs = [];
  const prepared = [];
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    const report = fightReports[i];
    if (!report) {
      summaries[i] = {
        code: String(row.code || ""),
        title: String(row.title || ""),
        zoneName: String(row.zoneName || ""),
        startTime: Number(row.startTime) || 0,
        url: row.url || FOREVER_WCL_GUILD.pageUrl,
        error: "Report facts unavailable",
        raidSize: 0,
        bracket: foreverRaidBracket({ zoneName: row.zoneName, title: row.title }) || "",
        bossKills: 0,
        uniqueRaiders: 0,
        raiderNames: [],
        playerParses: [],
        killedBosses: [],
      };
      continue;
    }
    const fightIds = (Array.isArray(report.fights) ? report.fights : [])
      .filter((fight) => Number(fight?.encounterID) > 0)
      .map((fight) => Number(fight.id))
      .filter((id) => Number.isInteger(id) && id > 0);
    prepared.push({ i, row, report, fightIds });
    if (fightIds.length) tableJobs.push({ index: i, code: report.code || row.code, fightIds });
  }
  const tablesByIndex = await fetchReportTablesBatch(tableJobs);
  for (const item of prepared) {
    const tables = tablesByIndex[item.i] || {};
    summaries[item.i] = summarizeReportFacts({
      ...item.report,
      ...tables,
      code: item.report.code || item.row.code,
    });
  }
  const compact = summaries.filter(Boolean);

  const okSummaries = compact.filter((row) => isForeverRaidSummary(row));
  let bestParse = null;
  let mostDeaths = null;
  let latestKill = null;
  let fastestKill = null;
  const raiders = new Set();
  const killedBosses = new Set();
  const zonesCleared = new Set();
  let bossKills = 0;
  let deathTotal = 0;

  for (const row of okSummaries) {
    bossKills += Number(row.bossKills) || 0;
    deathTotal += Number(row.deathTotal) || 0;
    for (const name of row.raiderNames || []) raiders.add(name);
    for (const boss of row.killedBosses || []) killedBosses.add(boss);
    if ((row.bossKills || 0) > 0 && row.zoneName) zonesCleared.add(row.zoneName);
    if (row.bestParse && (!bestParse || row.bestParse.value > bestParse.value)) {
      bestParse = { ...row.bestParse, reportTitle: row.title, reportUrl: row.url };
    }
    if (row.mostDeaths && (!mostDeaths || row.mostDeaths.deaths > mostDeaths.deaths)) {
      mostDeaths = { ...row.mostDeaths, reportTitle: row.title, reportUrl: row.url };
    }
    if (row.lastKill && (!latestKill || Number(row.startTime) > Number(latestKill.reportStartTime || 0))) {
      latestKill = {
        ...row.lastKill,
        zoneName: row.zoneName,
        reportTitle: row.title,
        reportUrl: row.url,
        reportStartTime: row.startTime,
      };
    }
    if (row.fastestKill && (!fastestKill || row.fastestKill.durationMs < fastestKill.durationMs)) {
      fastestKill = { ...row.fastestKill, reportTitle: row.title, reportUrl: row.url };
    }
  }

  return {
    reports: compact,
    facts: {
      reportCount: okSummaries.length,
      raidNightCount: okSummaries.length,
      bossKillCount: bossKills,
      uniqueRaiderCount: raiders.size,
      deathTotal,
      zonesCleared: [...zonesCleared],
      bossesKilled: [...killedBosses],
      bestParse,
      mostDeaths,
      latestKill,
      fastestKill,
      brackets: buildBracketFacts(okSummaries),
    },
    metrics: {
      raidReportCount: okSummaries.length,
      raidNightCount: okSummaries.length,
      raidBossKillCount: bossKills,
      raidUniqueRaiderCount: raiders.size,
      raidBestParse: bestParse ? Math.floor(bestParse.value) : 0,
      raidZonesCleared: zonesCleared.size,
    },
  };
}

function buildBracketFacts(summaries) {
  const brackets = Object.fromEntries(
    FOREVER_RAID_BRACKETS.map((row) => [row.id, emptyBracketFacts(row.id, row.label)])
  );
  const raidersByBracket = Object.fromEntries(FOREVER_RAID_BRACKETS.map((row) => [row.id, new Set()]));
  const parsesByBracket = Object.fromEntries(FOREVER_RAID_BRACKETS.map((row) => [row.id, new Map()]));

  for (const row of Array.isArray(summaries) ? summaries : []) {
    const id = FOREVER_RAID_BRACKETS.some((bracket) => bracket.id === row?.bracket) ? row.bracket : "";
    if (!id) continue;
    const bucket = brackets[id];
    bucket.reportCount += 1;
    bucket.bossKillCount += Number(row.bossKills) || 0;
    bucket.deathTotal += Number(row.deathTotal) || 0;
    bucket.reports.push({
      title: row.title,
      zoneName: row.zoneName,
      startTime: row.startTime,
      url: row.url,
      raidSize: row.raidSize || 0,
      bossKills: row.bossKills || 0,
    });
    for (const name of row.raiderNames || []) raidersByBracket[id].add(name);
    if (row.bestParse && (!bucket.bestParse || row.bestParse.value > bucket.bestParse.value)) {
      bucket.bestParse = { ...row.bestParse, reportTitle: row.title, reportUrl: row.url };
    }
    if (row.mostDeaths && (!bucket.mostDeaths || row.mostDeaths.deaths > bucket.mostDeaths.deaths)) {
      bucket.mostDeaths = { ...row.mostDeaths, reportTitle: row.title, reportUrl: row.url };
    }
    if (row.lastKill && (!bucket.latestKill || Number(row.startTime) > Number(bucket.latestKill.reportStartTime || 0))) {
      bucket.latestKill = {
        ...row.lastKill,
        zoneName: row.zoneName,
        reportTitle: row.title,
        reportUrl: row.url,
        reportStartTime: row.startTime,
      };
    }
    if (row.fastestKill && (!bucket.fastestKill || row.fastestKill.durationMs < bucket.fastestKill.durationMs)) {
      bucket.fastestKill = { ...row.fastestKill, reportTitle: row.title, reportUrl: row.url };
    }
    for (const parse of row.playerParses || []) {
      const prev = parsesByBracket[id].get(parse.name);
      if (!prev || parse.value > prev.value) {
        parsesByBracket[id].set(parse.name, {
          ...parse,
          reportTitle: row.title,
          reportUrl: row.url,
        });
      } else if (parse.className && !prev.className) {
        prev.className = parse.className;
      }
    }
  }

  for (const bracket of FOREVER_RAID_BRACKETS) {
    const bucket = brackets[bracket.id];
    bucket.uniqueRaiderCount = raidersByBracket[bracket.id].size;
    bucket.playerParses = [...parsesByBracket[bracket.id].values()].sort(
      (a, b) => b.value - a.value || a.name.localeCompare(b.name)
    );
    bucket.reports.sort((a, b) => Number(b.startTime || 0) - Number(a.startTime || 0));
  }
  return brackets;
}

function emptyReportFactsResult() {
  return {
    reports: [],
    facts: {
      reportCount: 0,
      raidNightCount: 0,
      bossKillCount: 0,
      uniqueRaiderCount: 0,
      deathTotal: 0,
      zonesCleared: [],
      bossesKilled: [],
      bestParse: null,
      mostDeaths: null,
      latestKill: null,
      fastestKill: null,
      brackets: buildBracketFacts([]),
    },
    metrics: {
      raidReportCount: 0,
      raidNightCount: 0,
      raidBossKillCount: 0,
      raidUniqueRaiderCount: 0,
      raidBestParse: 0,
      raidZonesCleared: 0,
    },
  };
}

function failedGuildSnapshot(error) {
  return {
    ok: false,
    needsOptIn: error?.code === "WCL_FOREVER_OPT_IN",
    error: error?.message || "Forever Warcraft Logs unavailable",
    guildId: null,
    guildName: FOREVER_WCL_GUILD.name,
    pageUrl: FOREVER_WCL_GUILD.pageUrl,
    reports: [],
    attendance: [],
    facts: null,
    metrics: {
      raidReportCount: 0,
      raidNightCount: 0,
      raidBossKillCount: 0,
      raidUniqueRaiderCount: 0,
      raidBestParse: 0,
      raidZonesCleared: 0,
    },
    reportFacts: [],
  };
}

export async function fetchForeverWclGuildSnapshot() {
  const now = Date.now();
  if (now < wclBackoffUntil) {
    if (lastGoodGuildSnapshot) return { ...lastGoodGuildSnapshot, stale: true };
    return failedGuildSnapshot({ message: "Forever Warcraft Logs is cooling down", code: "WCL_RATE_LIMIT" });
  }
  try {
    const data = await queryForeverWcl(GUILD_SNAPSHOT_QUERY, {
      name: FOREVER_WCL_GUILD.name,
      serverSlug: FOREVER_WCL_GUILD.serverSlug,
      serverRegion: FOREVER_WCL_GUILD.serverRegion,
    });
    const guild = data?.guildData?.guild || null;
    const reports = Array.isArray(data?.reportData?.reports?.data) ? data.reportData.reports.data : [];
    const mappedReports = reports.map((row) => ({
      code: String(row.code || ""),
      title: String(row.title || ""),
      startTime: Number(row.startTime) || 0,
      endTime: Number(row.endTime) || 0,
      zoneName: String(row.zone?.name || ""),
      url: row.code ? `https://forever.warcraftlogs.com/reports/${row.code}` : FOREVER_WCL_GUILD.pageUrl,
    }));
    const detail = await fetchForeverWclReportFacts(mappedReports);
    const snapshot = {
      ok: true,
      needsOptIn: false,
      guildId: guild?.id || null,
      guildName: guild?.name || FOREVER_WCL_GUILD.name,
      pageUrl: FOREVER_WCL_GUILD.pageUrl,
      reports: mappedReports,
      attendance: Array.isArray(guild?.attendance?.data)
        ? guild.attendance.data.map((row) => ({
            code: String(row.code || ""),
            startTime: Number(row.startTime) || 0,
            zoneName: String(row.zone?.name || ""),
            players: Array.isArray(row.players)
              ? row.players.map((p) => ({
                  name: String(p.name || ""),
                  presence: Number(p.presence) || 0,
                }))
              : [],
          }))
        : [],
      facts: detail.facts,
      metrics: detail.metrics,
      reportFacts: detail.reports,
    };
    if ((snapshot.facts?.reportCount || 0) > 0 || (snapshot.reports || []).length) {
      lastGoodGuildSnapshot = snapshot;
      wclBackoffUntil = 0;
    }
    return snapshot;
  } catch (error) {
    if (isWclRateLimitError(error)) {
      wclBackoffUntil = Date.now() + WCL_RATE_LIMIT_BACKOFF_MS;
    }
    if (lastGoodGuildSnapshot) return { ...lastGoodGuildSnapshot, stale: true };
    return failedGuildSnapshot(error);
  }
}
