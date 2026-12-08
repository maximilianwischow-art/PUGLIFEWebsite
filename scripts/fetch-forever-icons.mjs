#!/usr/bin/env node
/**
 * Download self-hosted WoW icons for Forever badges + guild challenges.
 *
 *   node scripts/fetch-forever-icons.mjs [--force]
 *
 * Source: Wowhead icon CDN (56x56 "large"). Each slot lists candidate textures in
 * preference order; the first one that returns 200 + image/* and is not already
 * used by another slot wins. Choices are recorded in chosen.json next to the icons.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "public", "images", "forever-icons");
const CHOSEN_PATH = join(OUT_DIR, "chosen.json");
const CDN = "https://wow.zamimg.com/images/wow/icons/large";
const FORCE = process.argv.includes("--force");

/** slot -> candidate texture names, preference order. Slot order matters for de-duplication. */
const MANIFEST = {
  // Account badges
  "forever-linked": ["achievement_reputation_08", "inv_letter_02", "inv_misc_note_01"],
  "forever-main-claimed": ["achievement_character_human_male", "inv_misc_head_human_01"],
  "forever-level-30": ["achievement_level_30", "achievement_level_20"],
  "forever-level-60": ["achievement_level_60", "achievement_level_70"],
  "forever-prof-150": ["inv_misc_wrench_01", "inv_misc_gear_01", "trade_engineering"],
  "forever-prof-300": ["trade_blacksmithing", "inv_hammer_20", "inv_hammer_12"],
  "forever-dual-prof": ["inv_gizmo_02", "inv_misc_gear_08"],
  "forever-rank-member": ["inv_shirt_guildtabard_01", "inv_misc_tabardpvp_01"],
  "forever-rank-veteran": ["inv_bannerpvp_02", "achievement_pvp_a_a"],

  // Guild challenges (challenge-<metric>)
  "challenge-memberCount": ["inv_misc_groupneedmore", "achievement_guildperk_everybodysfriend", "spell_holy_prayerofspirit"],
  "challenge-level60Count": ["ability_warrior_rallyingcry", "spell_holy_summonchampion", "achievement_level_70"],
  "challenge-linkedCount": ["inv_letter_15", "inv_misc_note_01", "inv_letter_02"],
  "challenge-classesAt60": ["spell_holy_championsbond", "achievement_general"],
  "challenge-racesAt60": ["achievement_character_dwarf_male", "achievement_character_gnome_female"],
  "challenge-professionCaps": ["achievement_guildperk_workingovertime", "trade_blacksmithing", "inv_hammer_20"],
  "challenge-secondaryCaps": ["inv_misc_food_15", "trade_fishing", "spell_holy_sealofsacrifice"],
  "challenge-achievementsEarned": ["achievement_general", "inv_misc_book_09", "inv_misc_book_11"],
  "challenge-legendCount": ["achievement_dungeon_heroic_gloryoftheraider", "inv_crown_02", "inv_crown_01"],
};

function loadChosen() {
  if (!existsSync(CHOSEN_PATH)) return {};
  try {
    return JSON.parse(readFileSync(CHOSEN_PATH, "utf8")) || {};
  } catch {
    return {};
  }
}

async function tryDownload(texture) {
  const url = `${CDN}/${texture}.jpg`;
  try {
    const res = await fetch(url);
    const type = res.headers.get("content-type") || "";
    if (res.status !== 200 || !type.startsWith("image/")) {
      return { ok: false, reason: `${res.status} ${type || "no content-type"}` };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) return { ok: false, reason: "empty body" };
    return { ok: true, buf };
  } catch (err) {
    return { ok: false, reason: err?.message || String(err) };
  }
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const chosen = FORCE ? {} : loadChosen();
  const used = new Set();
  const failed = [];

  for (const slot of Object.keys(MANIFEST)) {
    const file = join(OUT_DIR, `${slot}.jpg`);
    if (!FORCE && existsSync(file)) {
      if (chosen[slot]) used.add(chosen[slot]);
      console.log(`skip   ${slot} (exists${chosen[slot] ? `: ${chosen[slot]}` : ""})`);
    }
  }

  for (const [slot, candidates] of Object.entries(MANIFEST)) {
    const file = join(OUT_DIR, `${slot}.jpg`);
    if (!FORCE && existsSync(file)) continue;

    let picked = null;
    for (const texture of candidates) {
      if (used.has(texture)) {
        console.log(`  dup  ${slot}: ${texture} already used, trying next`);
        continue;
      }
      const result = await tryDownload(texture);
      if (!result.ok) {
        console.log(`  miss ${slot}: ${texture} (${result.reason})`);
        continue;
      }
      writeFileSync(file, result.buf);
      picked = texture;
      break;
    }

    if (picked) {
      used.add(picked);
      chosen[slot] = picked;
      console.log(`ok     ${slot} <- ${picked}`);
    } else {
      failed.push(slot);
      console.warn(`FAIL   ${slot}: no candidate available`);
    }
  }

  writeFileSync(CHOSEN_PATH, `${JSON.stringify(chosen, null, 2)}\n`);
  if (failed.length) {
    console.error(`\n${failed.length} slot(s) without an icon: ${failed.join(", ")}`);
    process.exitCode = 1;
  }
}

main();
