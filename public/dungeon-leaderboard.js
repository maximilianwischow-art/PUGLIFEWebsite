(() => {
  const state = {
    groups: [],
    guild: [],
    counters: [],
    week: null,
    lastWeek: null,
    characters: 0,
    profiles: 0,
    fetchedAt: 0,
    loading: false,
    cacheNote: "cached",
  };

  const el = {
    status: document.getElementById("dlbStatus"),
    guild: document.getElementById("dlbGuild"),
    counters: document.getElementById("dlbCounters"),
    list: document.getElementById("dlbList"),
    refresh: document.getElementById("dlbRefresh"),
  };

  function escapeHtml(value) {
    return String(value ?? "")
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

  function profileHref(userId) {
    const id = String(userId || "").trim();
    return id ? `/profile.html?user=${encodeURIComponent(id)}` : "";
  }

  function characterName(person, { linked = true } = {}) {
    if (!person?.characterName) return "";
    const tone = person.classId ? ` class-${escapeHtml(person.classId)}` : "";
    const href = linked && person.discordLinked ? profileHref(person.userId) : "";
    const label = escapeHtml(person.characterName);
    if (!href) return `<span class="glb-char-name${tone}">${label}</span>`;
    return `<a class="glb-char-name${tone}" href="${escapeHtml(href)}">${label}</a>`;
  }

  function killLabel(kills) {
    const n = Number(kills) || 0;
    return n === 1 ? "1 kill" : `${n} kills`;
  }

  function ownerBlock(group) {
    const owners = Array.isArray(group.owners) ? group.owners : [];
    if (!owners.length) {
      return `<div class="dlb-owner is-open">
        <span class="dlb-owner-label">Unclaimed</span>
        <span class="dlb-owner-meta">No last-boss kills in this group yet.</span>
      </div>`;
    }
    const lead = owners[0];
    const names = owners.map((person) => characterName(person)).join('<span class="dlb-owner-and"> &amp; </span>');
    const label = owners.length > 1 ? "Tied" : "Owner";
    const wingWord = Number(group.wings) === 1 ? "wing" : "wings";
    return `<div class="dlb-owner">
      <span class="dlb-owner-label">${label}</span>
      <span class="dlb-owner-names">${names}</span>
      <span class="dlb-owner-meta">${lead.clears}/${group.wings} ${wingWord} · ${escapeHtml(killLabel(lead.kills))}</span>
    </div>`;
  }

  function wingChips(entry, groupWings) {
    const byId = new Map((entry.wings || []).map((wing) => [wing.id, wing]));
    return (groupWings || [])
      .map((dungeon) => {
        const wing = byId.get(dungeon.id);
        const kills = Number(wing?.kills) || 0;
        const empty = kills <= 0 ? " is-empty" : "";
        return `<span class="dlb-chip${empty}" title="${escapeHtml(dungeon.name)}">${escapeHtml(dungeon.short)} ${kills}</span>`;
      })
      .join("");
  }

  function topFive(group) {
    const rows = Array.isArray(group.top) ? group.top : [];
    if (!rows.length) return `<li class="glb-top5-empty">Nobody has cleared a wing here yet.</li>`;
    return rows
      .map((entry) => {
        const meta = [entry.className, entry.level ? `level ${entry.level}` : ""].filter(Boolean).join(" · ");
        return `<li class="glb-top5-row dlb-row${entry.rank === 1 ? " is-first" : ""}">
          <span class="glb-top5-rank">${entry.rank}</span>
          <div class="glb-top5-who">
            ${characterName(entry)}
            ${meta ? `<span class="glb-char-sub">${escapeHtml(meta)}</span>` : ""}
            <span class="dlb-chips">${wingChips(entry, group.dungeons)}</span>
          </div>
          <span class="dlb-score">${
            entry.points ? `<span class="dlb-pts">+${escapeHtml(entry.points)}</span>` : ""
          }<b>${entry.clears}/${group.wings}</b><span>${escapeHtml(killLabel(entry.kills))}</span></span>
        </li>`;
      })
      .join("");
  }

  function wingCard(dungeon) {
    const holder = dungeon.holder;
    const top = Array.isArray(dungeon.top) ? dungeon.top : [];
    const held = !holder
      ? `<p class="dlb-held is-open">Unclaimed</p>`
      : holder.tied
        ? `<p class="dlb-held">Tied at <span>${escapeHtml(killLabel(holder.kills))}</span></p>`
        : `<p class="dlb-held">Held by ${characterName(holder)}<span>${escapeHtml(killLabel(holder.kills))}</span></p>`;
    const board = top.length
      ? `<ol class="dlb-mini">
          ${top
            .map(
              (row) => `<li>
                <span>${row.rank}</span>
                ${characterName(row)}
                <b>${row.kills}</b>
              </li>`
            )
            .join("")}
        </ol>`
      : "";
    const focus = ["left", "right", "top", "bottom", "center"].includes(dungeon.focus) ? dungeon.focus : "center";
    return `<article class="dlb-wing">
      <div class="dlb-wing-art dlb-focus-${focus}">
        <img src="${escapeHtml(dungeon.image)}" alt="" loading="lazy" decoding="async" />
      </div>
      <div class="dlb-wing-copy">
        <h4>${escapeHtml(dungeon.name)}</h4>
        <p class="dlb-boss">${escapeHtml(dungeon.boss)}</p>
        ${held}
        ${board}
      </div>
    </article>`;
  }

  function groupCard(group) {
    const count =
      group.raiders === 1 ? "1 raider" : `${Number(group.raiders) || 0} raiders`;
    return `<article class="dlb-group card surface-elevated" aria-labelledby="dlb-${escapeHtml(group.id)}">
      <header class="dlb-banner">
        <img src="${escapeHtml(group.image)}" alt="" decoding="async" />
        <div class="dlb-banner-shade">
          <p class="dlb-kicker">${group.wings === 1 ? "High tier dungeon" : "High tier group"} · ${escapeHtml(count)}</p>
          <h3 id="dlb-${escapeHtml(group.id)}">${escapeHtml(group.name)}</h3>
          <p class="dlb-blurb">${escapeHtml(group.blurb)}</p>
          ${ownerBlock(group)}
        </div>
      </header>
      <div class="dlb-body">
        <section aria-label="${escapeHtml(group.name)} top 5">
          <h4 class="dlb-col-title">Top 5</h4>
          <ol class="glb-top5">${topFive(group)}</ol>
        </section>
        <section class="dlb-wings" aria-label="${escapeHtml(group.name)} dungeons">
          <h4 class="dlb-col-title">${group.dungeons.length === 1 ? "Dungeon" : "Dungeons"}</h4>
          ${group.dungeons.map(wingCard).join("")}
        </section>
      </div>
    </article>`;
  }

  function ordinal(rank) {
    const n = Number(rank) || 0;
    if (n === 1) return "1st";
    if (n === 2) return "2nd";
    if (n === 3) return "3rd";
    return `${n}th`;
  }

  function guildBoard() {
    if (!el.guild) return;
    const week = state.week || {};
    const rows = Array.isArray(state.guild) ? state.guild : [];
    const last = state.lastWeek;
    const lastLeaders = (last?.guild || []).filter((row, _index, list) => row.points === list[0]?.points);
    const note = week.opening
      ? "Opening week counts kills so far. Sunday midnight freezes the board, and the next week counts only new kills."
      : "Points are for last-boss kills since Sunday.";
    const lastLine = lastLeaders.length
      ? `<p class="dlb-last">Last week (${escapeHtml(last.label || last.id)}): ${lastLeaders
          .map((row) => characterName(row))
          .join('<span class="dlb-owner-and"> &amp; </span>')} on ${escapeHtml(lastLeaders[0].points)} pts.</p>`
      : "";
    const body = rows.length
      ? `<ol class="dlb-guild-list">
          ${rows
            .map((row) => {
              const chips = (row.placements || [])
                .map(
                  (place) =>
                    `<span class="dlb-chip" title="${escapeHtml(place.groupName)}">${escapeHtml(place.short)} ${escapeHtml(ordinal(place.rank))}</span>`
                )
                .join("");
              const meta = [row.className, row.level ? `level ${row.level}` : ""].filter(Boolean).join(" · ");
              return `<li class="dlb-guild-row${row.place === 1 ? " is-first" : ""}">
                <span class="glb-top5-rank">${row.place}</span>
                <div class="glb-top5-who">
                  ${characterName(row)}
                  ${meta ? `<span class="glb-char-sub">${escapeHtml(meta)}</span>` : ""}
                  <span class="dlb-chips">${chips}</span>
                </div>
                <span class="dlb-guild-pts"><b>${row.points}</b><span>pts</span></span>
              </li>`;
            })
            .join("")}
        </ol>`
      : `<p class="dlb-guild-empty">No points yet this week.</p>`;
    el.guild.innerHTML = `<section class="dlb-guild card surface-elevated" aria-labelledby="dlb-guild-title">
      <header class="dlb-guild-head">
        <div>
          <p class="dlb-kicker">Guild points</p>
          <h3 id="dlb-guild-title">${escapeHtml(week.label || "This week")}</h3>
          <p class="dlb-blurb">1st earns 3, 2nd earns 2, 3rd earns 1 in each dungeon group. ${escapeHtml(note)} Resets ${escapeHtml(week.resetsLabel || "Sunday 00:00")} ${escapeHtml(week.timeZone || "")}.</p>
          ${lastLine}
        </div>
      </header>
      ${body}
    </section>`;
  }

  function formatCount(value) {
    return new Intl.NumberFormat("en-GB").format(Number(value) || 0);
  }

  function counterUnit(board, gain) {
    if (board?.id === "epics") return Number(gain) === 1 ? "epic" : "epics";
    if (board?.id === "social") return Number(gain) === 1 ? "emote" : "emotes";
    if (board?.id === "deaths") return Number(gain) === 1 ? "death" : "deaths";
    return board?.unit || "";
  }

  function counterBoard(board) {
    const rows = Array.isArray(board.top) ? board.top : [];
    const body = rows.length
      ? `<ol class="dlb-extra-list">
          ${rows
            .map((row) => {
              const meta = [row.className, row.level ? `level ${row.level}` : ""].filter(Boolean).join(" · ");
              return `<li class="dlb-extra-row${row.place === 1 ? " is-first" : ""}">
                <span class="glb-top5-rank">${row.place}</span>
                <div class="glb-top5-who">
                  ${characterName(row)}
                  ${meta ? `<span class="glb-char-sub">${escapeHtml(meta)}</span>` : ""}
                </div>
                <span class="dlb-extra-gain"><b>${formatCount(row.gain)}</b><span>${escapeHtml(counterUnit(board, row.gain))}</span></span>
              </li>`;
            })
            .join("")}
        </ol>`
      : `<p class="dlb-guild-empty">Nothing new this week.</p>`;
    const more = Number(board.total) > rows.length ? `<p class="dlb-extra-more">Top ${rows.length} of ${board.total}</p>` : "";
    return `<section class="dlb-extra card surface-elevated" aria-labelledby="dlb-extra-${escapeHtml(board.id)}">
      <p class="dlb-kicker">${escapeHtml(board.blurb || "")}</p>
      <h3 id="dlb-extra-${escapeHtml(board.id)}">${escapeHtml(board.name || "")}</h3>
      ${body}
      ${more}
    </section>`;
  }

  function counterBoards() {
    if (!el.counters) return;
    const boards = Array.isArray(state.counters) ? state.counters : [];
    if (!boards.length) {
      el.counters.innerHTML = "";
      return;
    }
    const week = state.week || {};
    const note = week.opening
      ? "This first week counts totals so far. Each week after Sunday counts only new gains."
      : "New gains since Sunday.";
    el.counters.innerHTML = `<p class="dlb-extra-note">${escapeHtml(note)} Resets ${escapeHtml(week.resetsLabel || "Sunday 00:00")} ${escapeHtml(week.timeZone || "")}.</p>${boards.map(counterBoard).join("")}`;
  }

  function render() {
    guildBoard();
    counterBoards();
    if (!el.list) return;
    const groups = Array.isArray(state.groups) ? state.groups : [];
    el.list.innerHTML = groups.map(groupCard).join("");
    if (!el.status) return;
    const weekLabel = state.week?.label ? `${state.week.label} · ` : "";
    el.status.textContent = `${weekLabel}${groups.length} groups · ${state.profiles} of ${state.characters} profiles · ${state.cacheNote} · updated ${formatTime(state.fetchedAt)}`;
  }

  async function load({ refresh = false } = {}) {
    if (state.loading) return;
    state.loading = true;
    if (el.refresh) el.refresh.disabled = true;
    if (el.status) el.status.textContent = refresh ? "Refreshing last-boss kills from Blizzard…" : "Reading last-boss kills…";
    try {
      const response = await fetch(`/api/wow-forever/dungeon-leaderboard${refresh ? "?refresh=1" : ""}`);
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload?.ok === false) {
        throw new Error(payload?.error || `Request failed (${response.status})`);
      }
      state.groups = Array.isArray(payload.groups) ? payload.groups : [];
      state.guild = Array.isArray(payload.guild) ? payload.guild : [];
      state.counters = Array.isArray(payload.counters) ? payload.counters : [];
      state.week = payload.week || null;
      state.lastWeek = payload.lastWeek || null;
      state.characters = Number(payload.characters) || 0;
      state.profiles = Number(payload.profiles) || 0;
      state.fetchedAt = Number(payload.fetchedAt) || Date.now();
      state.cacheNote = payload.cacheHit ? "cached" : "live";
      render();
    } catch (error) {
      if (el.status) el.status.textContent = error?.message || "Failed to load the dungeon leaderboard";
    } finally {
      state.loading = false;
      if (el.refresh) el.refresh.disabled = false;
    }
  }

  el.refresh?.addEventListener("click", () => load({ refresh: true }));
  load();
})();
