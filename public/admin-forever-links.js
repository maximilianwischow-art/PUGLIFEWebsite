/* Admin Forever Links: char-name overview, staged claims, profile search, batch commit. */
(function () {
  const DRAFT_KEY = "plb.foreverLinks.draft.v1";

  const els = {
    status: () => document.getElementById("foreverLinksStatus"),
    tbody: () => document.getElementById("foreverLinksTbody"),
    empty: () => document.getElementById("foreverLinksEmpty"),
    selected: () => document.getElementById("foreverLinksSelected"),
    profiles: () => document.getElementById("foreverLinksProfileResults"),
    review: () => document.getElementById("foreverLinksReviewList"),
    charFilter: () => document.getElementById("foreverLinksCharFilter"),
    profileSearch: () => document.getElementById("foreverLinksProfileSearch"),
    view: () => document.getElementById("foreverLinksView"),
    defaultRole: () => document.getElementById("foreverLinksDefaultRole"),
    checkAll: () => document.getElementById("foreverLinksCheckAll"),
    clearDraft: () => document.getElementById("foreverLinksClearDraft"),
    commit: () => document.getElementById("foreverLinksCommit"),
    statUnlinked: () => document.getElementById("foreverLinksStatUnlinked"),
    statDiscords: () => document.getElementById("foreverLinksStatDiscords"),
    statActive: () => document.getElementById("foreverLinksStatActive"),
    statLinked: () => document.getElementById("foreverLinksStatLinked"),
    statDraft: () => document.getElementById("foreverLinksStatDraft"),
  };

  let state = {
    characters: [],
    discords: [],
    suggestions: [],
    stats: null,
    selectedNameKey: "",
    drafts: loadDrafts(),
    loading: false,
  };

  function loadDrafts() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveDrafts() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(state.drafts));
    } catch {
      /* ignore quota */
    }
  }

  function esc(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setStatus(message, kind) {
    const el = els.status();
    if (!el) return;
    el.textContent = message || "";
    el.classList.toggle("is-error", kind === "error");
    el.classList.toggle("is-ok", kind === "ok");
  }

  async function api(url, options) {
    const res = await fetch(url, {
      credentials: "include",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      ...options,
    });
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (!res.ok || body?.ok === false) {
      throw new Error(body?.error || `Request failed (${res.status})`);
    }
    return body;
  }

  function nameKeyOf(value) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  }

  function defaultRole() {
    return String(els.defaultRole()?.value || "twink") === "main" ? "main" : "twink";
  }

  function draftEntries() {
    return Object.values(state.drafts || {});
  }

  function selectedChar() {
    return state.characters.find((c) => c.nameKey === state.selectedNameKey) || null;
  }

  function suggestionFor(nameKey) {
    return (state.suggestions || []).find((s) => s.nameKey === nameKey) || null;
  }

  function discordById(id) {
    return state.discords.find((d) => d.discordUserId === id) || null;
  }

  function stageDraft({ nameKey, characterName, discordUserId, displayName, role, checked = true }) {
    const key = nameKeyOf(nameKey || characterName);
    if (!key || !discordUserId) return;
    state.drafts[key] = {
      nameKey: key,
      characterName: String(characterName || "").trim(),
      discordUserId: String(discordUserId).trim(),
      displayName: String(displayName || "").trim(),
      role: role === "main" ? "main" : "twink",
      checked: checked !== false,
    };
    saveDrafts();
  }

  function removeDraft(nameKey) {
    const key = nameKeyOf(nameKey);
    if (!key || !state.drafts[key]) return;
    delete state.drafts[key];
    saveDrafts();
  }

  function filteredCharacters() {
    const q = String(els.charFilter()?.value || "")
      .trim()
      .toLowerCase();
    const view = String(els.view()?.value || "needs");
    let rows = state.characters.slice();

    if (view === "needs") rows = rows.filter((c) => !c.linked && !state.drafts[c.nameKey]);
    else if (view === "staged") rows = rows.filter((c) => Boolean(state.drafts[c.nameKey]));
    else if (view === "linked") rows = rows.filter((c) => c.linked);
    // all = no status filter

    if (q) {
      rows = rows.filter((c) => {
        const draft = state.drafts[c.nameKey];
        const hay = [
          c.characterName,
          c.nameKey,
          c.className,
          c.rankLabel,
          draft?.displayName,
          draft?.discordUserId,
          c.claim?.profileDisplayName,
          c.claim?.displayName,
          c.claim?.userId,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
    }

    rows.sort(
      (a, b) =>
        Number(Boolean(state.drafts[b.nameKey])) - Number(Boolean(state.drafts[a.nameKey])) ||
        Number(a.linked) - Number(b.linked) ||
        Number(b.level) - Number(a.level) ||
        String(a.characterName).localeCompare(String(b.characterName))
    );
    return rows;
  }

  function profileMatches(query) {
    const q = String(query || "")
      .trim()
      .toLowerCase();
    if (!q) return [];
    const scored = [];
    for (const d of state.discords) {
      const hay = String(d.searchText || `${d.displayName} ${d.raidHelperName} ${d.discordUserId}`).toLowerCase();
      if (!hay.includes(q)) continue;
      let score = 0;
      const name = String(d.displayName || "").toLowerCase();
      const profile = String(d.profileDisplayName || "").toLowerCase();
      const rh = String(d.raidHelperName || "").toLowerCase();
      if (name === q || profile === q || rh === q) score += 100;
      else if (name.startsWith(q) || profile.startsWith(q) || rh.startsWith(q)) score += 60;
      else score += 20;
      if (d.active30d) score += 8;
      if (!d.claimCount) score += 5;
      scored.push({ ...d, matchScore: score });
    }
    scored.sort(
      (a, b) =>
        b.matchScore - a.matchScore ||
        String(a.displayName || a.discordUserId).localeCompare(String(b.displayName || b.discordUserId))
    );
    return scored.slice(0, 40);
  }

  function renderStats() {
    const s = state.stats || {};
    const set = (fn, value) => {
      const el = fn();
      if (el) el.textContent = String(value ?? "—");
    };
    set(els.statUnlinked, s.unlinked ?? 0);
    set(els.statDiscords, s.discordsUnlinked ?? s.discords ?? 0);
    set(els.statActive, s.active30dUnlinked ?? 0);
    set(els.statLinked, s.linked ?? 0);
    set(els.statDraft, draftEntries().length);
  }

  function renderSelected() {
    const host = els.selected();
    if (!host) return;
    const char = selectedChar();
    if (!char) {
      host.innerHTML = `<span class="subtle">Click a character row to focus it</span>`;
      return;
    }
    const draft = state.drafts[char.nameKey];
    const suggest = suggestionFor(char.nameKey);
    host.innerHTML = `
      <div class="forever-links-char-name">${esc(char.characterName)}</div>
      <div class="subtle">${esc(char.level)} ${esc(char.className)} · ${esc(char.rankLabel)}</div>
      <div class="forever-links-char-key">key: ${esc(char.nameKey)}</div>
      ${
        draft
          ? `<div class="subtle" style="margin-top:6px">Draft → <strong>${esc(
              draft.displayName || draft.discordUserId
            )}</strong> (${esc(draft.role)})</div>`
          : char.linked
            ? `<div class="subtle" style="margin-top:6px">Linked → <strong>${esc(
                char.claim?.profileDisplayName || char.claim?.displayName || char.claim?.userId || ""
              )}</strong></div>`
            : `<div class="subtle" style="margin-top:6px">No draft yet — search a profile and stage it.</div>`
      }
      ${
        suggest && !draft && !char.linked
          ? `<div style="margin-top:8px">
              <button type="button" class="event-signup-btn" data-fl-stage-suggest="${esc(char.nameKey)}">
                Stage suggestion: ${esc(suggest.displayName || suggest.discordUserId)}
              </button>
            </div>`
          : ""
      }
    `;
  }

  function renderProfiles() {
    const host = els.profiles();
    if (!host) return;
    const q = String(els.profileSearch()?.value || "").trim();
    if (!q) {
      host.innerHTML = `<li class="subtle" style="padding:8px 4px">Type a Discord or profile name to find assignees.</li>`;
      return;
    }
    const rows = profileMatches(q);
    if (!rows.length) {
      host.innerHTML = `<li class="subtle" style="padding:8px 4px">No profiles match “${esc(q)}”.</li>`;
      return;
    }
    const char = selectedChar();
    host.innerHTML = rows
      .map((d) => {
        const claims =
          Array.isArray(d.claims) && d.claims.length
            ? d.claims.map((c) => c.characterName).join(", ")
            : "no Forever claims";
        const active = d.active30d ? " · active 30d" : "";
        const disabled = !char || char.linked ? " disabled" : "";
        return `<li>
          <button type="button" class="forever-links-item" data-fl-stage-discord="${esc(
            d.discordUserId
          )}"${disabled}>
            <span class="forever-links-item-title">${esc(d.displayName || d.discordUserId)}</span>
            <span class="forever-links-item-meta">${esc(d.discordUserId)}${esc(active)} · ${esc(claims)}</span>
          </button>
        </li>`;
      })
      .join("");
  }

  function renderTable() {
    const host = els.tbody();
    const empty = els.empty();
    if (!host) return;
    const rows = filteredCharacters();
    if (empty) empty.hidden = rows.length > 0;
    if (!rows.length) {
      host.innerHTML = "";
      return;
    }

    host.innerHTML = rows
      .map((c) => {
        const draft = state.drafts[c.nameKey];
        const selected = c.nameKey === state.selectedNameKey ? " is-selected" : "";
        const staged = draft ? " is-staged" : "";
        let statusPill = `<span class="forever-links-pill forever-links-pill--needs">Needs</span>`;
        let discordCell = `<span class="subtle">—</span>`;
        let roleCell = "—";
        let actions = "";

        if (draft) {
          statusPill = `<span class="forever-links-pill forever-links-pill--staged">Staged</span>`;
          discordCell = `<strong>${esc(draft.displayName || draft.discordUserId)}</strong>
            <div class="forever-links-char-key">${esc(draft.discordUserId)}</div>`;
          roleCell = `
            <select data-fl-draft-role="${esc(c.nameKey)}">
              <option value="twink"${draft.role !== "main" ? " selected" : ""}>twink</option>
              <option value="main"${draft.role === "main" ? " selected" : ""}>main</option>
            </select>`;
          actions = `<button type="button" class="event-signup-btn event-signup-btn--softres" data-fl-unstage="${esc(
            c.nameKey
          )}">Unstage</button>`;
        } else if (c.linked) {
          statusPill = `<span class="forever-links-pill forever-links-pill--linked">Linked</span>`;
          discordCell = `<strong>${esc(
            c.claim?.profileDisplayName || c.claim?.displayName || c.claim?.userId || ""
          )}</strong>
            <div class="forever-links-char-key">${esc(c.claim?.userId || "")}</div>`;
          roleCell = esc(c.claim?.role || "—");
          actions = `<button type="button" class="event-signup-btn event-signup-btn--softres" data-fl-release="${esc(
            c.nameKey
          )}">Release</button>`;
        } else {
          const suggest = suggestionFor(c.nameKey);
          if (suggest) {
            discordCell = `<span class="subtle">Suggest: ${esc(suggest.displayName || suggest.discordUserId)}</span>`;
            actions = `<button type="button" class="event-signup-btn" data-fl-stage-suggest="${esc(
              c.nameKey
            )}">Stage</button>`;
          } else {
            actions = `<span class="subtle">Select + search</span>`;
          }
          roleCell = esc(defaultRole());
        }

        return `<tr class="${selected}${staged}" data-fl-row="${esc(c.nameKey)}">
          <td>
            <div class="forever-links-char-name">${esc(c.characterName)}</div>
            <div class="forever-links-char-key">${esc(c.level)} · ${esc(c.rankLabel || "")}</div>
          </td>
          <td>${esc(c.className || "—")}</td>
          <td>${statusPill}</td>
          <td>${discordCell}</td>
          <td>${roleCell}</td>
          <td>${actions}</td>
        </tr>`;
      })
      .join("");
  }

  function renderReview() {
    const host = els.review();
    const clearBtn = els.clearDraft();
    const commitBtn = els.commit();
    const checkAll = els.checkAll();
    if (!host) return;

    const rows = draftEntries().sort((a, b) =>
      String(a.characterName).localeCompare(String(b.characterName))
    );
    if (clearBtn) clearBtn.disabled = !rows.length || state.loading;
    if (commitBtn) {
      const checkedCount = rows.filter((r) => r.checked).length;
      commitBtn.disabled = !checkedCount || state.loading;
      commitBtn.textContent = checkedCount ? `Commit checked (${checkedCount})` : "Commit checked";
    }
    if (checkAll) {
      checkAll.disabled = !rows.length;
      checkAll.checked = rows.length > 0 && rows.every((r) => r.checked);
    }

    if (!rows.length) {
      host.innerHTML = `<li class="subtle" style="padding:8px 2px">No staged claims yet.</li>`;
      return;
    }

    host.innerHTML = rows
      .map((d) => {
        return `<li class="forever-links-review-row">
          <input type="checkbox" data-fl-check="${esc(d.nameKey)}" ${d.checked ? "checked" : ""} />
          <div>
            <div><strong>${esc(d.characterName)}</strong> → ${esc(d.displayName || d.discordUserId)}</div>
            <div class="forever-links-item-meta">${esc(d.role)} · ${esc(d.discordUserId)}</div>
          </div>
          <button type="button" class="event-signup-btn event-signup-btn--softres" data-fl-unstage="${esc(
            d.nameKey
          )}">×</button>
        </li>`;
      })
      .join("");
  }

  function renderAll() {
    renderStats();
    renderTable();
    renderSelected();
    renderProfiles();
    renderReview();
  }

  function stageDiscordOntoSelected(discordUserId) {
    const char = selectedChar();
    const discord = discordById(discordUserId);
    if (!char) {
      setStatus("Select a character row first.", "error");
      return;
    }
    if (char.linked) {
      setStatus(`${char.characterName} is already linked. Release it first.`, "error");
      return;
    }
    if (!discord) {
      setStatus("Discord profile not found.", "error");
      return;
    }
    stageDraft({
      nameKey: char.nameKey,
      characterName: char.characterName,
      discordUserId: discord.discordUserId,
      displayName: discord.displayName || discord.profileDisplayName || "",
      role: defaultRole(),
      checked: true,
    });
    setStatus(`Staged ${char.characterName} → ${discord.displayName || discord.discordUserId}.`, "ok");
    renderAll();
  }

  function stageSuggestion(nameKey) {
    const char = state.characters.find((c) => c.nameKey === nameKey);
    const suggest = suggestionFor(nameKey);
    if (!char || !suggest || char.linked) return;
    stageDraft({
      nameKey: char.nameKey,
      characterName: char.characterName,
      discordUserId: suggest.discordUserId,
      displayName: suggest.displayName || "",
      role: defaultRole(),
      checked: true,
    });
    state.selectedNameKey = char.nameKey;
    setStatus(`Staged suggestion for ${char.characterName}.`, "ok");
    renderAll();
  }

  async function loadPanel() {
    if (state.loading) return;
    state.loading = true;
    renderReview();
    setStatus("Loading Forever links…");
    try {
      const payload = await api("/api/admin/forever-links");
      state.characters = Array.isArray(payload.characters)
        ? payload.characters
        : [
            ...(Array.isArray(payload.unlinked) ? payload.unlinked.map((c) => ({ ...c, linked: false })) : []),
            ...(Array.isArray(payload.linked)
              ? payload.linked.map((claim) => ({
                  characterName: claim.characterName,
                  nameKey: claim.nameKey || nameKeyOf(claim.characterName),
                  className: "",
                  level: claim.level || 0,
                  linked: true,
                  claim,
                }))
              : []),
          ];
      state.discords = Array.isArray(payload.discords) ? payload.discords : [];
      state.suggestions = Array.isArray(payload.suggestions) ? payload.suggestions : [];
      state.stats = payload.stats || null;

      // Drop drafts for chars that are now linked or gone from roster.
      const rosterKeys = new Set(state.characters.map((c) => c.nameKey));
      for (const key of Object.keys(state.drafts)) {
        const char = state.characters.find((c) => c.nameKey === key);
        if (!rosterKeys.has(key) || char?.linked) delete state.drafts[key];
      }
      saveDrafts();

      if (state.selectedNameKey && !rosterKeys.has(state.selectedNameKey)) {
        state.selectedNameKey = "";
      }
      setStatus("Ready — stage claims, check them, then commit.", "ok");
      renderAll();
    } catch (error) {
      setStatus(error?.message || "Failed to load", "error");
    } finally {
      state.loading = false;
      renderReview();
    }
  }

  async function commitChecked() {
    const assignments = draftEntries()
      .filter((d) => d.checked)
      .map((d) => ({
        discordUserId: d.discordUserId,
        characterName: d.characterName,
        role: d.role,
        displayName: d.displayName,
      }));
    if (!assignments.length) return;
    if (!window.confirm(`Commit ${assignments.length} Forever claim${assignments.length === 1 ? "" : "s"}?`)) {
      return;
    }
    state.loading = true;
    renderReview();
    setStatus(`Committing ${assignments.length} claim(s)…`);
    try {
      const result = await api("/api/admin/forever-links/batch", {
        method: "POST",
        body: JSON.stringify({ assignments }),
      });
      const applied = Array.isArray(result.applied) ? result.applied : [];
      const failed = Array.isArray(result.failed) ? result.failed : [];
      for (const row of applied) {
        removeDraft(row.nameKey || row.characterName);
      }
      if (failed.length) {
        setStatus(
          `Committed ${applied.length}; ${failed.length} failed (${failed
            .map((f) => f.characterName || f.discordUserId)
            .join(", ")}).`,
          "error"
        );
      } else {
        setStatus(`Committed ${applied.length} claim(s).`, "ok");
      }
      await loadPanel();
    } catch (error) {
      setStatus(error?.message || "Commit failed", "error");
      state.loading = false;
      renderReview();
    }
  }

  async function releaseClaim(nameKey) {
    if (!nameKey) return;
    const char = state.characters.find((c) => c.nameKey === nameKey);
    const label = char?.characterName || nameKey;
    if (!window.confirm(`Release Forever claim for ${label}?`)) return;
    state.loading = true;
    setStatus(`Releasing ${label}…`);
    try {
      await api("/api/admin/forever-links", {
        method: "DELETE",
        body: JSON.stringify({ nameKey }),
      });
      setStatus(`Released ${label}.`, "ok");
      await loadPanel();
    } catch (error) {
      setStatus(error?.message || "Release failed", "error");
      state.loading = false;
      renderReview();
    }
  }

  function clearDraft() {
    if (!draftEntries().length) return;
    if (!window.confirm("Clear all staged Forever claims?")) return;
    state.drafts = {};
    saveDrafts();
    setStatus("Draft cleared.", "ok");
    renderAll();
  }

  function wire() {
    document.getElementById("foreverLinksRefreshBtn")?.addEventListener("click", () => {
      loadPanel().catch(() => {});
    });
    els.charFilter()?.addEventListener("input", () => {
      renderTable();
    });
    els.profileSearch()?.addEventListener("input", () => {
      renderProfiles();
    });
    els.view()?.addEventListener("change", () => {
      renderTable();
    });
    els.defaultRole()?.addEventListener("change", () => {
      renderTable();
      renderSelected();
    });
    els.clearDraft()?.addEventListener("click", () => clearDraft());
    els.commit()?.addEventListener("click", () => {
      commitChecked().catch(() => {});
    });
    els.checkAll()?.addEventListener("change", (event) => {
      const checked = Boolean(event.target.checked);
      for (const draft of draftEntries()) draft.checked = checked;
      saveDrafts();
      renderReview();
    });

    els.tbody()?.addEventListener("click", (event) => {
      const unstage = event.target.closest("[data-fl-unstage]");
      if (unstage) {
        removeDraft(unstage.getAttribute("data-fl-unstage"));
        setStatus("Removed from draft.", "ok");
        renderAll();
        return;
      }
      const release = event.target.closest("[data-fl-release]");
      if (release) {
        releaseClaim(release.getAttribute("data-fl-release") || "").catch(() => {});
        return;
      }
      const suggest = event.target.closest("[data-fl-stage-suggest]");
      if (suggest) {
        stageSuggestion(suggest.getAttribute("data-fl-stage-suggest") || "");
        return;
      }
      const row = event.target.closest("[data-fl-row]");
      if (!row) return;
      state.selectedNameKey = row.getAttribute("data-fl-row") || "";
      renderTable();
      renderSelected();
      renderProfiles();
    });

    els.tbody()?.addEventListener("change", (event) => {
      const roleSelect = event.target.closest("[data-fl-draft-role]");
      if (!roleSelect) return;
      const key = roleSelect.getAttribute("data-fl-draft-role");
      if (!state.drafts[key]) return;
      state.drafts[key].role = roleSelect.value === "main" ? "main" : "twink";
      saveDrafts();
      renderReview();
      renderSelected();
    });

    els.profiles()?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-fl-stage-discord]");
      if (!btn || btn.disabled) return;
      stageDiscordOntoSelected(btn.getAttribute("data-fl-stage-discord") || "");
    });

    els.selected()?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-fl-stage-suggest]");
      if (!btn) return;
      stageSuggestion(btn.getAttribute("data-fl-stage-suggest") || "");
    });

    els.review()?.addEventListener("click", (event) => {
      const unstage = event.target.closest("[data-fl-unstage]");
      if (unstage) {
        removeDraft(unstage.getAttribute("data-fl-unstage"));
        setStatus("Removed from draft.", "ok");
        renderAll();
      }
    });

    els.review()?.addEventListener("change", (event) => {
      const box = event.target.closest("[data-fl-check]");
      if (!box) return;
      const key = box.getAttribute("data-fl-check");
      if (!state.drafts[key]) return;
      state.drafts[key].checked = Boolean(box.checked);
      saveDrafts();
      renderReview();
      renderStats();
    });
  }

  window.plbLoadForeverLinksPanel = loadPanel;

  function boot() {
    wire();
    // admin.js may activate this panel before this deferred script finishes,
    // so load immediately when Forever Links is already the active panel.
    const active = document
      .getElementById("admin-panel-forever-links")
      ?.classList.contains("is-admin-panel-active");
    if (active) loadPanel().catch(() => {});
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
