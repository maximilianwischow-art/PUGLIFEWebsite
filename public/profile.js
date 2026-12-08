/**
 * Profile page — drag-drop avatar upload, main-character picker, badge grid.
 *
 * Talks to:
 *   - GET    /api/auth/me
 *   - GET    /api/profile/me
 *   - PUT    /api/profile/me/picture       (raw body, Content-Type drives mime)
 *   - DELETE /api/profile/me/picture
 *   - PUT    /api/profile/me/main-character (JSON: { mainCharacterName })
 *   - GET    /api/profile/me/badges
 *   - GET    /api/wow-forever/claims/available
 *   - GET    /api/wow-forever/achievements/me
 */

(function profilePageMain() {
  const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
  const MAX_BYTES = 4 * 1024 * 1024;

  const els = {
    locked: document.getElementById("profileLockedCard"),
    grid: document.getElementById("profileGrid"),
    drop: document.getElementById("profilePictureDrop"),
    preview: document.getElementById("profilePicturePreview"),
    placeholder: document.getElementById("profilePicturePlaceholder"),
    fileInput: document.getElementById("profilePictureInput"),
    chooseBtn: document.getElementById("profilePictureChooseBtn"),
    removeBtn: document.getElementById("profilePictureRemoveBtn"),
    pictureStatus: document.getElementById("profilePictureStatus"),
    mainSelect: document.getElementById("profileMainSelect"),
    mainSaveBtn: document.getElementById("profileMainSaveBtn"),
    mainHint: document.getElementById("profileMainHint"),
    roleBadgeHost: document.getElementById("profileRoleBadgeHost"),
    badgesHost: document.getElementById("profileBadgesCategories"),
    heroPortraitFrame: document.getElementById("profileHeroPortraitFrame"),
    heroPicture: document.getElementById("profileHeroPicture"),
    heroName: document.getElementById("profileHeroName"),
    heroMeta: document.getElementById("profileHeroMeta"),
    keyStatsHost: document.getElementById("profileKeyStats"),
    subnavButtons: document.querySelectorAll("[data-profile-tab]"),
    tabPanels: document.querySelectorAll("[data-profile-panel]"),
    foreverOverview: document.getElementById("profileForeverOverview"),
    tbcList: document.getElementById("profileTbcList"),
    foreverMine: document.getElementById("profileForeverClaimsMine"),
    foreverSearch: document.getElementById("profileForeverSearch"),
    foreverSuggestions: document.getElementById("profileForeverSuggestions"),
    foreverAvailable: document.getElementById("profileForeverAvailable"),
    foreverClaimStatus: document.getElementById("profileForeverClaimStatus"),
    foreverBadgeGrid: document.getElementById("profileForeverBadgeGrid"),
    foreverAchievementsHost: document.getElementById("profileForeverAchievements"),
    settingsTab: document.getElementById("profileSettingsTab"),
  };

  const FOREVER_ACHIEVEMENTS_ME_URL = "/api/wow-forever/achievements/me";
  const FOREVER_FRAME_ICON = (id) =>
    `/images/wow-forever/frame-${encodeURIComponent(id || "initiate")}.svg`;
  const AVAILABLE_LIST_LIMIT = 200;

  const publicUserId = String(new URLSearchParams(window.location.search).get("user") || "").trim();
  let isPublicView = false;
  let foreverAvailableCache = [];
  let foreverSuggestionsCache = [];
  let foreverClaimsCache = [];

  /** Cached active-roster fetch promise so badge resolution + key stats share one network call. */
  let activeRosterPromise = null;

  /** Local cache of the last saved main character so the Save button knows when to disable. */
  let savedMainCharacterName = null;
  /** Cached profile payload so we can reuse picture metadata after a partial update. */
  let lastProfile = null;
  /** Full badge catalog (incl. guild-rank) for the phased overview panel. */
  let profileBadgePanelCategories = [];
  /** Badge ids earned during the latest curated raid night (from API). */
  let profileRecentBadgeIds = [];

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function setStatus(node, text, kind) {
    if (!node) return;
    node.textContent = String(text || "");
    node.classList.remove("is-error", "is-success", "is-busy");
    if (kind) node.classList.add(`is-${kind}`);
  }

  function badgeCatalogUi() {
    return window.plbBadgeCatalogUi || null;
  }

  function showLockedState() {
    if (els.locked) els.locked.hidden = false;
    if (els.grid) els.grid.hidden = true;
  }

  function showAuthedState() {
    if (els.locked) els.locked.hidden = true;
    if (els.grid) els.grid.hidden = false;
  }

  async function fetchAuthState() {
    try {
      const res = await fetch("/api/auth/me", { credentials: "include" });
      const payload = await res.json();
      return Boolean(payload?.authenticated);
    } catch {
      return false;
    }
  }

  function applyPictureToUI(profile) {
    const url = profile?.pictureUrl;
    if (url) {
      if (els.preview) {
        els.preview.src = url;
        els.preview.alt = "Profile picture";
        els.preview.classList.add("is-loaded");
      }
      if (els.placeholder) els.placeholder.hidden = true;
      if (els.removeBtn) els.removeBtn.hidden = false;
    } else {
      if (els.preview) {
        els.preview.removeAttribute("src");
        els.preview.alt = "";
        els.preview.classList.remove("is-loaded");
      }
      if (els.placeholder) els.placeholder.hidden = false;
      if (els.removeBtn) els.removeBtn.hidden = true;
    }
    /* Mirror the picture state on the Overview hero portrait. */
    if (els.heroPicture) {
      if (url) {
        els.heroPicture.src = url;
        els.heroPicture.alt = "Your profile picture";
        els.heroPortraitFrame?.classList.add("has-picture");
        els.heroPortraitFrame?.classList.remove("is-empty");
      } else {
        els.heroPicture.removeAttribute("src");
        els.heroPicture.alt = "";
        els.heroPortraitFrame?.classList.remove("has-picture");
        els.heroPortraitFrame?.classList.add("is-empty");
      }
    }
  }

  function applyHeroIdentity(profile, linkedCharacters, foreverClaims) {
    if (!els.heroName) return;
    const foreverMain = (foreverClaims || []).find((c) => c.role === "main");
    const foreverName = String(foreverMain?.characterName || "").trim();
    const tbcMain = String(profile?.mainCharacterName || "").trim();
    const display = String(profile?.displayName || "").trim();
    const linked = Array.isArray(linkedCharacters) ? linkedCharacters.filter(Boolean) : [];
    const primary = foreverName || tbcMain || linked[0] || display || "—";
    els.heroName.textContent = primary;
    if (els.heroMeta) {
      const extras = [];
      if (display && display !== primary) extras.push(display);
      if (foreverName) extras.push(`Forever main · ${foreverName}`);
      else if (tbcMain && tbcMain !== primary) extras.push(`TBC main · ${tbcMain}`);
      const twinkCount = (foreverClaims || []).filter((c) => c.role === "twink").length;
      if (twinkCount) extras.push(`${twinkCount} twink${twinkCount === 1 ? "" : "s"}`);
      if (linked.length) extras.push(`${linked.length} TBC linked`);
      els.heroMeta.textContent = extras.join(" · ");
    }
  }

  function renderTbcList(linkedCharacters) {
    if (!els.tbcList) return;
    const names = (linkedCharacters || []).map((n) => String(n || "").trim()).filter(Boolean);
    if (!names.length) {
      els.tbcList.innerHTML = `<li class="subtle">No TBC Classic characters linked yet.</li>`;
      return;
    }
    els.tbcList.innerHTML = names.map((n) => `<li>${escapeHtml(n)}</li>`).join("");
  }

  function renderForeverOverview(claims) {
    if (!els.foreverOverview) return;
    const list = Array.isArray(claims) ? claims : [];
    if (!list.length) {
      els.foreverOverview.innerHTML = `<p class="subtle">No Forever characters claimed yet.${
        isPublicView ? "" : " Claim Main/Twinks in Settings."
      }</p>`;
      return;
    }
    els.foreverOverview.innerHTML = list
      .map((c) => {
        const tone = c.classId ? ` class-${escapeHtml(c.classId)}` : "";
        return `<span class="profile-claim-chip${c.role === "main" ? " is-main" : ""}">
          <span class="chip-role">${c.role === "main" ? "Main" : "Twink"}</span>
          <span class="chip-name${tone}">${escapeHtml(c.characterName)}</span>
          <span class="subtle">${escapeHtml(c.level || "—")}</span>
        </span>`;
      })
      .join("");
  }

  function normalizeForeverAchievementBadges(payload) {
    if (!payload || typeof payload !== "object") return [];
    const list = Array.isArray(payload.badges)
      ? payload.badges
      : Array.isArray(payload.catalog)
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
          icon: String(b.icon || b.iconUrl || FOREVER_FRAME_ICON("initiate")),
          earned: Boolean(b.earned),
          sortOrder: Number(b.sortOrder) || index + 1,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  function normalizeForeverAchievementFrame(payload) {
    if (!payload || typeof payload !== "object") return null;
    const nested = payload.frame && typeof payload.frame === "object" ? payload.frame : null;
    const count = Number(
      nested?.achievementCount ?? payload.achievementCount ?? payload.earnedCount ?? 0
    );
    return {
      achievementCount: Number.isFinite(count) ? Math.max(0, count) : 0,
      frameTier: Number(nested?.frameTier ?? payload.frameTier ?? 0) || 0,
      frameId: String(nested?.frameId ?? payload.frameId ?? "initiate").trim() || "initiate",
      frameLabel: String(nested?.frameLabel ?? payload.frameLabel ?? "").trim() || "Initiate",
    };
  }

  function renderForeverAchievementsSummary(payload, options = {}) {
    if (!els.foreverBadgeGrid) return;
    if (!payload || payload.ok === false) {
      if (options.publicView) {
        els.foreverBadgeGrid.innerHTML = `<p class="subtle">Forever achievements are not available on this public profile yet.</p>`;
      } else if (options.error) {
        els.foreverBadgeGrid.innerHTML = `<p class="subtle">${escapeHtml(options.error)}</p>`;
      } else {
        els.foreverBadgeGrid.innerHTML = `<p class="subtle">Forever achievements unavailable right now.</p>`;
      }
      return;
    }

    const badges = normalizeForeverAchievementBadges(payload);
    const frame = normalizeForeverAchievementFrame(payload);
    if (!badges.length) {
      els.foreverBadgeGrid.innerHTML = `<p class="subtle">No Forever badges in the catalog yet.</p>`;
      return;
    }

    const earnedCount = badges.filter((b) => b.earned).length;
    const frameHtml = frame
      ? `<div class="profile-forever-frame-summary">
          <img src="${escapeHtml(FOREVER_FRAME_ICON(frame.frameId))}" alt="" width="28" height="28" decoding="async" />
          <span>${escapeHtml(frame.frameLabel)} · ${earnedCount}/${badges.length} earned</span>
        </div>`
      : `<p class="subtle">${earnedCount}/${badges.length} Forever achievements earned</p>`;

    const tiles = badges
      .map((b) => {
        const state = b.earned ? "is-earned" : "is-locked";
        const icon = /^\/(?!\/)/.test(b.icon) ? b.icon : "";
        const custom = icon.startsWith("/images/forever-badges/") ? " is-custom-badge" : "";
        return `<div class="profile-badge-tile profile-forever-badge-tile achievement-badge-container ${state}" data-badge-id="${escapeHtml(b.id)}" title="${escapeHtml(b.description || b.name)}">
          <span class="plb-wow-icon plb-wow-icon--lg ${state}${custom}${icon ? "" : " is-missing"}" aria-hidden="true">${
            icon
              ? `<img src="${escapeHtml(icon)}" alt="" width="52" height="52" loading="lazy" decoding="async" />`
              : ""
          }</span>
          <span class="profile-badge-name">${escapeHtml(b.name)}</span>
        </div>`;
      })
      .join("");

    els.foreverBadgeGrid.innerHTML = `${frameHtml}<div class="profile-badge-grid profile-forever-badge-grid-inner">${tiles}</div>`;
    // CSP blocks inline onerror; img error events don't bubble, so attach per image.
    els.foreverBadgeGrid.querySelectorAll(".plb-wow-icon img").forEach((img) => {
      img.addEventListener("error", () => {
        img.hidden = true;
        img.parentElement?.classList.add("is-missing");
      });
    });
  }

  async function loadForeverAchievements() {
    if (!els.foreverBadgeGrid || isPublicView) return;
    els.foreverBadgeGrid.innerHTML = `<p class="subtle">Loading Forever achievements…</p>`;
    try {
      const res = await fetch(FOREVER_ACHIEVEMENTS_ME_URL, { credentials: "include" });
      if (res.status === 401) {
        renderForeverAchievementsSummary(null, { error: "Sign in to view Forever achievements." });
        return;
      }
      if (res.status === 404) {
        renderForeverAchievementsSummary(null, {
          error: "Forever achievements API is not live yet.",
        });
        return;
      }
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.ok === false) {
        throw new Error(payload?.error || "Failed to load Forever achievements");
      }
      renderForeverAchievementsSummary(payload);
    } catch (error) {
      renderForeverAchievementsSummary(null, {
        error: error?.message || "Failed to load Forever achievements",
      });
    }
  }

  function renderForeverMine(claims) {
    if (!els.foreverMine) return;
    const list = Array.isArray(claims) ? claims : [];
    foreverClaimsCache = list;
    if (!list.length) {
      els.foreverMine.innerHTML = `<p class="subtle">You have not claimed any Bulwark characters yet.</p>`;
      return;
    }
    els.foreverMine.innerHTML = list
      .map((c) => {
        const tone = c.classId ? ` class-${escapeHtml(c.classId)}` : "";
        return `<span class="profile-claim-chip${c.role === "main" ? " is-main" : ""}" data-name-key="${escapeHtml(c.nameKey)}">
          <span class="chip-role">${c.role === "main" ? "Main" : "Twink"}</span>
          <span class="chip-name${tone}">${escapeHtml(c.characterName)}</span>
          <span class="profile-claim-actions">
            ${
              c.role === "main"
                ? ""
                : `<button type="button" class="secondary-btn" data-forever-action="set-main" data-name-key="${escapeHtml(c.nameKey)}">Set Main</button>`
            }
            <button type="button" class="secondary-btn" data-forever-action="release" data-name-key="${escapeHtml(c.nameKey)}">Release</button>
          </span>
        </span>`;
      })
      .join("");
  }

  function sortBySuggestScore(rows) {
    return [...(rows || [])].sort((a, b) => {
      const aScore = Number(a?.suggestScore);
      const bScore = Number(b?.suggestScore);
      const aHas = Number.isFinite(aScore);
      const bHas = Number.isFinite(bScore);
      if (aHas || bHas) {
        return (bHas ? bScore : -1) - (aHas ? aScore : -1);
      }
      return String(a?.characterName || "").localeCompare(String(b?.characterName || ""), undefined, {
        sensitivity: "base",
      });
    });
  }

  function filterAvailableRows(rows, q) {
    const query = String(q || "")
      .trim()
      .toLowerCase();
    return (rows || []).filter((m) => {
      if (!query) return true;
      const hay = `${m.characterName || ""} ${m.className || ""} ${m.raceName || ""}`.toLowerCase();
      return hay.includes(query);
    });
  }

  function availableRowHtml(m) {
    const tone = m.classId ? ` class-${escapeHtml(m.classId)}` : "";
    const score = Number(m.suggestScore);
    const scoreHint =
      Number.isFinite(score) && score > 0
        ? `<span class="avail-suggest">Discord name match · ${escapeHtml(String(Math.round(score)))}</span>`
        : "";
    return `<li>
      <div class="avail-meta">
        <span class="avail-name${tone}">${escapeHtml(m.characterName)}</span>
        <span class="avail-sub">${escapeHtml(m.raceName || "—")} · ${escapeHtml(m.className || "—")} · L${escapeHtml(m.level || "—")}</span>
        ${scoreHint}
      </div>
      <div class="avail-actions">
        <button type="button" class="primary-btn" data-forever-claim="main" data-character-name="${escapeHtml(m.characterName)}">Claim Main</button>
        <button type="button" class="secondary-btn" data-forever-claim="twink" data-character-name="${escapeHtml(m.characterName)}">Claim Twink</button>
      </div>
    </li>`;
  }

  function renderForeverSuggestions(rows) {
    if (!els.foreverSuggestions) return;
    const q = els.foreverSearch?.value || "";
    const scored = filterAvailableRows(rows, q).filter((m) => Number(m?.suggestScore) > 0);
    if (!scored.length) {
      els.foreverSuggestions.innerHTML = "";
      els.foreverSuggestions.hidden = true;
      return;
    }
    els.foreverSuggestions.hidden = false;
    els.foreverSuggestions.innerHTML = `
      <h4 class="profile-forever-suggest-title">Suggested for you</h4>
      <p class="subtle profile-forever-suggest-lede">Closest Discord name matches on the unclaimed roster.</p>
      <ul class="profile-forever-available profile-forever-available--suggest">
        ${sortBySuggestScore(scored).map(availableRowHtml).join("")}
      </ul>`;
  }

  function renderForeverAvailable(rows) {
    if (!els.foreverAvailable) return;
    const q = els.foreverSearch?.value || "";
    const filtered = sortBySuggestScore(filterAvailableRows(rows, q));
    renderForeverSuggestions(foreverSuggestionsCache);
    if (!filtered.length) {
      els.foreverAvailable.innerHTML = `<li class="subtle">No unclaimed characters match.</li>`;
      return;
    }
    els.foreverAvailable.innerHTML = filtered.slice(0, AVAILABLE_LIST_LIMIT).map(availableRowHtml).join("");
  }

  async function loadForeverClaimsAvailable() {
    if (isPublicView) return;
    try {
      const res = await fetch("/api/wow-forever/claims/available", { credentials: "include" });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.ok === false) throw new Error(payload?.error || "Failed to load guild claims");
      foreverClaimsCache = payload.claims || [];
      const available = Array.isArray(payload.available) ? payload.available : [];
      foreverAvailableCache = sortBySuggestScore(available);
      foreverSuggestionsCache = Array.isArray(payload.suggestions)
        ? sortBySuggestScore(payload.suggestions)
        : foreverAvailableCache.filter((m) => Number(m?.suggestScore) > 0);
      renderForeverMine(foreverClaimsCache);
      renderForeverOverview(foreverClaimsCache);
      renderForeverAvailable(foreverAvailableCache);
      const suggestCount = foreverSuggestionsCache.filter((m) => Number(m?.suggestScore) > 0).length;
      setStatus(
        els.foreverClaimStatus,
        suggestCount
          ? `${foreverAvailableCache.length} unclaimed · ${suggestCount} suggested for you`
          : `${foreverAvailableCache.length} unclaimed on roster`,
        null
      );
    } catch (error) {
      setStatus(els.foreverClaimStatus, error?.message || "Failed to load claims", "error");
    }
  }

  async function claimForeverCharacter(characterName, role) {
    setStatus(els.foreverClaimStatus, `Claiming ${characterName}…`, "busy");
    try {
      const res = await fetch("/api/wow-forever/claims", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterName, role }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.ok === false) throw new Error(payload?.error || "Claim failed");
      foreverClaimsCache = payload.claims || [];
      renderForeverMine(foreverClaimsCache);
      renderForeverOverview(foreverClaimsCache);
      await loadForeverClaimsAvailable();
      setStatus(els.foreverClaimStatus, `Claimed ${characterName} as ${role}.`, "success");
    } catch (error) {
      setStatus(els.foreverClaimStatus, error?.message || "Claim failed", "error");
    }
  }

  async function setForeverMain(nameKey) {
    try {
      const res = await fetch("/api/wow-forever/claims/main", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nameKey }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.ok === false) throw new Error(payload?.error || "Failed to set main");
      foreverClaimsCache = payload.claims || [];
      renderForeverMine(foreverClaimsCache);
      renderForeverOverview(foreverClaimsCache);
      setStatus(els.foreverClaimStatus, "Forever main updated.", "success");
    } catch (error) {
      setStatus(els.foreverClaimStatus, error?.message || "Failed to set main", "error");
    }
  }

  async function releaseForeverClaim(nameKey) {
    try {
      const res = await fetch(`/api/wow-forever/claims/${encodeURIComponent(nameKey)}`, {
        method: "DELETE",
        credentials: "include",
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.ok === false) throw new Error(payload?.error || "Failed to release");
      foreverClaimsCache = payload.claims || [];
      renderForeverMine(foreverClaimsCache);
      renderForeverOverview(foreverClaimsCache);
      await loadForeverClaimsAvailable();
      setStatus(els.foreverClaimStatus, "Claim released.", "success");
    } catch (error) {
      setStatus(els.foreverClaimStatus, error?.message || "Failed to release", "error");
    }
  }

  function applyMainCharacterToUI(linkedCharacters, currentMain) {
    const opts = ['<option value="">— No main selected —</option>'];
    const seen = new Set();
    for (const name of linkedCharacters || []) {
      const trimmed = String(name || "").trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const selected = currentMain && currentMain.toLowerCase() === key ? " selected" : "";
      opts.push(`<option value="${escapeHtml(trimmed)}"${selected}>${escapeHtml(trimmed)}</option>`);
    }
    els.mainSelect.innerHTML = opts.join("");
    savedMainCharacterName = currentMain || "";
    els.mainSaveBtn.disabled = true;
    if (!linkedCharacters || !linkedCharacters.length) {
      els.mainHint.textContent =
        "No character linked. Ask an admin to add a row in Identity Management.";
      els.mainSelect.disabled = true;
      els.mainSaveBtn.disabled = true;
    } else {
      els.mainHint.textContent = "";
      els.mainSelect.disabled = false;
    }
  }

  function bindSubnav() {
    if (!els.subnavButtons || !els.subnavButtons.length) return;
    els.subnavButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-profile-tab") || "";
        if (!target) return;
        els.subnavButtons.forEach((b) => {
          const active = b.getAttribute("data-profile-tab") === target;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-selected", active ? "true" : "false");
        });
        els.tabPanels.forEach((panel) => {
          const match = panel.getAttribute("data-profile-panel") === target;
          panel.hidden = !match;
        });
      });
    });
  }

  async function loadProfile() {
    setStatus(els.pictureStatus, "Loading profile…", "busy");
    try {
      const res = await fetch("/api/profile/me", { credentials: "include" });
      if (res.status === 401) {
        showLockedState();
        return;
      }
      const payload = await res.json();
      if (!payload?.ok) throw new Error(payload?.error || "Failed to load profile");
      showAuthedState();
      lastProfile = payload.profile || null;
      const linkedCharacters = payload.linkedCharacters || [];
      const foreverClaims = payload.foreverClaims || [];
      foreverClaimsCache = foreverClaims;
      applyPictureToUI(payload.profile);
      applyHeroIdentity(payload.profile, linkedCharacters, foreverClaims);
      applyMainCharacterToUI(linkedCharacters, payload?.profile?.mainCharacterName || null);
      renderTbcList(linkedCharacters);
      renderForeverOverview(foreverClaims);
      renderForeverMine(foreverClaims);
      hydrateKeyStats(payload.profile, linkedCharacters).catch((error) => {
        console.warn("[profile] key stats hydrate failed:", error?.message || error);
      });
      setStatus(els.pictureStatus, "");
    } catch (error) {
      setStatus(els.pictureStatus, error?.message || "Failed to load profile", "error");
    }
  }

  async function loadPublicProfile(userId) {
    isPublicView = true;
    document.body.classList.add("profile-public-view");
    if (els.settingsTab) els.settingsTab.hidden = true;
    try {
      const res = await fetch(`/api/profile/public/${encodeURIComponent(userId)}`, {
        credentials: "include",
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || payload?.ok === false) throw new Error(payload?.error || "Profile not found");
      showAuthedState();
      lastProfile = payload.profile || null;
      const linkedCharacters = payload.linkedCharacters || [];
      const foreverClaims = payload.foreverClaims || [];
      foreverClaimsCache = foreverClaims;
      applyPictureToUI(payload.profile);
      applyHeroIdentity(payload.profile, linkedCharacters, foreverClaims);
      renderTbcList(linkedCharacters);
      renderForeverOverview(foreverClaims);
      renderForeverAchievementsSummary(payload.foreverAchievements || null, { publicView: true });
      if (els.badgesHost) {
        const badgeIds = (payload.badges || []).map((b) => b.id).filter(Boolean);
        if (!badgeIds.length) {
          els.badgesHost.innerHTML = `<p class="subtle">No TBC Archive badges on this profile yet.</p>`;
        } else {
          els.badgesHost.innerHTML = `<p class="subtle">${badgeIds.length} TBC Archive badge${
            badgeIds.length === 1 ? "" : "s"
          } earned.</p>
            <ul class="profile-tbc-list">${badgeIds
              .map((id) => `<li><code>${escapeHtml(id)}</code></li>`)
              .join("")}</ul>`;
          renderPublicTbcBadgePanel(badgeIds);
        }
      }
    } catch (error) {
      showLockedState();
      if (els.locked) {
        els.locked.hidden = false;
        els.locked.innerHTML = `<h3 class="section-title">Profile unavailable</h3><p class="subtle">${escapeHtml(
          error?.message || "Could not load profile"
        )}</p>`;
      }
    }
  }

  /**
   * Pull the user's row out of /active-roster so we can render Events,
   * Attendance %, Peak parse, and Guild rank tiles. The same payload feeds
   * Leaderboard, so this is essentially free (session-cached on hover).
   */
  function fetchActiveRosterOnce() {
    if (activeRosterPromise) return activeRosterPromise;
    const guildId = window.plbEventsRoster?.EVENTS_WCL_GUILD_ID || 817080;
    activeRosterPromise = fetch(
      `/api/wcl/guild/${guildId}/active-roster?limit=40&top=250&maxRhPastEvents=0`,
      { credentials: "include" },
    )
      .then((res) => (res.ok ? res.json() : { players: [] }))
      .catch(() => ({ players: [] }));
    return activeRosterPromise;
  }

  function findRosterRowForLinkedNames(rosterPayload, linkedCharacters, mainCharacterName) {
    const players = Array.isArray(rosterPayload?.players) ? rosterPayload.players : [];
    if (!players.length) return null;
    const plb = window.plbEventsRoster;
    const norm = (s) =>
      typeof plb?.rosterNameKey === "function"
        ? plb.rosterNameKey(s)
        : String(s || "").trim().toLowerCase();
    const wanted = new Set();
    if (mainCharacterName) wanted.add(norm(mainCharacterName));
    for (const cn of linkedCharacters || []) wanted.add(norm(cn));
    if (!wanted.size) return null;
    /* Prefer a player whose primary name matches the user's main character;
       fall back to any linked character match. */
    let fallback = null;
    for (const p of players) {
      const candidates = [
        norm(p?.characterName),
        norm(p?.name),
        ...(Array.isArray(p?.wclCharacters) ? p.wclCharacters.map(norm) : []),
      ].filter(Boolean);
      if (mainCharacterName && candidates.includes(norm(mainCharacterName))) return p;
      if (!fallback && candidates.some((c) => wanted.has(c))) fallback = p;
    }
    return fallback;
  }

  function pickPeakParseFromPlayer(player) {
    const ps = player?.parseSummaries;
    if (!ps || typeof ps !== "object") return { value: null, bracket: null };
    const role = String(player?.roleName || "").trim().toLowerCase();
    let bracket = "dps";
    if (role === "tank" || role === "tanks") bracket = "tank";
    else if (role === "healer" || role === "healers") bracket = "heal";
    let value = null;
    if (bracket === "heal") value = Number(ps.bestHeal || 0) || Number(ps.bestDps || 0) || null;
    else if (bracket === "tank") value = Number(ps.bestTank || 0) || Number(ps.bestDps || 0) || null;
    else value = Number(ps.bestDps || 0) || null;
    /* If the bracket-specific best is 0, fall back to whichever metric is highest. */
    if (!value) {
      const candidates = [Number(ps.bestDps || 0), Number(ps.bestHeal || 0), Number(ps.bestTank || 0)].filter(
        (n) => Number.isFinite(n) && n > 0,
      );
      value = candidates.length ? Math.max(...candidates) : null;
      if (value && !role) bracket = null;
    }
    return { value, bracket };
  }

  function setStatTile(name, text, title) {
    const node = els.keyStatsHost?.querySelector(`[data-stat="${name}"]`);
    if (!node) return;
    node.textContent = String(text ?? "—");
    if (title) {
      const card = node.closest(".profile-stat-card");
      if (card) card.setAttribute("title", title);
    }
  }

  function setStatTileHtml(name, html, title) {
    const node = els.keyStatsHost?.querySelector(`[data-stat="${name}"]`);
    if (!node) return;
    node.innerHTML = html || "—";
    if (title) {
      const card = node.closest(".profile-stat-card");
      if (card) card.setAttribute("title", title);
    }
  }

  function renderProfileRoleBadge(player) {
    if (!els.roleBadgeHost) return;
    if (!player || !window.plbEventsRoster?.rosterRoleIconHtml) {
      els.roleBadgeHost.hidden = true;
      els.roleBadgeHost.innerHTML = "";
      return;
    }
    const roleBadge = window.plbEventsRoster.rosterRoleIconHtml(player, {
      hideLabel: true,
      className: "role-badge-group-token profile-role-badge-token",
    });
    const crafterRoleBadges = window.plbEventsRoster.rosterPugMasterCrafterBadgesHtml
      ? window.plbEventsRoster.rosterPugMasterCrafterBadgesHtml(player, {
          className: "role-badge-group-token profile-role-badge-token",
        })
      : "";
    els.roleBadgeHost.innerHTML = `
      <div class="role-badge-group profile-role-badge-group">
        <span class="role-badge-group-label">Role</span>
        <div class="role-badge-group-items">${roleBadge}${crafterRoleBadges}</div>
      </div>`;
    els.roleBadgeHost.hidden = false;
  }

  async function hydrateKeyStats(profile, linkedCharacters) {
    if (!els.keyStatsHost) return;
    const rosterPayload = await fetchActiveRosterOnce();
    const player = findRosterRowForLinkedNames(
      rosterPayload,
      linkedCharacters,
      profile?.mainCharacterName,
    );
    const recentCap = Number(rosterPayload?.attendanceScope?.recentRaidCap || 6);

    if (!player) {
      setStatTile("events", "—", "No Warcraft Logs row matched your linked characters yet.");
      setStatTile("attendance", "—");
      setStatTile("peak-parse", "—");
      setStatTile(
        "guild-rank",
        "—",
        "Guild rank is set in Identity Management — ask an admin to map your Discord ID.",
      );
      renderProfileRoleBadge(null);
      return;
    }

    const events = Number(player.wclEventCount ?? player.rhPastEventCount ?? 0);
    setStatTile(
      "events",
      events > 0 ? events.toString() : "0",
      "Distinct guild raid reports on Warcraft Logs (admin-curated event scope).",
    );

    const attendance = Number(player.attendanceRate);
    setStatTile(
      "attendance",
      Number.isFinite(attendance) && attendance > 0 ? `${Math.round(attendance)}%` : "—",
      `Last ${recentCap} 25-player raids: ${Number(player.raidsAttended || 0)}/${recentCap}.`,
    );

    const { value: peakValue, bracket } = pickPeakParseFromPlayer(player);
    const bracketLabel = bracket === "heal" ? "HPS" : bracket === "tank" ? "Tank DPS" : "DPS";
    setStatTile(
      "peak-parse",
      peakValue != null ? `${Math.round(peakValue)}%` : "—",
      peakValue != null
        ? `Best single-boss percentile across the tracked window (${bracketLabel}).`
        : "No WCL parse in the tracked window yet.",
    );

    const plb = window.plbEventsRoster;
    const role = plb?.effectiveGuildRole ? plb.effectiveGuildRole(player) : null;
    const rank = role?.displayLabel || String(player.guildRole || "").trim() || "Peon";
    const roleHtml = plb?.rosterRoleIconHtml
      ? plb.rosterRoleIconHtml(player, { className: "profile-role-token" })
      : escapeHtml(rank);
    setStatTileHtml(
      "guild-rank",
      roleHtml,
      role?.source === "attendance"
        ? "Attendance based role from tracked Warcraft Logs raids."
        : "Assigned role from Identity Management.",
    );
    renderProfileRoleBadge(player);
  }

  async function uploadPictureBlob(blob) {
    if (!blob) return;
    if (!ALLOWED_MIME.has(blob.type)) {
      setStatus(els.pictureStatus, "Pick a JPEG, PNG, WebP, or GIF image.", "error");
      return;
    }
    if (blob.size > MAX_BYTES) {
      setStatus(els.pictureStatus, "That image is over the 4 MB limit.", "error");
      return;
    }
    setStatus(els.pictureStatus, "Uploading…", "busy");
    try {
      const res = await fetch("/api/profile/me/picture", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": blob.type },
        body: blob,
      });
      const payload = await res.json();
      if (!res.ok || !payload?.ok) throw new Error(payload?.error || "Upload failed");
      lastProfile = payload.profile;
      applyPictureToUI(payload.profile);
      // Bust the leaderboard / Hall of Fame session caches so the next
      // navigation re-fetches active-roster + profile pictures and the
      // newly-uploaded avatar replaces the class crest immediately.
      try {
        window.plbSessionApiCache?.clearAll();
      } catch {
        /* ignore */
      }
      setStatus(els.pictureStatus, "Saved. It will replace your class crest across the site.", "success");
    } catch (error) {
      setStatus(els.pictureStatus, error?.message || "Upload failed", "error");
    }
  }

  async function removePicture() {
    setStatus(els.pictureStatus, "Removing…", "busy");
    try {
      const res = await fetch("/api/profile/me/picture", {
        method: "DELETE",
        credentials: "include",
      });
      const payload = await res.json();
      if (!res.ok || !payload?.ok) throw new Error(payload?.error || "Failed to remove picture");
      lastProfile = payload.profile;
      applyPictureToUI(payload.profile);
      try {
        window.plbSessionApiCache?.clearAll();
      } catch {
        /* ignore */
      }
      setStatus(els.pictureStatus, "Picture removed.", "success");
    } catch (error) {
      setStatus(els.pictureStatus, error?.message || "Failed to remove picture", "error");
    }
  }

  async function saveMainCharacter() {
    const value = String(els.mainSelect.value || "").trim();
    els.mainSaveBtn.disabled = true;
    els.mainHint.textContent = "Saving…";
    try {
      const res = await fetch("/api/profile/me/main-character", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mainCharacterName: value }),
      });
      const payload = await res.json();
      if (!res.ok || !payload?.ok) throw new Error(payload?.error || "Failed to save main character");
      lastProfile = payload.profile;
      savedMainCharacterName = payload?.profile?.mainCharacterName || "";
      els.mainHint.textContent = savedMainCharacterName
        ? `Main character set to ${savedMainCharacterName}.`
        : "Main character cleared.";
    } catch (error) {
      els.mainHint.textContent = error?.message || "Failed to save";
      els.mainSaveBtn.disabled = false;
    }
  }

  async function renderPublicTbcBadgePanel(earnedIds) {
    const ui = badgeCatalogUi();
    if (!ui || !els.badgesHost) return;
    try {
      const res = await fetch("/api/badge-tooltips", { credentials: "include" });
      if (!res.ok) return;
      const payload = await res.json();
      const categories = (Array.isArray(payload?.categories) ? payload.categories : []).filter(
        (cat) => (cat.badges || []).length > 0
      );
      if (!categories.length) return;
      els.badgesHost.innerHTML = ui.renderPhasedBadgePanel(categories, earnedIds, {
        includeMeta: true,
        panelClass: "profile-badges-phased",
        title: "TBC Archive badges",
      });
      ui.wirePhaseTabs(els.badgesHost);
    } catch {
      /* keep the plain id list */
    }
  }

  async function loadBadges() {
    if (!els.badgesHost) return;
    const plb = window.plbEventsRoster;
    try {
      const [badgeRes, tooltipRes] = await Promise.all([
        fetch("/api/profile/me/badges", { credentials: "include" }),
        fetch("/api/badge-tooltips", { credentials: "include" }),
      ]);
      if (badgeRes.status === 401) {
        els.badgesHost.innerHTML = '<p class="subtle">Sign in to view your badges.</p>';
        return;
      }
      const payload = await badgeRes.json();
      if (!payload?.ok) throw new Error(payload?.error || "Failed to load badges");
      window.plbAchievementBadgeCombos = Array.isArray(payload?.combos) ? payload.combos : [];
      const achievementCategories = Array.isArray(payload.categories) ? payload.categories : [];
      const tooltipPayload = tooltipRes.ok ? await tooltipRes.json() : { categories: [] };
      const fullCategories = Array.isArray(tooltipPayload?.categories)
        ? tooltipPayload.categories.filter((cat) => (cat.badges || []).length > 0)
        : achievementCategories;
      profileBadgePanelCategories = fullCategories.length ? fullCategories : achievementCategories;
      profileRecentBadgeIds = Array.isArray(payload.recentBadgeIds) ? payload.recentBadgeIds : [];
      for (const cat of achievementCategories) {
        for (const b of cat.badges || []) {
          if (b?.earned && b?.isRecent && b?.id) profileRecentBadgeIds.push(b.id);
        }
      }
      profileRecentBadgeIds = [...new Set(profileRecentBadgeIds.map((id) => String(id || "").trim()).filter(Boolean))];
      if (!profileBadgePanelCategories.length) {
        els.badgesHost.innerHTML = '<p class="subtle">No badges defined yet.</p>';
        return;
      }
      const lazyBadgeIds = Array.isArray(payload.lazyBadges) ? payload.lazyBadges : [];
      const earnedIds = new Set();
      for (const cat of achievementCategories) {
        for (const b of cat.badges || []) {
          if (b?.earned && b?.id) earnedIds.add(b.id);
        }
      }
      const linkedCharacters = Array.isArray(payload.linkedCharacters) ? payload.linkedCharacters : [];
      try {
        const rosterPayload = await fetchActiveRosterOnce();
        const rosterPlayer = findRosterRowForLinkedNames(
          rosterPayload,
          linkedCharacters,
          lastProfile?.mainCharacterName || savedMainCharacterName || null,
        );
        if (rosterPlayer && plb && typeof plb.earnedGuildBadgeIdsForPlayer === "function") {
          for (const id of plb.earnedGuildBadgeIdsForPlayer(rosterPlayer)) earnedIds.add(id);
        }
      } catch {
        /* guild tab still renders locked tiles without roster */
      }
      const ui = badgeCatalogUi();
      if (ui) {
        els.badgesHost.innerHTML = ui.renderPhasedBadgePanel(profileBadgePanelCategories, [...earnedIds], {
          includeMeta: true,
          panelClass: "profile-badges-phased",
          title: "TBC Archive badges",
          lazyBadgeIds,
          recentBadgeIds: profileRecentBadgeIds,
        });
        ui.wirePhaseTabs(els.badgesHost);
      } else {
        els.badgesHost.innerHTML = profileBadgePanelCategories
          .map((cat) => renderBadgeCategoryHtml(cat, lazyBadgeIds))
          .join("");
      }

      // Lazy second-pass: re-run the leaderboard's badge matchers against the
      // user's linked WoW characters so iron-attendance / parsing-ceiling /
      // most-deaths-last-6 / best-time-participant + the achievements scanned
      // by name (HoF, first clears) all light up — even when the server-side
      // resolver missed them (e.g. linked names not present on the Identity
      // Management row, cold WCL cache, etc.).
      if (lazyBadgeIds.length) {
        const wclWarmup =
          plb && typeof plb.loadWclAttendanceForEvents === "function"
            ? plb.loadWclAttendanceForEvents({ skipCache: true }).catch((error) => {
                console.warn("[profile] WCL fallback failed:", error?.message || error);
              })
            : Promise.resolve();
        resolveBadgesClientSide(linkedCharacters, achievementCategories, wclWarmup).catch(() => {
          finalizeLazyBadgeCategoriesUI();
        });
      }
    } catch (error) {
      els.badgesHost.innerHTML = `<p class="subtle is-error">${escapeHtml(error?.message || "Failed to load badges")}</p>`;
    }
  }

  function renderBadgeCategoryHtml(cat, lazyBadgeIds) {
    const ui = badgeCatalogUi();
    if (!ui) return "";
    return ui.renderBadgeCategoryHtml(cat, lazyBadgeIds);
  }

  /**
   * Run the leaderboard's badge matchers against the user's linked characters.
   * Each `linkedCharacters` entry is treated as a possible identity for the
   * user — we OR the results so any character hitting a matcher unlocks the
   * badge. After resolution, swap tile classes from `is-locked` to `is-earned`
   * and update each category's "x / total" meter.
   */
  async function resolveBadgesClientSide(linkedCharacters, serverCategories, wclPrefetch) {
    const plb = window.plbEventsRoster;
    if (!plb || typeof plb.loadWclAttendanceForEvents !== "function") return;
    const names = (linkedCharacters || []).map((s) => String(s || "").trim()).filter(Boolean);
    if (!names.length) {
      // Even with no linked characters, drop the "resolving…" placeholders so
      // the meter doesn't sit stuck on "resolving…" forever for a brand-new
      // user without an Identity Management row.
      finalizeLazyBadgeCategoriesUI();
      return;
    }

    /* Prefer the prefetch promise kicked off by `loadBadges` so we don't fire
       a second WCL fan-out. Fall back to a fresh load if the caller didn't
       pre-warm (e.g. a future caller). */
    if (wclPrefetch && typeof wclPrefetch.then === "function") {
      await wclPrefetch;
    } else {
      await plb.loadWclAttendanceForEvents({ skipCache: true });
    }

    const resolvers = {
      "best-time-participant": plb.playerEarnedBestTimeParticipantBadge,
      "hall-of-fame": plb.playerEarnedHallOfFameMvpBadge,
      "most-deaths-last-6-raids": plb.playerEarnedMostDeathsLastSixBadge,
      "iron-attendance": plb.playerEarnedIronAttendanceBadge,
      "best-parse-overall-raid": plb.playerEarnedBestParseOverallRaidBadge,
      "parsing-ceiling": plb.playerEarnedParsingCeilingBadge,
      "kara-first-time-clear": plb.playerEarnedFirstClearKaraBadge,
      "gruul-first-time-clear": plb.playerEarnedFirstClearGruulBadge,
      "magtheridon-first-time-clear": plb.playerEarnedFirstClearMagBadge,
      "raids-with-guild-5": (p) => plb.playerEarnedRaidsWithGuildMilestone(p, 5),
      "raids-with-guild-10": (p) => plb.playerEarnedRaidsWithGuildMilestone(p, 10),
      "raids-with-guild-25": (p) => plb.playerEarnedRaidsWithGuildMilestone(p, 25),
      "raids-with-guild-50": (p) => plb.playerEarnedRaidsWithGuildMilestone(p, 50),
      "raids-with-guild-100": (p) => plb.playerEarnedRaidsWithGuildMilestone(p, 100),
      "aoe-cleave":
        typeof plb.playerEarnedSpecificEventBadge === "function"
          ? (p) => plb.playerEarnedSpecificEventBadge(p, "aoe-cleave")
          : () => false,
      "ssc-first-event":
        typeof plb.playerEarnedSpecificEventBadge === "function"
          ? (p) => plb.playerEarnedSpecificEventBadge(p, "ssc-first-event")
          : () => false,
      "ssc-first-clear":
        typeof plb.playerEarnedSpecificEventBadge === "function"
          ? (p) => plb.playerEarnedSpecificEventBadge(p, "ssc-first-clear")
          : () => false,
      "tk-first-kael-kill":
        typeof plb.playerEarnedSpecificEventBadge === "function"
          ? (p) => plb.playerEarnedSpecificEventBadge(p, "tk-first-kael-kill")
          : () => false,
      "ssc-0611-2026":
        typeof plb.playerEarnedSpecificEventBadge === "function"
          ? (p) => plb.playerEarnedSpecificEventBadge(p, "ssc-0611-2026")
          : () => false,
      "tk-0730-2026":
        typeof plb.playerEarnedSpecificEventBadge === "function"
          ? (p) => plb.playerEarnedSpecificEventBadge(p, "tk-0730-2026")
          : () => false,
      "hyjal-first-clear":
        typeof plb.playerEarnedSpecificEventBadge === "function"
          ? (p) => plb.playerEarnedSpecificEventBadge(p, "hyjal-first-clear")
          : () => false,
      "bt-first-illidan-kill":
        typeof plb.playerEarnedSpecificEventBadge === "function"
          ? (p) => plb.playerEarnedSpecificEventBadge(p, "bt-first-illidan-kill")
          : () => false,
    };

    // Synthetic "player" — feeding the user's primary linked name as
    // characterName + every linked name as wclCharacters covers both code
    // paths in `attendanceLookupNameCandidates` / `playerMatchesAchievementNameSet`.
    const synthPlayer = {
      characterName: names[0],
      name: names[0],
      wclCharacters: names.slice(),
    };
    const attRow =
      typeof plb.attendanceRowForRosterPlayerResolved === "function"
        ? plb.attendanceRowForRosterPlayerResolved(synthPlayer)
        : null;
    let rosterPlayer = null;
    try {
      const guildId = window.plbEventsRoster?.EVENTS_WCL_GUILD_ID || 817080;
      const res = await fetch(
        `/api/wcl/guild/${guildId}/active-roster?limit=40&top=250&maxRhPastEvents=0&_badgeBust=${Date.now()}`,
        { credentials: "include", cache: "no-store" },
      );
      const rosterPayload = res.ok ? await res.json() : { players: [] };
      rosterPlayer = findRosterRowForLinkedNames(
        rosterPayload,
        linkedCharacters,
        lastProfile?.mainCharacterName || null,
      );
    } catch {
      rosterPlayer = null;
    }

    const synthPlayerMerged = {
      ...synthPlayer,
      wclEventCount: attRow?.wclEventCount,
      rhPastEventCount: attRow?.rhPastEventCount,
      ...(Array.isArray(rosterPlayer?.specificEventBadges)
        ? { specificEventBadges: rosterPlayer.specificEventBadges }
        : {}),
    };

    const earnedFromClient = new Set();
    if (rosterPlayer && typeof plb.earnedGuildBadgeIdsForPlayer === "function") {
      for (const id of plb.earnedGuildBadgeIdsForPlayer(rosterPlayer)) earnedFromClient.add(id);
    }
    for (const [badgeId, fn] of Object.entries(resolvers)) {
      if (typeof fn !== "function") continue;
      try {
        if (fn(synthPlayerMerged)) earnedFromClient.add(badgeId);
      } catch {
        /* one bad matcher shouldn't kill the rest */
      }
    }

    // Server-side resolution wins where it already says "earned"; client
    // resolution is additive (it only ever upgrades a tile from locked → earned).
    const serverEarnedIds = new Set();
    for (const cat of serverCategories || []) {
      for (const b of cat.badges || []) {
        if (b?.earned && b?.id) serverEarnedIds.add(b.id);
      }
    }

    if (!els.badgesHost) return;
    const tiles = els.badgesHost.querySelectorAll("[data-badge-id]");
    tiles.forEach((tile) => {
      const id = tile.getAttribute("data-badge-id") || "";
      const img = tile.querySelector("img");
      const badgeName = img?.getAttribute("alt") || id;
      const currentTitle = String(tile.getAttribute("aria-label") || "");
      const description = currentTitle.includes(" — ") ? currentTitle.slice(currentTitle.indexOf(" — ") + 3) : "";
      const accessibleLabel = `${badgeName}${description ? ` — ${description}` : ""}`;

      const isEarnedNow = serverEarnedIds.has(id) || earnedFromClient.has(id);

      if (isEarnedNow) {
        if (tile.classList.contains("is-earned")) return;
        tile.classList.remove("is-locked");
        tile.classList.add("is-earned");
        tile.setAttribute("aria-label", accessibleLabel);
        return;
      }

      if (tile.classList.contains("is-earned")) {
        tile.classList.remove("is-earned");
        tile.classList.add("is-locked");
        tile.setAttribute("aria-label", accessibleLabel);
      }
    });

    finalizeLazyBadgeCategoriesUI();
  }

  /**
   * Replace the "resolving…" indicator on lazy categories with the real
   * `earned / total` count and remove the temporary hint text. Also recounts
   * meters on every category so first-clear / milestone tiles stay in sync
   * after client-side resolution.
   */
  function finalizeLazyBadgeCategoriesUI() {
    if (!els.badgesHost) return;
    const categories = els.badgesHost.querySelectorAll(".profile-badge-category");
    categories.forEach((cat) => {
      const total = cat.querySelector(".profile-badge-category-meter")?.getAttribute("data-meter-total");
      const earned = cat.querySelectorAll(".profile-badge-tile.is-earned").length;
      const meter = cat.querySelector(".profile-badge-category-meter");
      if (meter && total != null) meter.textContent = `${earned} / ${total}`;
      cat.classList.remove("is-resolving");
      const hint = cat.querySelector(".profile-badge-resolving-hint");
      if (hint) hint.remove();
    });
  }

  function bindUI() {
    if (!els.drop || !els.fileInput) return;

    els.chooseBtn?.addEventListener("click", () => els.fileInput.click());
    els.drop.addEventListener("click", (event) => {
      // Don't trigger the file picker when the user clicks inside the buttons row below.
      if (event.target instanceof HTMLElement && event.target.closest(".profile-picture-actions")) return;
      els.fileInput.click();
    });
    els.drop.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        els.fileInput.click();
      }
    });
    els.fileInput.addEventListener("change", () => {
      const file = els.fileInput.files?.[0];
      if (file) uploadPictureBlob(file);
      els.fileInput.value = "";
    });

    ["dragenter", "dragover"].forEach((evt) =>
      els.drop.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        els.drop.classList.add("is-drag-over");
      })
    );
    ["dragleave", "drop"].forEach((evt) =>
      els.drop.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        els.drop.classList.remove("is-drag-over");
      })
    );
    els.drop.addEventListener("drop", (event) => {
      const file = event.dataTransfer?.files?.[0];
      if (file) uploadPictureBlob(file);
    });

    els.removeBtn?.addEventListener("click", () => removePicture());

    els.mainSelect?.addEventListener("change", () => {
      const value = String(els.mainSelect.value || "").trim();
      els.mainSaveBtn.disabled = value === (savedMainCharacterName || "");
    });
    els.mainSaveBtn?.addEventListener("click", () => saveMainCharacter());

    els.foreverSearch?.addEventListener("input", () => renderForeverAvailable(foreverAvailableCache));
    const onForeverClaimClick = (event) => {
      const btn = event.target.closest("[data-forever-claim]");
      if (!btn) return;
      const role = btn.getAttribute("data-forever-claim") || "twink";
      const characterName = btn.getAttribute("data-character-name") || "";
      if (!characterName) return;
      claimForeverCharacter(characterName, role);
    };
    els.foreverAvailable?.addEventListener("click", onForeverClaimClick);
    els.foreverSuggestions?.addEventListener("click", onForeverClaimClick);
    els.foreverMine?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-forever-action]");
      if (!btn) return;
      const action = btn.getAttribute("data-forever-action");
      const nameKey = btn.getAttribute("data-name-key") || "";
      if (!nameKey) return;
      if (action === "set-main") setForeverMain(nameKey);
      if (action === "release") releaseForeverClaim(nameKey);
    });

  }

  async function init() {
    bindUI();
    bindSubnav();
    if (publicUserId) {
      await loadPublicProfile(publicUserId);
      return;
    }
    const authed = await fetchAuthState();
    if (!authed) {
      showLockedState();
      return;
    }
    await Promise.all([
      loadProfile(),
      loadBadges(),
      loadForeverClaimsAvailable(),
      loadForeverAchievements(),
    ]);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
