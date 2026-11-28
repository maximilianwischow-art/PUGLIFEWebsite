const statusEl = document.getElementById("dfStatus");
const listEl = document.getElementById("dfList");
const refreshEl = document.getElementById("dfRefresh");

const ROLE_LABEL = { tank: "Tank", heal: "Heal", dps: "DPS" };
const itemMeta = new Map();
let latestPayload = null;

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function classToken(classId) {
  const id = String(classId || "").toLowerCase();
  return /^[a-z]+$/.test(id) ? id : "";
}

function tierLabel(tier) {
  if (tier === "prebis") return "Pre-BiS";
  if (tier === "optional") return "Optional";
  return "BiS";
}

function itemIdsIn(payload) {
  const ids = new Set();
  for (const dungeon of payload?.dungeons || []) {
    for (const seat of [...(dungeon.party || []), ...(dungeon.alternates || [])]) {
      for (const item of seat.items || []) {
        const id = Number(item?.itemId) || 0;
        if (id > 0) ids.add(id);
      }
    }
  }
  return [...ids];
}

function itemTier(item) {
  if (item?.tier === "prebis") return "prebis";
  if (item?.tier === "optional") return "optional";
  return "bis";
}

function itemMarkup(item) {
  const id = Number(item?.itemId) || 0;
  const meta = itemMeta.get(id);
  const quality = Number.isInteger(meta?.quality) ? ` q${meta.quality}` : "";
  const icon = meta?.icon
    ? `<img class="loot-item-icon df-item-icon" src="${esc(meta.icon)}" alt="" width="28" height="28" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
    : `<span class="loot-item-icon loot-item-icon--fallback df-item-icon" aria-hidden="true"></span>`;
  const tip = id > 0 ? ` data-loot-item-id="${id}"` : "";
  return `<li class="df-item"${tip}>${icon}<span class="df-item-name${quality}">${esc(item?.name || meta?.name || "Unknown item")}</span></li>`;
}

function itemsMarkup(items) {
  const groups = ["bis", "prebis", "optional"]
    .map((tier) => ({ tier, items: (items || []).filter((item) => itemTier(item) === tier) }))
    .filter((group) => group.items.length);
  return `<div class="df-loot">${groups
    .map(
      (group) =>
        `<section class="df-tier-group"><h5 class="df-tier is-${group.tier}">${tierLabel(group.tier)}</h5><ul class="df-items">${group.items.map(itemMarkup).join("")}</ul></section>`
    )
    .join("")}</div>`;
}

function seatMarkup(seat) {
  const role = ROLE_LABEL[seat?.role] || "Open";
  if (seat?.open) {
    return `<article class="df-seat">
      <p class="df-role">${esc(role)}</p>
      <p class="df-note">Open</p>
    </article>`;
  }
  const token = classToken(seat.classId);
  const spec = seat.specName ? `<p class="df-spec">${esc(seat.specName)}</p>` : "";
  const body = seat.noLoot
    ? `<p class="df-note">No loot here</p>`
    : itemsMarkup(seat.items);
  return `<article class="df-seat">
    <p class="df-role">${esc(role)}</p>
    <p class="glb-class class-${token}">${esc(seat.name || "Unknown")}</p>
    ${spec}
    ${body}
  </article>`;
}

function dungeonMarkup(dungeon) {
  const people = Number(dungeon.overlap) || 0;
  const pieces = Number(dungeon.pieces) || 0;
  const pieceLabel = pieces === 1 ? "piece" : "pieces";
  const personLabel = people === 1 ? "character still needs loot" : "characters still need loot";
  const alternates = Array.isArray(dungeon.alternates) ? dungeon.alternates : [];
  const alternateBlock = alternates.length
    ? `<div class="df-alternates">
        <h4 class="df-alt-title">Also need loot</h4>
        <div class="df-party">${alternates.map(seatMarkup).join("")}</div>
      </div>`
    : "";
  return `<section class="card surface-elevated df-card">
    <div class="df-card-head">
      <h3 class="df-card-title">${esc(dungeon.name || "Dungeon")}</h3>
      <p class="df-overlap">${people} ${personLabel} · ${pieces} ${pieceLabel}</p>
    </div>
    <div class="df-party">${(dungeon.party || []).map(seatMarkup).join("")}</div>
    ${alternateBlock}
  </section>`;
}

function bindItemTips() {
  if (!window.WowItemTooltip?.bindLootTooltipHandlers) return;
  window.WowItemTooltip.bindLootTooltipHandlers(listEl, (id) => itemMeta.get(Number(id)));
  listEl.querySelectorAll("img.df-item-icon").forEach((img) => {
    img.addEventListener("error", () => {
      const fallback = document.createElement("span");
      fallback.className = "loot-item-icon loot-item-icon--fallback df-item-icon";
      fallback.setAttribute("aria-hidden", "true");
      img.replaceWith(fallback);
    });
  });
}

function render(payload) {
  latestPayload = payload;
  const dungeons = Array.isArray(payload?.dungeons) ? payload.dungeons : [];
  const count = Number(payload?.characters) || 0;
  if (!dungeons.length) {
    statusEl.textContent = count
      ? `Checked ${count} level 60 characters. None still share a dungeon BiS or Pre-BiS drop.`
      : "No level 60 characters on the roster.";
    listEl.replaceChildren();
    return;
  }
  statusEl.textContent = `${dungeons.length} dungeons · ${count} level 60 characters`;
  listEl.innerHTML = dungeons.map(dungeonMarkup).join("");
  bindItemTips();
}

async function loadItemMeta(payload) {
  const missing = itemIdsIn(payload).filter((id) => !itemMeta.has(id));
  for (let index = 0; index < missing.length; index += 80) {
    const chunk = missing.slice(index, index + 80);
    const response = await fetch(`/api/wow-forever/items?ids=${encodeURIComponent(chunk.join(","))}`);
    const body = await response.json().catch(() => null);
    if (!response.ok || !body?.ok) return;
    for (const row of body.items || []) {
      const id = Number(row?.itemId) || 0;
      if (id > 0) itemMeta.set(id, row);
    }
  }
  if (latestPayload === payload) render(payload);
}

async function load(refresh) {
  refreshEl.disabled = true;
  statusEl.textContent = "Checking BiS lists and worn gear…";
  try {
    const response = await fetch(`/api/wow-forever/dungeon-finder${refresh ? "?refresh=1" : ""}`);
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) throw new Error(payload?.error || "Failed to build dungeon groups");
    render(payload);
    loadItemMeta(payload).catch(() => {});
  } catch (error) {
    statusEl.textContent = error?.message || "Failed to build dungeon groups";
    listEl.replaceChildren();
  } finally {
    refreshEl.disabled = false;
  }
}

refreshEl.addEventListener("click", () => load(true));
load(false);
