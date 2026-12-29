(() => {
  const state = {
    members: [],
    guild: null,
    stats: null,
    level60: [],
    fetchedAt: 0,
    loading: false,
    sortKey: "level",
    sortDir: "desc",
    search: "",
    classFilter: "",
    linkFilter: "",
  };

  const el = {
    stats: document.getElementById("glbStats"),
    status: document.getElementById("glbStatus"),
    table: document.getElementById("glbTable"),
    body: document.getElementById("glbBody"),
    search: document.getElementById("glbSearch"),
    classFilter: document.getElementById("glbClassFilter"),
    linkFilter: document.getElementById("glbLinkFilter"),
    refresh: document.getElementById("glbRefresh"),
    breakdowns: document.getElementById("glbBreakdowns"),
    breakdownLede: document.getElementById("glbBreakdownLede"),
    byClass: document.getElementById("glbByClass"),
    byRace: document.getElementById("glbByRace"),
    levelBands: document.getElementById("glbLevelBands"),
    level60Status: document.getElementById("glbLevel60Status"),
    level60Body: document.getElementById("glbLevel60Body"),
  };

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatTime(ts) {
    const n = Number(ts) || 0;
    if (!n) return "—";
    try {
      return new Date(n).toLocaleString();
    } catch {
      return "—";
    }
  }

  async function api(path) {
    const res = await fetch(path, { credentials: "include" });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload?.ok === false) {
      throw new Error(payload?.error || `Request failed (${res.status})`);
    }
    return payload;
  }

  function compareMembers(a, b) {
    const key = state.sortKey;
    const dir = state.sortDir === "asc" ? 1 : -1;
    let av = a?.[key];
    let bv = b?.[key];
    if (key === "discordLinked") {
      av = a.discordLinked ? (a.discordProfileExists ? 2 : 1) : 0;
      bv = b.discordLinked ? (b.discordProfileExists ? 2 : 1) : 0;
    }
    if (key === "profession1" || key === "profession2") {
      av = String(a?.[key]?.name || "");
      bv = String(b?.[key]?.name || "");
      if (!av && bv) return 1;
      if (av && !bv) return -1;
    }
    if (typeof av === "string" || typeof bv === "string") {
      const cmp = String(av || "").localeCompare(String(bv || ""), undefined, { sensitivity: "base" });
      if (cmp !== 0) return cmp * dir;
    } else {
      const an = Number(av);
      const bn = Number(bv);
      if (an !== bn) return (an - bn) * dir;
    }
    return String(a.characterName || "").localeCompare(String(b.characterName || ""));
  }

  function filteredMembers() {
    const q = state.search.trim().toLowerCase();
    return state.members
      .filter((m) => {
        if (state.classFilter && m.classId !== state.classFilter) return false;
        if (state.linkFilter === "linked" && !m.discordLinked) return false;
        if (state.linkFilter === "unlinked" && m.discordLinked) return false;
        if (!q) return true;
        const hay = [
          m.characterName,
          m.raceName,
          m.className,
          m.profession1?.name,
          m.profession2?.name,
          m.rankLabel,
          m.discord?.displayName,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      })
      .sort(compareMembers);
  }

  function formatLevel60When(ts) {
    const n = Number(ts) || 0;
    if (!n) return "—";
    try {
      return new Date(n).toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return formatTime(n);
    }
  }

  function gearTriggerAttrs(row, portraitUrl, level) {
    const slug = String(row?.slug || "").trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(slug)) return "";
    const portrait = String(portraitUrl || "").trim();
    return ` data-gear-slug="${escapeHtml(slug)}" data-gear-name="${escapeHtml(row.characterName || "")}" data-gear-level="${escapeHtml(level ?? "")}" data-gear-class="${escapeHtml(row.classId || "")}" data-gear-portrait="${escapeHtml(portrait)}" aria-haspopup="dialog" aria-expanded="false"`;
  }

  function characterNameMarkup({ name, classTone, href, gearAttrs }) {
    const cls = `glb-char-name${classTone}${gearAttrs ? " glb-gear-trigger" : ""}`;
    const label = escapeHtml(name);
    if (gearAttrs) return `<button type="button" class="${cls}"${gearAttrs}>${label}</button>`;
    if (href) return `<a class="${cls}" href="${escapeHtml(href)}">${label}</a>`;
    return `<span class="${cls}">${label}</span>`;
  }

  function level60CharacterCell(row) {
    const classId = String(row.classId || "").trim().toLowerCase();
    const classTone = classId ? ` class-${escapeHtml(classId)}` : "";
    const href = row.userId ? profileHref(row.userId) : "";
    const pictureUrl = String(row.pictureUrl || "").trim();
    const portrait = pictureUrl
      ? `<img class="glb-char-portrait" src="${escapeHtml(pictureUrl)}" alt="" width="32" height="32" loading="lazy" decoding="async" />`
      : "";
    const portraitWrap = portrait
      ? href
        ? `<a class="glb-char-portrait-link" href="${escapeHtml(href)}" aria-label="Open profile">${portrait}</a>`
        : portrait
      : "";
    const charName = characterNameMarkup({
      name: row.characterName,
      classTone,
      href,
      gearAttrs: gearTriggerAttrs(row, pictureUrl, row.currentLevel ?? 60),
    });
    const placeMedal =
      Number(row.place) === 1
        ? `<span class="glb-level60-medal" title="First to 60">1st</span>`
        : "";
    return `<div class="glb-char${pictureUrl ? " has-portrait" : ""}">
      ${portraitWrap}
      <div class="glb-char-text">
        <div class="glb-char-name-row">${charName}${placeMedal}</div>
      </div>
    </div>`;
  }

  function tierMark(tier) {
    if (!tier || !tier.name) return `<span class="glb-tier is-unknown">—</span>`;
    const equipped = Math.max(0, Number(tier.equipped) || 0);
    const total = Math.max(1, Number(tier.total) || 8);
    const shown = Math.min(equipped, total);
    const state = shown >= total ? "is-complete" : shown > 0 ? "is-partial" : "is-empty";
    const pips = Array.from({ length: total }, (_, index) => `<i${index < shown ? ' class="is-on"' : ""}></i>`).join("");
    const title = `${tier.name} ${shown}/${total}`;
    return `<span class="glb-tier ${state}" title="${escapeHtml(title)}"><span class="glb-tier-count">${shown}/${total}</span><span class="glb-tier-pips" aria-hidden="true">${pips}</span></span>`;
  }

  function renderLevel60() {
    closeGearPanel();
    const rows = Array.isArray(state.level60) ? state.level60 : [];
    if (el.level60Status) {
      el.level60Status.textContent = rows.length
        ? `${rows.length} at 60 recorded · first: ${formatLevel60When(rows[0]?.hitAt)}`
        : "No level 60 characters recorded yet";
    }
    if (el.level60Body) {
      if (!rows.length) {
        el.level60Body.innerHTML = `<tr><td colspan="7" class="glb-empty">No level 60 achievements yet — the race is on.</td></tr>`;
      } else {
        el.level60Body.innerHTML = rows
          .map((row) => {
            const classId = String(row.classId || "").trim().toLowerCase();
            const classTone = classId ? ` class-${escapeHtml(classId)}` : "";
            return `<tr class="glb-row${classId ? ` glb-row--${escapeHtml(classId)}` : ""}">
              <td class="glb-col-rank">${escapeHtml(row.place)}</td>
              <td>${level60CharacterCell(row)}</td>
              <td>${escapeHtml(row.raceName || "—")}</td>
              <td>
                <span class="glb-class${classTone}">
                  <span class="glb-class-swatch" aria-hidden="true"></span>
                  ${escapeHtml(row.className || "—")}
                </span>
              </td>
              <td class="glb-tier-cell">${tierMark(row.tier?.t0)}</td>
              <td class="glb-tier-cell">${tierMark(row.tier?.t05)}</td>
              <td>
                <time datetime="${escapeHtml(row.hitAt ? new Date(row.hitAt).toISOString() : "")}">${escapeHtml(formatLevel60When(row.hitAt))}</time>
              </td>
            </tr>`;
          })
          .join("");
      }
    }
  }

  function renderStats() {
    if (!el.stats) return;
    const s = state.stats || {};
    const g = state.guild || {};
    const cards = [
      { value: s.memberCount ?? "—", label: "Members" },
      { value: s.maxLevel ?? "—", label: "Top level" },
      { value: s.topLevelCount ?? state.level60.length ?? "—", label: "At level 60" },
      { value: s.avgLevel ?? "—", label: "Average level" },
      { value: s.nearCapCount ?? "—", label: "Level 50+" },
      { value: s.linkedCount ?? "—", label: "Discord linked" },
    ];
    el.stats.innerHTML = cards
      .map(
        (c) => `<div class="glb-stat"><b>${escapeHtml(c.value)}</b><span>${escapeHtml(c.label)}</span></div>`
      )
      .join("");
    if (g.name) {
      const sub = document.querySelector(".hero-sub");
      if (sub) {
        const ruleset = g.rulesetName || "Normal";
        sub.textContent = `<${g.name}> · Forever EU ${ruleset}`;
      }
    }
  }

  function renderBarList(target, rows, total, { colorByClassId = false } = {}) {
    if (!target) return;
    const guildTotal = Math.max(1, Number(total) || 0);
    if (!rows.length) {
      target.innerHTML = `<li class="glb-bar-empty">No data</li>`;
      return;
    }
    target.innerHTML = rows
      .map((row) => {
        const count = Number(row.count) || 0;
        const pct = Math.max(0, Math.min(100, Math.round((count / guildTotal) * 1000) / 10));
        const pctAttr = String(pct);
        const classId = colorByClassId ? String(row.id || "").trim().toLowerCase() : "";
        const toneClass = classId ? ` class-${escapeHtml(classId)}` : "";
        const labelClass = classId ? ` glb-bar-label${toneClass}` : " glb-bar-label";
        return `<li class="glb-bar-row${toneClass}">
          <div class="glb-bar-meta">
            <span class="${labelClass.trim()}">${escapeHtml(row.label)}</span>
            <span class="glb-bar-count">${escapeHtml(count)}</span>
          </div>
          <div class="glb-bar-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${escapeHtml(Math.round(pct))}" aria-label="${escapeHtml(row.label)}">
            <svg class="glb-bar-svg" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
              <rect class="glb-bar-bg" x="0" y="0" width="100" height="10" rx="5" ry="5"></rect>
              <rect class="glb-bar-fill" x="0" y="0" width="${escapeHtml(pctAttr)}" height="10" rx="5" ry="5"></rect>
            </svg>
          </div>
        </li>`;
      })
      .join("");
  }

  function renderBreakdowns() {
    const s = state.stats || {};
    const total = Number(s.memberCount) || state.members.length || 0;
    if (!el.breakdowns) return;
    el.breakdowns.hidden = total === 0;
    if (el.breakdownLede) {
      const bits = [];
      if (s.guildMasterName) {
        bits.push(`${s.guildMasterRankLabel || "Big Shield"}: ${s.guildMasterName}`);
      }
      if (s.officerCount != null) bits.push(`${s.officerCount} officers`);
      if (s.topLevelCount != null) bits.push(`${s.topLevelCount} at 60`);
      if (s.nearCapCount != null) bits.push(`${s.nearCapCount} at 50+`);
      el.breakdownLede.textContent = bits.join(" · ");
    }
    renderBarList(el.byClass, Array.isArray(s.byClass) ? s.byClass : [], total, { colorByClassId: true });
    renderBarList(el.byRace, Array.isArray(s.byRace) ? s.byRace : [], total);
    renderBarList(
      el.levelBands,
      (Array.isArray(s.levelBands) ? s.levelBands : []).filter((b) => Number(b.count) > 0),
      total
    );
  }

  function fillClassFilter() {
    if (!el.classFilter) return;
    const current = state.classFilter;
    const classes = [...new Map(state.members.map((m) => [m.classId, m.className])).entries()]
      .filter(([id]) => id)
      .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    el.classFilter.innerHTML =
      `<option value="">All classes</option>` +
      classes.map(([id, name]) => `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`).join("");
    el.classFilter.value = current;
  }

  function profileHref(userId) {
    const id = String(userId || "").trim();
    return id ? `/profile.html?user=${encodeURIComponent(id)}` : "";
  }

  function discordCell(member) {
    if (!member.discordLinked || !member.discord) {
      return `<div class="glb-discord">
        <div class="glb-discord-meta">
          <span class="glb-badge glb-badge--none">Not linked</span>
        </div>
      </div>`;
    }
    const d = member.discord;
    const href = profileHref(d.userId);
    const displayName = String(d.displayName || "").trim() || "—";
    const tbcMain = String(d.profileMainCharacterName || "").trim();
    const name = href
      ? `<a class="glb-discord-name" href="${escapeHtml(href)}" title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</a>`
      : `<span class="glb-discord-name" title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</span>`;
    const tbcLine = tbcMain
      ? `<span class="glb-discord-tbc" title="TBC Classic main">${escapeHtml(tbcMain)}</span>`
      : "";
    return `<div class="glb-discord">
      <div class="glb-discord-meta">
        ${name}
        ${tbcLine}
      </div>
    </div>`;
  }

  function professionCell(member, key) {
    const prof = member?.[key];
    const name = String(prof?.name || "").trim();
    if (!name) {
      const hint = Number(member?.level) > 0 && Number(member.level) < 10 ? "Professions are available from level 10" : "";
      return `<span class="glb-prof-empty"${hint ? ` title="${escapeHtml(hint)}"` : ""}>—</span>`;
    }
    const skill =
      prof.skillPoints != null && prof.maxSkillPoints != null
        ? `${prof.skillPoints}/${prof.maxSkillPoints}`
        : prof.skillPoints != null
          ? String(prof.skillPoints)
          : "";
    const title = skill ? `${name} · ${skill}` : name;
    const icon =
      window.plbProfessionIcons?.iconImg(name, { className: "glb-prof-icon", size: 28 }) ||
      `<span class="glb-prof-name">${escapeHtml(name)}</span>`;
    return `<div class="glb-prof glb-prof--icon" title="${escapeHtml(title)}">
      ${icon}
      ${skill ? `<span class="glb-prof-skill">${escapeHtml(skill)}</span>` : ""}
    </div>`;
  }

  function characterCell(member) {
    const classId = String(member.classId || "").trim().toLowerCase();
    const classTone = classId ? ` class-${escapeHtml(classId)}` : "";
    const href = member.discordLinked && member.discord?.userId ? profileHref(member.discord.userId) : "";
    const pictureUrl = String(member.discord?.pictureUrl || "").trim();
    const claimRole = member.discord?.claimRole === "main" ? "main" : member.discordLinked ? "twink" : "";
    const portrait = pictureUrl
      ? `<img class="glb-char-portrait" src="${escapeHtml(pictureUrl)}" alt="" width="32" height="32" loading="lazy" decoding="async" />`
      : "";
    const portraitWrap = portrait
      ? href
        ? `<a class="glb-char-portrait-link" href="${escapeHtml(href)}" aria-label="Open profile">${portrait}</a>`
        : portrait
      : "";
    const charName = characterNameMarkup({
      name: member.characterName,
      classTone,
      href,
      gearAttrs: gearTriggerAttrs(member, pictureUrl, member.level),
    });
    const roleTag = claimRole
      ? `<span class="glb-char-role glb-char-role--${claimRole}">${claimRole === "main" ? "Main" : "Twink"}</span>`
      : "";
    return `<div class="glb-char${pictureUrl ? " has-portrait" : ""}">
      ${portraitWrap}
      <div class="glb-char-text">
        <div class="glb-char-name-row">${charName}${roleTag}</div>
      </div>
    </div>`;
  }

  function renderTable() {
    closeGearPanel();
    if (!el.body || !el.table) return;
    const rows = filteredMembers();
    el.table.hidden = false;
    if (!rows.length) {
      el.body.innerHTML = `<tr><td colspan="10" class="glb-empty">No members match these filters.</td></tr>`;
      return;
    }
    el.body.innerHTML = rows
      .map((m, idx) => {
        const classId = String(m.classId || "").trim().toLowerCase();
        const classTone = classId ? ` class-${escapeHtml(classId)}` : "";
        return `<tr class="glb-row${classId ? ` glb-row--${escapeHtml(classId)}` : ""}">
          <td class="glb-col-rank">${idx + 1}</td>
          <td>${characterCell(m)}</td>
          <td>${escapeHtml(m.raceName || "—")}</td>
          <td>
            <span class="glb-class${classTone}">
              <span class="glb-class-swatch" aria-hidden="true"></span>
              ${escapeHtml(m.className || "—")}
            </span>
          </td>
          <td>${professionCell(m, "profession1")}</td>
          <td>${professionCell(m, "profession2")}</td>
          <td class="glb-col-level"><span class="glb-level">${escapeHtml(m.level)}</span></td>
          <td>
            <div class="glb-char">
              <span>${escapeHtml(m.rankLabel || (m.rank == null ? "—" : `Rank ${m.rank}`))}</span>
              <span class="glb-char-sub">rank ${escapeHtml(m.rank ?? "—")}</span>
            </div>
          </td>
          <td class="glb-col-level"><span class="glb-level">${escapeHtml(m.raidNights || 0)}</span></td>
          <td>${discordCell(m)}</td>
        </tr>`;
      })
      .join("");
  }

  function renderSortButtons() {
    document.querySelectorAll(".glb-sort").forEach((btn) => {
      const key = btn.getAttribute("data-sort");
      const active = key === state.sortKey;
      btn.classList.toggle("is-active", active);
      if (active) btn.setAttribute("data-dir", state.sortDir);
      else btn.removeAttribute("data-dir");
    });
  }

  function setStatus(text) {
    if (el.status) el.status.textContent = text;
  }

  function updateMemberCountStatus(cacheNote) {
    if (!state.fetchedAt) return;
    const note = cacheNote || "cached";
    const shown = filteredMembers().length;
    const total = state.members.length;
    const countLabel = shown === total ? `${total} members` : `${shown} of ${total} members`;
    setStatus(`${countLabel} · ${note} · updated ${formatTime(state.fetchedAt)}`);
  }

  async function load({ refresh = false } = {}) {
    if (state.loading) return;
    state.loading = true;
    if (el.refresh) el.refresh.disabled = true;
    setStatus(refresh ? "Refreshing from Blizzard…" : "Loading guild roster…");
    try {
      const qs = refresh ? "?refresh=1" : "";
      const payload = await api(`/api/wow-forever/guild-leaderboard${qs}`);
      state.members = Array.isArray(payload.members) ? payload.members : [];
      state.guild = payload.guild || null;
      state.stats = payload.stats || null;
      state.level60 = Array.isArray(payload.level60) ? payload.level60 : [];
      state.fetchedAt = Number(payload.fetchedAt) || Date.now();
      fillClassFilter();
      renderStats();
      renderLevel60();
      renderBreakdowns();
      renderSortButtons();
      renderTable();
      const cacheNote = payload.cacheHit ? "cached" : "live";
      updateMemberCountStatus(cacheNote);
    } catch (error) {
      setStatus(error?.message || "Failed to load guild leaderboard");
      if (el.table) el.table.hidden = true;
      if (el.breakdowns) el.breakdowns.hidden = true;
      if (el.level60Body) {
        el.level60Body.innerHTML = `<tr><td colspan="7" class="glb-empty">Could not load level 60 race.</td></tr>`;
      }
    } finally {
      state.loading = false;
      if (el.refresh) el.refresh.disabled = false;
    }
  }

  const GEAR_LEFT = ["HEAD", "NECK", "SHOULDER", "BACK", "CHEST", "SHIRT", "TABARD", "WRIST"];
  const GEAR_RIGHT = ["HANDS", "WAIST", "LEGS", "FEET", "FINGER_1", "FINGER_2", "TRINKET_1", "TRINKET_2"];
  const GEAR_BOTTOM = ["MAIN_HAND", "OFF_HAND", "RANGED", "AMMO"];
  const GEAR_SLOT_LABEL = {
    HEAD: "Head",
    NECK: "Neck",
    SHOULDER: "Shoulder",
    BACK: "Back",
    CHEST: "Chest",
    SHIRT: "Shirt",
    TABARD: "Tabard",
    WRIST: "Wrist",
    HANDS: "Hands",
    WAIST: "Waist",
    LEGS: "Legs",
    FEET: "Feet",
    FINGER_1: "Finger",
    FINGER_2: "Finger",
    TRINKET_1: "Trinket",
    TRINKET_2: "Trinket",
    MAIN_HAND: "Main Hand",
    OFF_HAND: "Off Hand",
    RANGED: "Ranged",
    AMMO: "Ammo",
  };
  const GEAR_QUALITY = {
    POOR: "q0",
    COMMON: "q1",
    UNCOMMON: "q2",
    RARE: "q3",
    EPIC: "q4",
    LEGENDARY: "q5",
    ARTIFACT: "q6",
    HEIRLOOM: "q7",
  };

  const gear = {
    panel: null,
    tip: null,
    openTimer: 0,
    closeTimer: 0,
    seq: 0,
    activeSlug: "",
    activeTrigger: null,
    items: new Map(),
    cache: new Map(),
  };

  function safeHttpsOrPath(url) {
    const value = String(url || "").trim();
    if (value.startsWith("/") && !value.startsWith("//")) return value;
    try {
      const parsed = new URL(value);
      if (parsed.protocol === "https:") return value;
    } catch {
      /* ignore */
    }
    return "";
  }

  function zamimgIcon(url) {
    const value = safeHttpsOrPath(url);
    if (!value.startsWith("https://")) return "";
    try {
      const parsed = new URL(value);
      if (parsed.hostname === "wow.zamimg.com") return value;
    } catch {
      /* ignore */
    }
    return "";
  }

  function gearProxyIcon(url) {
    const value = String(url || "").trim();
    return value.startsWith("/api/wow-forever/item-icon/") ? value : "";
  }

  function ensureGearPanel() {
    if (gear.panel) return gear.panel;
    const panel = document.createElement("div");
    panel.className = "glb-armory";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Equipped gear");
    document.body.appendChild(panel);
    panel.addEventListener("mouseenter", () => clearTimeout(gear.closeTimer));
    panel.addEventListener("mouseleave", (event) => {
      if (event.relatedTarget && gear.activeTrigger?.contains(event.relatedTarget)) return;
      scheduleGearClose();
    });
    panel.addEventListener("focusin", () => clearTimeout(gear.closeTimer));
    panel.addEventListener("focusout", (event) => {
      const next = event.relatedTarget;
      if (next && (panel.contains(next) || gear.activeTrigger?.contains(next))) return;
      scheduleGearClose();
    });
    panel.addEventListener("mouseover", (event) => {
      const slot = event.target.closest?.(".glb-gear-slot[data-slot]");
      if (!slot || !panel.contains(slot)) return;
      if (event.relatedTarget && slot.contains(event.relatedTarget)) return;
      showGearItemTip(slot);
    });
    panel.addEventListener("mouseout", (event) => {
      const slot = event.target.closest?.(".glb-gear-slot[data-slot]");
      if (!slot) return;
      if (event.relatedTarget && slot.contains(event.relatedTarget)) return;
      hideGearItemTip();
    });
    panel.addEventListener("focusin", (event) => {
      const slot = event.target.closest?.(".glb-gear-slot[data-slot]");
      if (slot) showGearItemTip(slot);
    });
    panel.addEventListener(
      "error",
      (event) => {
        const img = event.target;
        if (!img || img.tagName !== "IMG") return;
        const fallback = gearProxyIcon(img.getAttribute("data-icon-fallback"));
        if (!fallback || img.dataset.iconTried === "1") return;
        img.dataset.iconTried = "1";
        img.src = fallback;
      },
      true
    );
    gear.panel = panel;
    return panel;
  }

  function ensureGearTip() {
    if (gear.tip) return gear.tip;
    const tip = document.createElement("div");
    tip.className = "glb-armory-tip";
    tip.hidden = true;
    tip.setAttribute("role", "tooltip");
    tip.addEventListener(
      "error",
      (event) => {
        const img = event.target;
        if (!img || img.tagName !== "IMG") return;
        const fallback = gearProxyIcon(img.getAttribute("data-icon-fallback"));
        if (!fallback || img.dataset.iconTried === "1") return;
        img.dataset.iconTried = "1";
        img.src = fallback;
      },
      true
    );
    document.body.appendChild(tip);
    gear.tip = tip;
    return tip;
  }

  function placeGearFloat(node, anchorRect) {
    const pad = 12;
    node.hidden = false;
    node.style.left = "-9999px";
    node.style.top = "0px";
    const rect = node.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    let left = anchorRect.right + 12;
    let top = anchorRect.top;
    if (left + rect.width + pad > vw) left = anchorRect.left - rect.width - 12;
    if (left < pad) left = Math.max(pad, anchorRect.left);
    if (top + rect.height + pad > vh) top = Math.max(pad, vh - rect.height - pad);
    if (top < pad) top = pad;
    node.style.left = `${Math.round(left)}px`;
    node.style.top = `${Math.round(top)}px`;
  }

  function gearIconChoice(item) {
    const proxy = gearProxyIcon(item?.iconProxy);
    const zam = zamimgIcon(item?.icon);
    const fileName = zam.match(/\/([a-z0-9_-]+)\.(?:jpg|png)/i)?.[1] || "";
    if (zam && !/^\d+$/.test(fileName)) return { src: zam, fallback: proxy };
    return { src: proxy, fallback: "" };
  }

  function gearSlotMarkup(slot, item, side) {
    const label = item?.slotName || GEAR_SLOT_LABEL[slot] || slot;
    const align = side === "right" ? " is-right" : side === "bottom" ? " is-bottom" : "";
    if (!item) {
      const emptyName = side === "bottom" ? `No ${label}` : "";
      return `<span class="glb-gear-slot is-empty${align}" aria-label="${escapeHtml(label)}"><span class="glb-gear-icon"></span>${
        emptyName ? `<span class="glb-gear-name is-empty">${escapeHtml(emptyName)}</span>` : ""
      }</span>`;
    }
    const quality = GEAR_QUALITY[String(item.quality || "").toUpperCase()] || "q1";
    const bisClass = item.bis === "bis" ? " is-bis" : item.bis === "prebis" ? " is-prebis" : "";
    const bisWord = item.bis === "bis" ? "BiS" : item.bis === "prebis" ? "Pre-BiS" : "";
    const chosen = gearIconChoice(item);
    const src = chosen.src;
    const fallback = chosen.fallback;
    const img = src
      ? `<img alt="" width="36" height="36" src="${escapeHtml(src)}"${fallback ? ` data-icon-fallback="${escapeHtml(fallback)}"` : ""} />`
      : "";
    const name = `${item.name ? `${label}: ${item.name}` : label}${bisWord ? `. ${bisWord}.` : ""}`;
    const tag = bisWord
      ? `<span class="glb-gear-bis${item.bis === "prebis" ? " is-prebis" : ""}">${escapeHtml(bisWord)}</span>`
      : "";
    return `<button type="button" class="glb-gear-slot ${quality}${bisClass}${align}" data-slot="${escapeHtml(slot)}" aria-label="${escapeHtml(name)}"><span class="glb-gear-icon">${img}</span><span class="glb-gear-copy"><span class="glb-gear-name ${quality}">${escapeHtml(item.name || label)}</span>${tag}</span></button>`;
  }

  function gearWhen(ms) {
    const stamp = Number(ms);
    if (!Number.isFinite(stamp) || stamp <= 0) return "";
    try {
      return new Date(stamp).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    } catch {
      return "";
    }
  }

  function gearGainMarkup(gain) {
    const quality = GEAR_QUALITY[String(gain?.quality || "").toUpperCase()] || "q1";
    const chosen = gearIconChoice(gain);
    const src = chosen.src;
    const fallback = chosen.fallback;
    const img = src
      ? `<img alt="" width="28" height="28" src="${escapeHtml(src)}"${fallback ? ` data-icon-fallback="${escapeHtml(fallback)}"` : ""} />`
      : "";
    const slot = GEAR_SLOT_LABEL[gain?.slot] || gain?.slot || "";
    const when = gearWhen(gain?.obtainedAt);
    const meta = [slot, when].filter(Boolean).join(" · ");
    return `<li class="glb-armory-gain">${img}<span class="glb-armory-line glb-armory-gain-name ${quality}">${escapeHtml(gain?.name || "Unknown item")}</span>${
      meta ? `<span class="glb-armory-gain-meta">${escapeHtml(meta)}</span>` : ""
    }</li>`;
  }

  function gearColumn(slots, side) {
    const align = side === "right" ? " is-right" : "";
    return `<div class="glb-armory-col${align}">${slots.map((slot) => gearSlotMarkup(slot, gear.items.get(slot) || null, side)).join("")}</div>`;
  }

  function itemTipLine(text, className) {
    const value = String(text || "").trim();
    if (!value) return "";
    return `<div class="glb-armory-line${className ? ` ${className}` : ""}">${escapeHtml(value)}</div>`;
  }

  function itemTooltipHtml(item, liveSrc) {
    const quality = GEAR_QUALITY[String(item.quality || "").toUpperCase()] || "q1";
    const slotLine = [item.inventoryType, item.subclass].filter(Boolean).join(" ");
    const weapon = item.weapon || null;
    const weaponMain = [weapon?.damage, weapon?.speed].filter(Boolean).join("  ");
    const chosen = gearIconChoice(item);
    const src = liveSrc || chosen.src;
    const fallback = src && chosen.src && src !== chosen.src ? chosen.src : chosen.fallback;
    const iconHtml = src
      ? `<img class="glb-armory-tip-icon" alt="" width="36" height="36" src="${escapeHtml(src)}"${fallback ? ` data-icon-fallback="${escapeHtml(fallback)}"` : ""} />`
      : "";
    const bisLine = item.bis === "bis"
      ? itemTipLine("BiS", "is-bis")
      : item.bis === "prebis"
        ? itemTipLine("Pre-BiS", "is-prebis")
        : "";
    return `<div class="glb-armory-tip-head">${iconHtml}<div class="glb-armory-line ${quality} glb-armory-tip-name">${escapeHtml(item.name || "Unknown item")}</div></div>
      ${bisLine}
      ${itemTipLine(slotLine, "is-muted")}
      ${itemTipLine(item.armor)}
      ${itemTipLine(weaponMain)}
      ${itemTipLine(weapon?.dps, "is-muted")}
      ${(item.stats || []).map((line) => itemTipLine(line)).join("")}
      ${(item.enchants || []).map((line) => itemTipLine(line, "is-enchant")).join("")}
      ${(item.spells || []).map((line) => itemTipLine(line, "is-enchant")).join("")}
      ${itemTipLine(item.set, "is-set")}
      ${itemTipLine(item.requiredLevel, "is-muted")}
      ${itemTipLine(item.durability, "is-muted")}`;
  }

  function showGearItemTip(slotEl) {
    const item = gear.items.get(slotEl.getAttribute("data-slot") || "");
    if (!item) {
      hideGearItemTip();
      return;
    }
    const tip = ensureGearTip();
    const slotImg = slotEl.querySelector("img");
    const liveSrc = slotImg && slotImg.naturalWidth > 0 ? slotImg.currentSrc || slotImg.src : "";
    tip.innerHTML = itemTooltipHtml(item, liveSrc);
    placeGearFloat(tip, slotEl.getBoundingClientRect());
  }

  function hideGearItemTip() {
    if (gear.tip) gear.tip.hidden = true;
  }

  function renderGearPanel(trigger, mode) {
    const panel = ensureGearPanel();
    const name = trigger.getAttribute("data-gear-name") || "Character";
    const level = trigger.getAttribute("data-gear-level") || "";
    const classId = String(trigger.getAttribute("data-gear-class") || "").trim().toLowerCase();
    const portrait = safeHttpsOrPath(trigger.getAttribute("data-gear-portrait"));
    const classTone = classId ? ` class-${escapeHtml(classId)}` : "";
    const portraitHtml = portrait
      ? `<img class="glb-armory-portrait" src="${escapeHtml(portrait)}" alt="" width="72" height="72" />`
      : "";
    const specName = String(mode.payload?.spec?.name || "").trim();
    let mid = `${portraitHtml}<div class="glb-armory-name${classTone}">${escapeHtml(name)}</div>${
      level ? `<div class="glb-armory-level">Level ${escapeHtml(level)}</div>` : ""
    }${specName ? `<div class="glb-armory-spec">${escapeHtml(specName)}</div>` : ""}`;
    if (mode.status === "loading") {
      mid += `<p class="glb-armory-note">Loading gear…</p>`;
      gear.items = new Map();
    } else if (mode.status === "error") {
      mid += `<p class="glb-armory-note">Couldn't load gear.</p>`;
      gear.items = new Map();
    } else if (!mode.payload?.available) {
      const reason = mode.payload?.reason === "level"
        ? "Gear isn't available until level 10."
        : "Gear isn't available for this character.";
      mid += `<p class="glb-armory-note">${escapeHtml(reason)}</p>`;
      gear.items = new Map();
    } else {
      gear.items = new Map((mode.payload.items || []).map((item) => [item.slot, item]));
      const sets = Array.isArray(mode.payload.sets) ? mode.payload.sets.filter(Boolean).slice(0, 3) : [];
      if (sets.length) {
        mid += `<ul class="glb-armory-sets">${sets.map((set) => `<li>${escapeHtml(set)}</li>`).join("")}</ul>`;
      }
    }
    const showDoll = mode.status === "ready" && mode.payload?.available;
    const recent = showDoll && Array.isArray(mode.payload?.recent) ? mode.payload.recent.slice(0, 5) : [];
    const gains = showDoll
      ? `<div class="glb-armory-gains"><div class="glb-armory-gains-title">Latest gear</div>${
          recent.length
            ? `<ul class="glb-armory-gains-list">${recent.map(gearGainMarkup).join("")}</ul>`
            : `<p class="glb-armory-note">No new pieces since tracking started.</p>`
        }</div>`
      : "";
    const bottomSlots = GEAR_BOTTOM.filter((slot) => slot !== "AMMO" || gear.items.has(slot));
    panel.innerHTML = `<div class="glb-armory-grid">
      ${showDoll ? gearColumn(GEAR_LEFT, "left") : ""}
      <div class="glb-armory-mid">${mid}</div>
      ${showDoll ? gearColumn(GEAR_RIGHT, "right") : ""}
      ${showDoll ? `<div class="glb-armory-bottom">${bottomSlots.map((slot) => gearSlotMarkup(slot, gear.items.get(slot) || null, "bottom")).join("")}</div>` : ""}
    </div>${gains}`;
    hideGearItemTip();
  }

  function closeGearPanel() {
    clearTimeout(gear.openTimer);
    clearTimeout(gear.closeTimer);
    gear.seq += 1;
    gear.activeSlug = "";
    if (gear.activeTrigger) gear.activeTrigger.setAttribute("aria-expanded", "false");
    gear.activeTrigger = null;
    gear.items = new Map();
    hideGearItemTip();
    if (gear.panel) gear.panel.hidden = true;
  }

  function scheduleGearClose() {
    clearTimeout(gear.openTimer);
    clearTimeout(gear.closeTimer);
    gear.closeTimer = setTimeout(closeGearPanel, 140);
  }

  async function loadGear(slug) {
    if (gear.cache.has(slug)) return gear.cache.get(slug);
    const payload = await api(`/api/wow-forever/character/${encodeURIComponent(slug)}/equipment`);
    gear.cache.set(slug, payload);
    return payload;
  }

  async function openGear(trigger) {
    const slug = String(trigger.getAttribute("data-gear-slug") || "").trim().toLowerCase();
    if (!slug) return;
    clearTimeout(gear.closeTimer);
    if (gear.activeTrigger && gear.activeTrigger !== trigger) {
      gear.activeTrigger.setAttribute("aria-expanded", "false");
    }
    gear.activeTrigger = trigger;
    gear.activeSlug = slug;
    trigger.setAttribute("aria-expanded", "true");
    const seq = ++gear.seq;
    renderGearPanel(trigger, { status: "loading" });
    placeGearFloat(ensureGearPanel(), trigger.getBoundingClientRect());
    try {
      const payload = await loadGear(slug);
      if (seq !== gear.seq || gear.activeSlug !== slug) return;
      renderGearPanel(trigger, { status: "ready", payload });
      placeGearFloat(ensureGearPanel(), trigger.getBoundingClientRect());
    } catch {
      if (seq !== gear.seq || gear.activeSlug !== slug) return;
      renderGearPanel(trigger, { status: "error" });
      placeGearFloat(ensureGearPanel(), trigger.getBoundingClientRect());
    }
  }

  function scheduleGearOpen(trigger) {
    const slug = String(trigger.getAttribute("data-gear-slug") || "").trim().toLowerCase();
    if (!slug) return;
    if (gear.activeSlug === slug && gear.panel && !gear.panel.hidden) {
      clearTimeout(gear.closeTimer);
      gear.activeTrigger = trigger;
      return;
    }
    clearTimeout(gear.openTimer);
    gear.openTimer = setTimeout(() => openGear(trigger), 180);
  }

  function gearTriggerFrom(event) {
    const trigger = event.target?.closest?.(".glb-gear-trigger");
    if (!trigger || !trigger.getAttribute("data-gear-slug")) return null;
    return trigger;
  }

  function wire() {
    document.addEventListener("mouseover", (event) => {
      const trigger = gearTriggerFrom(event);
      if (!trigger) return;
      if (event.relatedTarget && trigger.contains(event.relatedTarget)) return;
      scheduleGearOpen(trigger);
    });
    document.addEventListener("mouseout", (event) => {
      const trigger = gearTriggerFrom(event);
      if (!trigger) return;
      if (event.relatedTarget && (trigger.contains(event.relatedTarget) || gear.panel?.contains(event.relatedTarget))) return;
      scheduleGearClose();
    });
    document.addEventListener("focusin", (event) => {
      const trigger = gearTriggerFrom(event);
      if (!trigger) return;
      clearTimeout(gear.openTimer);
      openGear(trigger);
    });
    document.addEventListener("focusout", (event) => {
      const trigger = gearTriggerFrom(event);
      if (!trigger) return;
      const next = event.relatedTarget;
      if (next && (trigger.contains(next) || gear.panel?.contains(next))) return;
      scheduleGearClose();
    });
    document.addEventListener("click", (event) => {
      const trigger = gearTriggerFrom(event);
      if (!trigger) return;
      event.preventDefault();
      clearTimeout(gear.openTimer);
      clearTimeout(gear.closeTimer);
      openGear(trigger);
    });
    document.addEventListener("pointerdown", (event) => {
      if (!gear.panel || gear.panel.hidden) return;
      const target = event.target;
      if (gear.panel.contains(target) || gear.tip?.contains(target)) return;
      if (target?.closest?.(".glb-gear-trigger")) return;
      closeGearPanel();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeGearPanel();
    });
    el.search?.addEventListener("input", () => {
      state.search = el.search.value || "";
      renderTable();
      updateMemberCountStatus();
    });
    el.classFilter?.addEventListener("change", () => {
      state.classFilter = el.classFilter.value || "";
      renderTable();
      updateMemberCountStatus();
    });
    el.linkFilter?.addEventListener("change", () => {
      state.linkFilter = el.linkFilter.value || "";
      renderTable();
      updateMemberCountStatus();
    });
    el.refresh?.addEventListener("click", () => load({ refresh: true }));
    document.querySelectorAll(".glb-sort").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-sort") || "level";
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
        } else {
          state.sortKey = key;
          state.sortDir = key === "level" || key === "rank" || key === "raidNights" ? "desc" : "asc";
        }
        renderSortButtons();
        renderTable();
      });
    });
  }

  wire();
  load();
})();
