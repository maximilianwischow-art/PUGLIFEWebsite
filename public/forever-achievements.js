(() => {
  const LOGIN_HREF = "/auth/discord/login?next=/achievements";
  const ME_URL = "/api/wow-forever/achievements/me";
  const GUILD_URL = "/api/wow-forever/achievements/guild";
  const GUILD_PROGRESS_URL = "/api/wow-forever/guild-progress";
  const TIERS_HASH = "#guild-challenges";
  const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
  const FRAME_ICON = (id) => `/images/wow-forever/frame-${encodeURIComponent(id || "initiate")}.png`;

  const el = {
    guest: document.getElementById("faGuest"),
    mine: document.getElementById("faMine"),
    mineStatus: document.getElementById("faMineStatus"),
    frameSummary: document.getElementById("faFrameSummary"),
    badgeGrid: document.getElementById("faBadgeGrid"),
    guild: document.getElementById("faGuild"),
    guildStatus: document.getElementById("faGuildStatus"),
    raid: document.getElementById("faRaid"),
    raidStatus: document.getElementById("faRaidStatus"),
    tiers: document.getElementById("faTiers"),
    tiersStatus: document.getElementById("faTiersStatus"),
  };

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeIcon(value) {
    const src = String(value || "").trim();
    return src.startsWith("/") && !src.startsWith("//") ? src : "";
  }

  function wowIconHtml(icon, size, state, px) {
    const src = safeIcon(icon);
    const custom = src.startsWith("/images/forever-badges/") ? "is-custom-badge" : "";
    const cls = ["plb-wow-icon", `plb-wow-icon--${size}`, state, custom, src ? "" : "is-missing"]
      .filter(Boolean)
      .join(" ");
    const img = src
      ? `<img src="${escapeHtml(src)}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async" />`
      : "";
    return `<span class="${cls}" aria-hidden="true">${img}</span>`;
  }

  // Inline onerror handlers are blocked by the CSP; image errors don't bubble, so listen in the capture phase.
  function onImageError(event) {
    const img = event.target;
    if (!img || img.tagName !== "IMG") return;
    const icon = img.closest(".plb-wow-icon");
    const crest = img.closest(".fa-tier-crest");
    if (!icon && !crest) return;
    img.hidden = true;
    (icon || crest).classList.add("is-missing");
  }

  [el.badgeGrid, el.tiers].forEach((node) => node?.addEventListener("error", onImageError, true));

  function setStatus(node, message) {
    if (!node) return;
    node.textContent = message || "";
  }

  function showGuest() {
    if (el.guest) el.guest.hidden = false;
    if (el.mine) el.mine.hidden = true;
    setStatus(el.mineStatus, "");
  }

  function showMine() {
    if (el.guest) el.guest.hidden = true;
    if (el.mine) el.mine.hidden = false;
  }

  function normalizeFrame(payload) {
    const nested = payload?.frame && typeof payload.frame === "object" ? payload.frame : null;
    const count = Number(
      nested?.achievementCount ?? payload?.achievementCount ?? payload?.earnedCount ?? 0
    );
    const frameTier = Number(nested?.frameTier ?? payload?.frameTier ?? 0) || 0;
    const frameId = String(nested?.frameId ?? payload?.frameId ?? "initiate").trim() || "initiate";
    const frameLabel = String(nested?.frameLabel ?? payload?.frameLabel ?? "").trim();
    return {
      achievementCount: Number.isFinite(count) ? Math.max(0, count) : 0,
      frameTier,
      frameId,
      frameLabel: frameLabel || frameId,
    };
  }

  function normalizeBadges(payload) {
    const list = Array.isArray(payload?.badges)
      ? payload.badges
      : Array.isArray(payload?.catalog)
        ? payload.catalog
        : [];
    return list
      .map((b, index) => {
        if (!b || typeof b !== "object") return null;
        const id = String(b.id || "").trim();
        if (!id) return null;
        return {
          id,
          name: String(b.name || id),
          description: String(b.description || b.defaultDescription || ""),
          icon: String(b.icon || b.iconUrl || FRAME_ICON("initiate")),
          earned: Boolean(b.earned),
          sortOrder: Number(b.sortOrder) || index + 1,
          evidence: b.evidence != null ? String(b.evidence) : "",
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  function normalizeGuildMembers(payload) {
    const list = Array.isArray(payload?.members)
      ? payload.members
      : Array.isArray(payload?.players)
        ? payload.players
        : Array.isArray(payload?.rows)
          ? payload.rows
          : [];
    return list
      .map((row) => {
        if (!row || typeof row !== "object") return null;
        const frame = normalizeFrame(row);
        const displayName = String(
          row.displayName || row.discordDisplayName || row.globalName || row.username || ""
        ).trim();
        const characterName = String(row.characterName || row.mainCharacterName || "").trim();
        if (!displayName && !characterName) return null;
        return {
          discordUserId: String(row.discordUserId || row.userId || row.discordId || "").trim(),
          displayName: displayName || characterName,
          characterName,
          className: String(row.className || "").trim(),
          avatarUrl: String(row.avatarUrl || "").trim(),
          achievementCount: frame.achievementCount,
          frameTier: frame.frameTier,
          frameId: frame.frameId,
          frameLabel: frame.frameLabel,
        };
      })
      .filter(Boolean)
      .sort(
        (a, b) =>
          b.achievementCount - a.achievementCount ||
          (a.characterName || a.displayName).localeCompare(b.characterName || b.displayName, undefined, {
            sensitivity: "base",
          })
      );
  }

  function renderFrameSummary(frame) {
    if (!el.frameSummary) return;
    const count = frame.achievementCount;
    const label = frame.frameLabel || "Initiate";
    el.frameSummary.innerHTML = `
      <span class="fa-frame-chip is-tier-${escapeHtml(String(frame.frameTier || 1))}">
        <img src="${escapeHtml(FRAME_ICON(frame.frameId))}" alt="" width="36" height="36" decoding="async" />
        ${escapeHtml(label)}
      </span>
      <p class="fa-frame-count">${count} Forever achievement${count === 1 ? "" : "s"}</p>
    `;
  }

  function renderBadges(badges) {
    if (!el.badgeGrid) return;
    if (!badges.length) {
      el.badgeGrid.innerHTML = `<p class="fa-empty">No Forever badges in the catalog yet.</p>`;
      return;
    }
    el.badgeGrid.innerHTML = badges
      .map((b) => {
        const state = b.earned ? "is-earned" : "is-locked";
        const tip = b.evidence ? `${b.description} — ${b.evidence}` : b.description;
        return `
          <div class="fa-badge ${state}" role="listitem" data-badge-id="${escapeHtml(b.id)}" title="${escapeHtml(tip || b.name)}">
            ${wowIconHtml(b.icon, "lg", state, 52)}
            <span class="fa-badge-name">${escapeHtml(b.name)}</span>
            ${b.description ? `<p class="fa-badge-desc">${escapeHtml(b.description)}</p>` : ""}
          </div>
        `;
      })
      .join("");
  }

  function renderGuildBoard(members) {
    if (!el.guild) return;
    if (!members.length) {
      el.guild.innerHTML = `<p class="fa-empty">No Discord-linked guild members with Forever progress yet.</p>`;
      return;
    }
    const rows = members
      .map((m, index) => {
        const avatar = m.avatarUrl
          ? `<img class="fa-guild-avatar" src="${escapeHtml(m.avatarUrl)}" alt="" width="28" height="28" loading="lazy" decoding="async" />`
          : `<span class="fa-guild-avatar is-empty" aria-hidden="true"></span>`;
        const mainName = m.characterName || m.displayName;
        const classSlug = String(m.className || "")
          .trim()
          .toLowerCase()
          .replace(/[^a-z]/g, "");
        return `
          <tr>
            <td class="fa-guild-rank">${index + 1}</td>
            <td>
              <span class="fa-guild-member">
                ${avatar}
                <span class="fa-guild-name${classSlug ? ` class-${classSlug}` : ""}">${escapeHtml(mainName)}</span>
              </span>
            </td>
            <td class="fa-guild-count">${m.achievementCount}</td>
            <td>
              <span class="fa-guild-frame" title="${escapeHtml(m.frameLabel)}">
                <img src="${escapeHtml(FRAME_ICON(m.frameId))}" alt="" width="40" height="40" loading="lazy" decoding="async" />
                <span class="fa-guild-frame-label">${escapeHtml(m.frameLabel)}</span>
              </span>
            </td>
          </tr>
        `;
      })
      .join("");

    el.guild.innerHTML = `
      <div class="fa-guild-table-wrap">
        <table class="fa-guild-table">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Member</th>
              <th scope="col"><span class="fa-guild-count-full">Achievements</span><span class="fa-guild-count-short">Badges</span></th>
              <th scope="col">Frame</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  function formatDate(value) {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }

  function formatNumber(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString() : "0";
  }

  function safeCrest(value) {
    const src = String(value || "").trim();
    return src.startsWith("/") && !src.startsWith("//") ? src : FRAME_ICON("initiate");
  }

  function normalizeTiers(payload) {
    const list = Array.isArray(payload?.tiers) ? payload.tiers : [];
    return list
      .map((t, i) => {
        if (!t || typeof t !== "object") return null;
        const index = Number(t.index);
        const challenges = (Array.isArray(t.challenges) ? t.challenges : [])
          .filter((c) => c && typeof c === "object")
          .map((c) => {
            const target = Math.max(0, Number(c.target) || 0);
            const rawCurrent = Math.max(0, Number(c.current) || 0);
            const done = Boolean(c.done) || (target > 0 && rawCurrent >= target);
            const current = done ? Math.max(rawCurrent, target) : rawCurrent;
            return {
              id: String(c.id || ""),
              label: String(c.label || c.id || "Challenge"),
              description: String(c.description || ""),
              action: String(c.action || ""),
              icon: safeIcon(c.icon),
              current,
              target,
              done,
              completedAt: c.completedAt || null,
            };
          });
        return {
          index: Number.isFinite(index) ? index : i,
          id: String(t.id || ""),
          name: String(t.name || `Phase ${i + 1}`),
          motto: String(t.motto || ""),
          crest: safeCrest(t.crest),
          unlocked: Boolean(t.unlocked),
          unlockedAt: t.unlockedAt || null,
          tease: Boolean(t.tease),
          teaseBlurb: String(t.teaseBlurb || ""),
          challenges,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.index - b.index);
  }

  function renderChallenge(c, tierLocked) {
    const pct = c.target > 0 ? Math.min(100, Math.round((c.current / c.target) * 100)) : c.done ? 100 : 0;
    const valueNow = c.target > 0 ? Math.min(c.current, c.target) : c.current;
    const doneDate = formatDate(c.completedAt);
    const doneLine = c.done
      ? `<span class="fa-ch-done"><span class="fa-ch-check" aria-hidden="true">✓</span>Completed${doneDate ? ` ${escapeHtml(doneDate)}` : ""}</span>`
      : "";
    return `
      <li class="fa-ch${c.done ? " is-done" : ""}">
        ${wowIconHtml(c.icon, "md", c.done ? "is-earned" : tierLocked ? "is-locked" : "", 40)}
        <div class="fa-ch-main">
          <div class="fa-ch-head">
            <span class="fa-ch-label">${escapeHtml(c.label)}</span>
            <span class="fa-ch-count">${formatNumber(c.current)} / ${formatNumber(c.target)}</span>
          </div>
          ${c.action ? `<p class="fa-ch-action">${escapeHtml(c.action)}</p>` : ""}
          ${c.description ? `<p class="fa-ch-desc">${escapeHtml(c.description)}</p>` : ""}
          <div class="fa-ch-bar" role="progressbar" aria-label="${escapeHtml(c.label)}"
            aria-valuemin="0" aria-valuemax="${escapeHtml(String(c.target))}" aria-valuenow="${escapeHtml(String(valueNow))}">
            <span class="fa-ch-fill" data-pct="${escapeHtml(String(pct))}"></span>
          </div>
          ${doneLine}
        </div>
      </li>
    `;
  }

  function renderTiers(tiers, nextRef) {
    if (!el.tiers) return;
    if (!tiers.length) {
      el.tiers.innerHTML = `<p class="fa-empty">Guild challenges are unavailable right now.</p>`;
      return;
    }
    const nextTier =
      tiers.find((t) => nextRef && !t.unlocked && ((nextRef.id && t.id === nextRef.id) || t.index === Number(nextRef.index))) ||
      tiers.find((t) => !t.unlocked) ||
      null;

    const rows = tiers
      .map((t, i) => {
        const numeral = ROMAN[i] || String(i + 1);
        const doneCount = t.challenges.filter((c) => c.done).length;
        const total = t.challenges.length;
        let state;
        let pill;
        if (t.unlocked) {
          state = "is-unlocked";
          const date = formatDate(t.unlockedAt);
          pill = `Unlocked${date ? ` ${escapeHtml(date)}` : ""}`;
        } else if (t.tease) {
          state = "is-locked is-tease";
          pill = "Coming later";
        } else if (t === nextTier || (!t.unlocked && total && doneCount < total)) {
          state = "is-next";
          pill = `In progress · ${doneCount} of ${total}`;
        } else {
          state = "is-locked";
          pill = "Locked";
        }
        const list = t.tease
          ? `<p class="fa-tease-blurb">${escapeHtml(t.teaseBlurb || "Unlocks when Forever raid and PvP tracking go live.")}</p>`
          : total
            ? `<ul class="fa-ch-list">${t.challenges.map((c) => renderChallenge(c, state.includes("is-locked"))).join("")}</ul>`
            : `<p class="fa-empty">Challenges coming soon.</p>`;
        const body = t.unlocked
          ? `<details class="fa-tier-details"><summary>Show challenges <span class="fa-tier-sum-count">${doneCount} / ${total}</span></summary>${list}</details>`
          : list;
        return `
          <li class="fa-tier ${state}" data-tier-id="${escapeHtml(t.id)}">
            <div class="fa-tier-head">
              <span class="fa-tier-crest" aria-hidden="true">
                <img src="${escapeHtml(t.crest)}" alt="" width="72" height="72" loading="lazy" decoding="async" />
                <span class="fa-tier-crest-numeral">${escapeHtml(numeral)}</span>
              </span>
              <div class="fa-tier-title">
                <h4 class="fa-tier-name"><span class="fa-tier-numeral">${escapeHtml(numeral)}</span> ${escapeHtml(t.name)}</h4>
                ${t.motto ? `<p class="fa-tier-motto">${escapeHtml(t.motto)}</p>` : ""}
              </div>
              <span class="fa-tier-pill">${pill}</span>
            </div>
            <div class="fa-tier-body">${body}</div>
          </li>
        `;
      })
      .join("");
    el.tiers.innerHTML = `<ol class="fa-tier-ladder" aria-label="Guild campaign phases">${rows}</ol>`;
    // The CSP forbids inline style attributes, so widths must be applied through the CSSOM.
    el.tiers.querySelectorAll(".fa-ch-fill[data-pct]").forEach((fill) => {
      fill.style.width = `${fill.dataset.pct}%`;
    });
  }

  function scrollToTiersIfHashed() {
    if (window.location.hash !== TIERS_HASH) return;
    const target = document.getElementById(TIERS_HASH.slice(1));
    if (target) requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
  }

  async function loadGuildTiers() {
    setStatus(el.tiersStatus, "");
    try {
      const { res, body } = await fetchJson(GUILD_PROGRESS_URL);
      if (!res.ok || !body || body.ok === false) throw new Error("unavailable");
      const tiers = normalizeTiers(body);
      if (!tiers.length) throw new Error("empty");
      renderTiers(tiers, body.tier?.next || null);
      const current = body.tier?.current;
      const max = Number(body.tier?.maxTier) || tiers.length;
      if (current && current.name) {
        const pos = tiers.findIndex((t) => t.id === current.id);
        const numeral = ROMAN[pos >= 0 ? pos : 0] || "";
        setStatus(el.tiersStatus, `Phase ${numeral} of ${ROMAN[max - 1] || max} · ${current.name}`);
      } else {
        setStatus(el.tiersStatus, "No phase unlocked yet");
      }
    } catch {
      if (el.tiers) el.tiers.innerHTML = `<p class="fa-empty">Guild campaign is unavailable right now.</p>`;
      setStatus(el.tiersStatus, "");
    }
    scrollToTiersIfHashed();
  }

  async function fetchJson(url) {
    const res = await fetch(url, { credentials: "include", headers: { Accept: "application/json" } });
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { res, body };
  }

  async function loadMine() {
    setStatus(el.mineStatus, "Loading your progress…");
    try {
      const { res, body } = await fetchJson(ME_URL);
      if (res.status === 401) {
        showGuest();
        const login = el.guest?.querySelector(".fa-login-cta");
        if (login) login.setAttribute("href", LOGIN_HREF);
        setStatus(el.mineStatus, "Login required");
        return;
      }
      if (!res.ok || body?.ok === false) {
        showMine();
        if (el.frameSummary) el.frameSummary.innerHTML = "";
        if (el.badgeGrid) {
          el.badgeGrid.innerHTML = `<p class="fa-error">${escapeHtml(body?.error || "Could not load your Forever achievements.")}</p>`;
        }
        setStatus(el.mineStatus, "");
        return;
      }

      const frame = normalizeFrame(body || {});
      const badges = normalizeBadges(body || {});
      const earned = badges.filter((b) => b.earned).length;
      const count = frame.achievementCount || earned;
      showMine();
      renderFrameSummary({ ...frame, achievementCount: count });
      renderBadges(badges);
      setStatus(el.mineStatus, `${earned} / ${badges.length || earned} earned`);
    } catch {
      showMine();
      if (el.frameSummary) el.frameSummary.innerHTML = "";
      if (el.badgeGrid) {
        el.badgeGrid.innerHTML = `<p class="fa-error">Could not load your Forever achievements.</p>`;
      }
      setStatus(el.mineStatus, "");
    }
  }

  async function loadGuild() {
    setStatus(el.guildStatus, "Loading guild board…");
    try {
      const { res, body } = await fetchJson(GUILD_URL);
      if (!res.ok || body?.ok === false) {
        if (el.guild) {
          el.guild.innerHTML = `<p class="fa-error">${escapeHtml(body?.error || "Could not load the guild progress board.")}</p>`;
        }
        setStatus(el.guildStatus, "");
        return;
      }
      const members = normalizeGuildMembers(body || {});
      renderGuildBoard(members);
      setStatus(
        el.guildStatus,
        members.length
          ? `${members.length} linked member${members.length === 1 ? "" : "s"}`
          : "No linked members yet"
      );
    } catch {
      if (el.guild) {
        el.guild.innerHTML = `<p class="fa-error">Could not load the guild progress board.</p>`;
      }
      setStatus(el.guildStatus, "");
    }
  }

  const RAID_BRACKETS = [
    { id: "ten", label: "10-man" },
    { id: "twenty", label: "20-man" },
    { id: "onyxia", label: "Onyxia" },
  ];

  function classSlug(className) {
    return String(className || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z]/g, "");
  }

  function parseTier(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return "0";
    if (n >= 100) return "100";
    if (n >= 99) return "99";
    if (n >= 95) return "95";
    if (n >= 75) return "75";
    if (n >= 50) return "50";
    if (n >= 25) return "25";
    return "0";
  }

  function bracketFactLines(bracket) {
    const lines = [];
    if (bracket?.bestParse) {
      lines.push(
        `Highest parse · ${bracket.bestParse.name} · ${Math.round(bracket.bestParse.value)}${
          bracket.bestParse.boss ? ` on ${bracket.bestParse.boss}` : ""
        }`
      );
    }
    if (bracket?.mostDeaths && bracket.mostDeaths.deaths > 0) {
      lines.push(`Most deaths · ${bracket.mostDeaths.name} · ${bracket.mostDeaths.deaths}`);
    }
    if (bracket?.latestKill) {
      lines.push(
        `Latest kill · ${bracket.latestKill.boss || "Boss"}${
          bracket.latestKill.zoneName ? ` · ${bracket.latestKill.zoneName}` : ""
        }`
      );
    }
    if (bracket?.fastestKill) {
      const secs = Math.round((bracket.fastestKill.durationMs || 0) / 1000);
      lines.push(
        `Fastest kill · ${bracket.fastestKill.boss || "Boss"} · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`
      );
    }
    return lines;
  }

  function renderRaidBrackets(facts) {
    const brackets = facts?.brackets || {};
    return `<div class="fa-raid-brackets">${RAID_BRACKETS.map((meta) => {
      const bracket = brackets[meta.id] || {};
      const parses = Array.isArray(bracket.playerParses) ? bracket.playerParses : [];
      const reports = Array.isArray(bracket.reports) ? bracket.reports : [];
      if (!bracket.reportCount) {
        return `<section class="fa-raid-bracket"><h4>${escapeHtml(meta.label)}</h4><p class="fa-raid-empty">No ${escapeHtml(
          meta.label
        )} logs yet.</p></section>`;
      }
      const factRows = bracketFactLines(bracket);
      return `<section class="fa-raid-bracket">
        <h4>${escapeHtml(meta.label)}</h4>
        <dl class="fa-raid-stats">
          <div><dt>Logs</dt><dd>${Number(bracket.reportCount) || 0}</dd></div>
          <div><dt>Boss kills</dt><dd>${Number(bracket.bossKillCount) || 0}</dd></div>
          <div><dt>Raiders logged</dt><dd>${Number(bracket.uniqueRaiderCount) || 0}</dd></div>
          <div><dt>Best parse</dt><dd>${bracket.bestParse ? Math.round(bracket.bestParse.value) : "—"}</dd></div>
        </dl>
        ${
          factRows.length
            ? `<ul class="fa-raid-facts">${factRows.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>`
            : ""
        }
        ${
          reports.length
            ? `<ul class="fa-raid-nights">${reports
                .slice(0, 6)
                .map((row) => {
                  const when = row.startTime
                    ? new Date(row.startTime).toLocaleString("en-GB", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "";
                  const href = row.url ? escapeHtml(row.url) : "";
                  const label = escapeHtml(row.title || row.zoneName || "Raid log");
                  return `<li>${
                    href
                      ? `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`
                      : `<strong>${label}</strong>`
                  } · ${escapeHtml(when)}${row.bossKills ? ` · ${Number(row.bossKills)} kills` : ""}</li>`;
                })
                .join("")}</ul>`
            : ""
        }
        ${
          parses.length
            ? `<ul class="fa-raid-parses">${parses
                .map((row) => {
                  const slug = classSlug(row.className);
                  return `<li><span><span class="${slug ? `class-${slug}` : ""}">${escapeHtml(row.name)}</span><span class="fa-raid-parse-meta">${escapeHtml(
                    row.boss || row.metric || ""
                  )}</span></span><span class="fa-raid-parse parse-${parseTier(row.value)}">${Math.round(
                    Number(row.value) || 0
                  )}</span></li>`;
                })
                .join("")}</ul>`
            : `<p class="fa-raid-empty">No parses logged for this bracket yet.</p>`
        }
      </section>`;
    }).join("")}</div>`;
  }

  async function loadRaid() {
    if (!el.raid) return;
    setStatus(el.raidStatus, "Loading raid nights…");
    try {
      const { res, body } = await fetchJson("/api/wow-forever/raid-night");
      if (!res.ok || body?.ok === false) {
        el.raid.innerHTML = `<p class="fa-error">${escapeHtml(body?.error || "Could not load raid nights.")}</p>`;
        setStatus(el.raidStatus, "");
        return;
      }
      const facts = body.wcl?.facts || null;
      const wclNote = body.wcl?.needsOptIn
        ? "Warcraft Logs Forever needs the API key opted into Use New Limits before kills and parses show here."
        : body.wcl?.ok
          ? ""
          : body.wcl?.error || "Raid log facts will refresh shortly.";
      el.raid.innerHTML = `
        ${wclNote ? `<p class="fa-raid-note is-warn">${escapeHtml(wclNote)}</p>` : ""}
        ${facts ? renderRaidBrackets(facts) : `<p class="fa-raid-empty">No Forever logs yet.</p>`}
      `;
      setStatus(el.raidStatus, facts ? `${facts.reportCount || 0} Forever logs` : "No Forever logs yet");
    } catch {
      el.raid.innerHTML = `<p class="fa-error">Could not load raid nights.</p>`;
      setStatus(el.raidStatus, "");
    }
  }

  loadGuildTiers();
  loadMine();
  loadRaid();
  loadGuild();
})();
