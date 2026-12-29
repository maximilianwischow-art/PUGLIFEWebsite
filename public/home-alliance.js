/* Home — Bulwark guild progress band */
(function () {
  "use strict";

  var ENDPOINT = "/api/wow-forever/guild-progress";
  var ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
  var TYPE_LABEL = { tier: "Tier", challenge: "Challenge", level60: "Level 60" };
  var TYPE_ICON = { tier: "\u2726", challenge: "\u2713", level60: "\u2191" };

  var band = document.getElementById("guild-progress");
  if (!band) return;

  function $(name) {
    return band.querySelector('[data-gp="' + name + '"]');
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function num(value) {
    var n = Number(value);
    return isFinite(n) ? n : 0;
  }

  function fmt(value) {
    return num(value).toLocaleString("en-GB");
  }

  function roman(index) {
    var n = num(index);
    return ROMAN[n] || String(n);
  }

  function safePath(path) {
    var p = String(path || "");
    return /^\/[\w\-./]*$/.test(p) ? p : "";
  }

  function tierName(tier) {
    if (!tier) return "";
    return "Phase " + roman(tier.index) + " \u00b7 " + (tier.name || "");
  }

  function relTime(value) {
    var t = new Date(value).getTime();
    if (!isFinite(t)) return "";
    var diff = Math.max(0, Date.now() - t) / 1000;
    if (diff < 60) return "just now";
    var units = [
      [60, "minute"],
      [60, "hour"],
      [24, "day"],
      [7, "week"],
      [4.35, "month"],
      [12, "year"],
    ];
    var amount = diff;
    var label = "second";
    for (var i = 0; i < units.length; i++) {
      if (amount < units[i][0]) break;
      amount /= units[i][0];
      label = units[i][1];
    }
    var n = Math.floor(amount);
    return n + " " + label + (n === 1 ? "" : "s") + " ago";
  }

  band.addEventListener(
    "error",
    function (event) {
      var img = event.target;
      if (!img || img.tagName !== "IMG" || !img.parentNode) return;
      if (!img.parentNode.classList.contains("plb-wow-icon")) return;
      img.hidden = true;
      img.parentNode.classList.add("is-missing");
    },
    true
  );

  function hide() {
    band.hidden = true;
    band.removeAttribute("aria-busy");
  }

  function renderTier(data) {
    var tiers = Array.isArray(data.tiers) ? data.tiers : [];
    var tierInfo = data.tier || {};
    var current = tierInfo.current;
    var next = tierInfo.next;
    var maxTier = num(tierInfo.maxTier) || 5;
    var currentFull = null;
    var nextFull = null;
    tiers.forEach(function (t) {
      if (current && t.index === current.index) currentFull = t;
      if (next && t.index === next.index) nextFull = t;
    });

    var crest = $("crest");
    var crestSrc = safePath((current && current.crest) || (next && next.crest));
    if (crestSrc) {
      crest.addEventListener("error", function () {
        crest.hidden = true;
        $("crestwrap").classList.add("is-missing");
      });
      crest.src = crestSrc;
      $("crestwrap").hidden = false;
      $("numeral").textContent = roman((current || next).index);
      if (!current) $("crestwrap").classList.add("is-locked");
    }

    $("title").textContent = current ? tierName(current) : "Unranked guild";
    $("motto").textContent =
      (currentFull && currentFull.motto) ||
      (current ? "" : "Complete the first guild challenges to raise the banner.");

    var unlocked = current ? num(current.index) : tiers.filter(function (t) {
      return t.unlocked;
    }).length;
    var segs = "";
    for (var i = 1; i <= maxTier; i++) {
      segs += '<span class="' + (i <= unlocked ? "is-on" : "") + '"></span>';
    }
    var meter = $("meter");
    meter.innerHTML = segs;
    meter.removeAttribute("aria-hidden");
    meter.setAttribute("role", "img");
    meter.setAttribute("aria-label", unlocked + " of " + maxTier + " campaign phases unlocked");

    var nextEl = $("next");
    if (!next) {
      nextEl.innerHTML = '<strong class="ha-tier-done">Campaign complete</strong> \u2014 Bulwark stands eternal.';
    } else if (next.tease || (nextFull && nextFull.tease)) {
      nextEl.innerHTML =
        "Next: <strong>" +
        esc(tierName(next)) +
        "</strong> \u2014 the next chapter of the campaign.";
    } else {
      nextEl.innerHTML =
        "Next: <strong>" +
        esc(tierName(next)) +
        "</strong> \u2014 " +
        fmt(next.completed) +
        " of " +
        fmt(next.total) +
        " challenge" +
        (num(next.total) === 1 ? "" : "s");
    }

    var currentOpen =
      currentFull &&
      Array.isArray(currentFull.challenges) &&
      currentFull.challenges.some(function (c) {
        return !c.done;
      });
    renderChallenges(currentOpen ? currentFull : nextFull, !next && !currentOpen);
  }

  function renderChallenges(tier, allDone) {
    var list = $("challenges");
    var title = $("challenges-title");
    if (tier && tier.tease) {
      title.textContent = "Coming later";
      list.innerHTML =
        '<li class="ha-challenge-empty">' +
        esc(tier.teaseBlurb || "This phase unlocks when Forever raid and PvP tracking go live.") +
        "</li>";
      return;
    }
    if (allDone || !tier || !Array.isArray(tier.challenges) || !tier.challenges.length) {
      title.textContent = allDone ? "Challenges" : "Active challenges";
      list.innerHTML =
        '<li class="ha-challenge-empty">' +
        (allDone ? "Every live campaign challenge is complete." : "No open challenges right now.") +
        "</li>";
      return;
    }
    title.textContent = "Phase " + roman(tier.index) + " — do this";
    list.innerHTML = tier.challenges
      .map(function (c) {
        var current = c.done ? Math.max(num(c.current), num(c.target)) : num(c.current);
        var target = num(c.target);
        var pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : c.done ? 100 : 0;
        var labelId = "ha-ch-" + esc(c.id || Math.random().toString(36).slice(2));
        var iconSrc = safePath(c.icon);
        var action = String(c.action || "").trim();
        return (
          '<li class="ha-challenge' +
          (c.done ? " is-done" : "") +
          '">' +
          '<span class="plb-wow-icon plb-wow-icon--sm' +
          (c.done ? " is-earned" : "") +
          (iconSrc ? "" : " is-missing") +
          '" aria-hidden="true">' +
          (iconSrc
            ? '<img src="' + esc(iconSrc) + '" alt="" width="28" height="28" loading="lazy" decoding="async" />'
            : "") +
          "</span>" +
          '<div class="ha-challenge-body">' +
          '<div class="ha-challenge-row">' +
          '<span class="ha-challenge-label" id="' +
          labelId +
          '">' +
          (c.done ? '<span class="ha-check" aria-hidden="true">\u2713</span>' : "") +
          esc(c.label) +
          "</span>" +
          '<span class="ha-challenge-num">' +
          fmt(Math.min(current, target || current)) +
          " / " +
          fmt(target) +
          "</span>" +
          "</div>" +
          (action ? '<p class="ha-challenge-action">' + esc(action) + "</p>" : "") +
          (c.description ? '<p class="ha-challenge-desc">' + esc(c.description) + "</p>" : "") +
          '<div class="ha-bar" role="progressbar" aria-labelledby="' +
          labelId +
          '" aria-valuemin="0" aria-valuemax="' +
          target +
          '" aria-valuenow="' +
          Math.min(current, target) +
          '"><span class="ha-bar-fill" data-pct="' +
          pct +
          '"></span></div>' +
          "</div>" +
          "</li>"
        );
      })
      .join("");
  }

  function renderStats(summary) {
    var s = summary || {};
    var items = [
      ["Level 60", s.level60Count],
      ["Discord linked", s.linkedCount],
      ["Pre-BiS ready", s.prebisReadyCount],
      ["Dungeon farmers", s.dungeonFarmerCount],
    ];
    $("stats").innerHTML = items
      .map(function (it) {
        return (
          '<div class="ha-stat"><dt>' + esc(it[0]) + "</dt><dd>" + fmt(it[1]) + "</dd></div>"
        );
      })
      .join("");
  }

  function renderAchievers(list) {
    var el = $("achievers");
    var rows = (Array.isArray(list) ? list : []).slice(0, 4);
    if (!rows.length) {
      el.innerHTML = '<li class="ha-empty">No spotlights yet — claim characters and farm dungeons.</li>';
      return;
    }
    el.innerHTML = rows
      .map(function (p) {
        var name = p.characterName || p.displayName || "Member";
        var initial = esc(String(name).trim().charAt(0).toUpperCase() || "?");
        var avatar = /^https:\/\//.test(String(p.avatarUrl || ""))
          ? '<img class="ha-avatar" src="' + esc(p.avatarUrl) + '" alt="" width="36" height="36" loading="lazy" />'
          : '<span class="ha-avatar ha-avatar--initial" aria-hidden="true">' + initial + "</span>";
        var meta = String(p.meta || "").trim();
        if (!meta && p.achievementCount != null) {
          meta = fmt(p.achievementCount) + " achievement" + (num(p.achievementCount) === 1 ? "" : "s");
          if (p.frameLabel) meta += " \u00b7 " + p.frameLabel;
        }
        var category = String(p.categoryLabel || "").trim();
        var href = p.discordUserId
          ? '/profile.html?user=' + encodeURIComponent(String(p.discordUserId))
          : "/guild-leaderboard";
        var catHtml = category
          ? '<span class="ha-achiever-cat">' + esc(category) + "</span>"
          : "";
        return (
          '<li><a class="ha-achiever" href="' +
          href +
          '">' +
          avatar +
          '<span class="ha-achiever-text">' +
          catHtml +
          '<span class="ha-achiever-name">' +
          esc(name) +
          "</span>" +
          (meta ? '<span class="ha-achiever-meta">' + esc(meta) + "</span>" : "") +
          "</span></a></li>"
        );
      })
      .join("");
  }

  function renderRecent(list) {
    var el = $("recent");
    var rows = (Array.isArray(list) ? list : []).slice(0, 5);
    if (!rows.length) {
      el.innerHTML = '<li class="ha-empty">Nothing new on the ledger yet.</li>';
      return;
    }
    el.innerHTML = rows
      .map(function (r) {
        var type = TYPE_LABEL[r.type] ? r.type : "challenge";
        var when = relTime(r.at);
        return (
          '<li class="ha-feed-item ha-feed-item--' +
          type +
          '"><span class="ha-feed-icon" aria-hidden="true">' +
          TYPE_ICON[type] +
          '</span><span class="ha-feed-text"><span class="ha-feed-type">' +
          TYPE_LABEL[type] +
          "</span> " +
          esc(r.label) +
          (r.characterName && String(r.label || "").indexOf(r.characterName) === -1
            ? ' <span class="ha-feed-char">\u00b7 ' + esc(r.characterName) + "</span>"
            : "") +
          "</span>" +
          (when ? '<time class="ha-feed-time" datetime="' + esc(r.at) + '">' + when + "</time>" : "") +
          "</li>"
        );
      })
      .join("");
  }

  function fillBars() {
    var fills = band.querySelectorAll(".ha-bar-fill");
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        for (var i = 0; i < fills.length; i++) {
          fills[i].style.width = fills[i].getAttribute("data-pct") + "%";
        }
      });
    });
  }

  function render(data) {
    renderTier(data);
    renderStats(data.summary);
    renderAchievers(data.topAchievers);
    renderRecent(data.recent);
    band.setAttribute("data-state", "ready");
    band.removeAttribute("aria-busy");
    fillBars();
  }

  loadRaidNight();

  fetch(ENDPOINT, { credentials: "same-origin", headers: { Accept: "application/json" } })
    .then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    })
    .then(function (data) {
      if (!data || data.ok === false || !data.tier) throw new Error("bad payload");
      render(data);
    })
    .catch(function () {
      hide();
    });

  function raid$(name) {
    var section = document.getElementById("raid-night");
    return section ? section.querySelector('[data-raid="' + name + '"]') : null;
  }

  function fmtWhen(ms) {
    var t = Number(ms) || 0;
    if (!t) return "";
    try {
      return new Date(t).toLocaleString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch (e) {
      return "";
    }
  }

  var RAID_BRACKETS = [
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
    var n = Number(value);
    if (!isFinite(n)) return "0";
    if (n >= 100) return "100";
    if (n >= 99) return "99";
    if (n >= 95) return "95";
    if (n >= 75) return "75";
    if (n >= 50) return "50";
    if (n >= 25) return "25";
    return "0";
  }

  function bracketFactLines(bracket) {
    var lines = [];
    if (bracket && bracket.bestParse) {
      lines.push(
        "Highest parse · " +
          bracket.bestParse.name +
          " · " +
          Math.round(bracket.bestParse.value) +
          (bracket.bestParse.boss ? " on " + bracket.bestParse.boss : "")
      );
    }
    if (bracket && bracket.mostDeaths && bracket.mostDeaths.deaths > 0) {
      lines.push("Most deaths · " + bracket.mostDeaths.name + " · " + bracket.mostDeaths.deaths);
    }
    if (bracket && bracket.latestKill) {
      lines.push(
        "Latest kill · " +
          (bracket.latestKill.boss || "Boss") +
          (bracket.latestKill.zoneName ? " · " + bracket.latestKill.zoneName : "")
      );
    }
    if (bracket && bracket.fastestKill) {
      var secs = Math.round((bracket.fastestKill.durationMs || 0) / 1000);
      lines.push(
        "Fastest kill · " +
          (bracket.fastestKill.boss || "Boss") +
          " · " +
          Math.floor(secs / 60) +
          ":" +
          String(secs % 60).padStart(2, "0")
      );
    }
    return lines;
  }

  function renderRaidBrackets(facts) {
    var brackets = facts && facts.brackets ? facts.brackets : {};
    return RAID_BRACKETS.map(function (meta) {
      var bracket = brackets[meta.id] || {};
      var parses = Array.isArray(bracket.playerParses) ? bracket.playerParses : [];
      var reports = Array.isArray(bracket.reports) ? bracket.reports : [];
      var stats = [
        ["Logs", bracket.reportCount || 0],
        ["Boss kills", bracket.bossKillCount || 0],
        ["Raiders logged", bracket.uniqueRaiderCount || 0],
        ["Best parse", bracket.bestParse ? Math.round(bracket.bestParse.value) : "—"],
      ];
      var factRows = bracketFactLines(bracket);
      return (
        '<section class="ha-raid-bracket" aria-label="' +
        esc(meta.label) +
        '">' +
        "<h3>" +
        esc(meta.label) +
        "</h3>" +
        (bracket.reportCount
          ? '<dl class="ha-stats ha-raid-stats">' +
            stats
              .map(function (it) {
                var value = typeof it[1] === "number" ? fmt(it[1]) : esc(it[1]);
                return '<div class="ha-stat"><dt>' + esc(it[0]) + "</dt><dd>" + value + "</dd></div>";
              })
              .join("") +
            "</dl>" +
            (factRows.length
              ? '<ul class="ha-raid-facts">' +
                factRows
                  .map(function (line) {
                    return "<li>" + esc(line) + "</li>";
                  })
                  .join("") +
                "</ul>"
              : "") +
            (reports.length
              ? '<ul class="ha-raid-facts">' +
                reports
                  .slice(0, 4)
                  .map(function (row) {
                    var label = esc(row.title || row.zoneName || "Raid log");
                    var href = row.url ? esc(row.url) : "";
                    return (
                      "<li>" +
                      (href
                        ? '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + label + "</a>"
                        : label) +
                      (row.bossKills ? " · " + esc(row.bossKills) + " kills" : "") +
                      "</li>"
                    );
                  })
                  .join("") +
                "</ul>"
              : "") +
            (parses.length
              ? '<ul class="ha-raid-parses">' +
                parses
                  .map(function (row) {
                    var slug = classSlug(row.className);
                    return (
                      "<li><span><span class=\"ha-raid-name" +
                      (slug ? " class-" + slug : "") +
                      '">' +
                      esc(row.name) +
                      '</span><span class="ha-raid-parse-meta">' +
                      esc(row.boss || row.metric || "") +
                      '</span></span><span class="ha-raid-parse parse-' +
                      parseTier(row.value) +
                      '">' +
                      esc(Math.round(row.value)) +
                      "</span></li>"
                    );
                  })
                  .join("") +
                "</ul>"
              : '<p class="ha-raid-empty">No parses logged for this bracket yet.</p>')
          : '<p class="ha-raid-empty">No ' + esc(meta.label) + " logs yet.</p>") +
        "</section>"
      );
    }).join("");
  }

  function loadRaidNight() {
    var section = document.getElementById("raid-night");
    if (!section) return;
    fetch("/api/wow-forever/raid-night", { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || data.ok === false) throw new Error("bad payload");
        var last = data.lastNight;
        var title = raid$("title");
        var lede = raid$("lede");
        var wcl = raid$("wcl");
        var bracketsEl = raid$("brackets");
        var upcoming = raid$("upcoming");
        var facts = data.wcl && data.wcl.facts ? data.wcl.facts : null;
        if (title) {
          title.textContent = facts ? "Raid logs by size" : last ? last.title : "No Forever raid nights yet";
        }
        if (lede) {
          lede.textContent = facts
            ? "10-man, 20-man, and Onyxia stay separate. Each name shows that player’s highest parse."
            : last
              ? (last.upcoming ? "Upcoming · " : "Last night · ") + fmtWhen(last.startTime)
              : "Raid logs will land here after the next Forever night.";
        }
        if (wcl) {
          if (data.wcl && data.wcl.ok && facts) {
            wcl.classList.remove("is-warn");
            wcl.textContent = "Facts from Bulwark’s Forever Warcraft Logs.";
          } else if (data.wcl && data.wcl.needsOptIn) {
            wcl.classList.add("is-warn");
            wcl.textContent = "Warcraft Logs Forever still needs API access enabled before parses and kills can land here.";
          } else {
            wcl.classList.add("is-warn");
            wcl.textContent = (data.wcl && data.wcl.error) || "Raid log facts will refresh shortly.";
          }
        }
        if (bracketsEl) {
          bracketsEl.innerHTML = renderRaidBrackets(facts);
        }
        if (upcoming) {
          var next = Array.isArray(data.upcoming) ? data.upcoming : [];
          upcoming.innerHTML = next.length
            ? next
                .map(function (night) {
                  return (
                    "<li><span class=\"ha-raid-name\">" +
                    esc(night.title) +
                    '</span><span class="ha-raid-meta">' +
                    esc(fmtWhen(night.startTime)) +
                    "</span></li>"
                  );
                })
                .join("")
            : "";
        }
        section.setAttribute("data-state", "ready");
        section.removeAttribute("aria-busy");
      })
      .catch(function () {
        var title = raid$("title");
        var lede = raid$("lede");
        if (title) title.textContent = "Raid nights unavailable";
        if (lede) lede.textContent = "Could not read Raid Helper nights right now.";
        section.setAttribute("data-state", "error");
        section.removeAttribute("aria-busy");
      });
  }
})();
