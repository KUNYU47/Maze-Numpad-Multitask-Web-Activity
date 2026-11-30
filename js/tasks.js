/* Interrupt tasks besides the numpad audit. Each one, answered correctly, prints one
 * digit into the code register (task.answer):
 *   check  - human check: tick the box, then pick every tile showing a given symbol.
 *            Digit = how many tiles matched.
 *   code   - type a distorted verification code (letters + exactly one digit).
 *            Digit = the digit inside the code.
 *   stroop - a colour word printed in a different ink; enter the number of the INK
 *            or the WORD colour (the question switches). Digit = 1-4.
 * make/check/explain work in Node for tests; render/key/reveal need the browser.
 */
(function (root) {
  const COLORS = [
    { name: "RED", hex: "#ff5a40" },
    { name: "GREEN", hex: "#5fd68a" },
    { name: "BLUE", hex: "#5aa9ff" },
    { name: "YELLOW", hex: "#ffd24a" }
  ];
  const SYMBOLS = ["eye", "triangle", "hexagon", "crescent", "diamond", "star", "cross", "hourglass", "target", "boxx"];
  // Symbols that are easy to confuse at a glance, used as the distractors.
  const LOOKALIKE = {
    diamond: ["boxx", "hexagon", "target"], hexagon: ["diamond", "target", "boxx"], target: ["eye", "hexagon", "crescent"],
    eye: ["target", "crescent", "diamond"], triangle: ["hourglass", "star", "diamond"], hourglass: ["triangle", "boxx", "star"],
    star: ["cross", "triangle", "hexagon"], cross: ["star", "boxx", "hourglass"], boxx: ["cross", "diamond", "hourglass"],
    crescent: ["eye", "target", "hexagon"]
  };
  const CODE_LETTERS = "ACDEFHJKLMNPRTUVWXY"; // no B/G/I/O/Q/S/Z: they look like digits
  const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
  const shuffle = (rng, arr) => arr.map((x) => [rng(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

  // ---------- make (target = the digit the answer must be, or null) ----------
  function make(kind, rng, target) {
    rng = rng || Math.random;
    const has = target !== null && target !== undefined;
    if (kind === "check") {
      if (has && (target < 1 || target > 5)) return null;
      const count = has ? target : 2 + Math.floor(rng() * 4); // 2-5 matching tiles
      const sym = pick(rng, SYMBOLS);
      const decoys = shuffle(rng, SYMBOLS.filter((s) => s !== sym));
      const near = LOOKALIKE[sym];
      const tiles = [];
      for (let i = 0; i < 9 - count; i++) tiles.push(i < 3 ? near[i % near.length] : decoys[i % decoys.length]);
      for (let i = 0; i < count; i++) tiles.push(sym);
      const order = shuffle(rng, tiles.map((s, i) => ({ s, rot: Math.floor(rng() * 4) * 90, i })));
      const solution = order.map((t, idx) => (t.s === sym ? idx : -1)).filter((i) => i >= 0);
      return { kind, symbol: sym, tiles: order.map((t) => ({ symbol: t.s, rot: t.rot })), solution, answer: count, stage: "box" };
    }
    if (kind === "code") {
      if (has && (target < 2 || target > 9)) return null; // 0/1 look like O/I
      const digit = has ? target : 2 + Math.floor(rng() * 8);
      const chars = Array.from({ length: 5 }, () => pick(rng, CODE_LETTERS));
      chars[Math.floor(rng() * 5)] = String(digit);
      return { kind, solution: chars.join(""), answer: digit, seed: Math.floor(rng() * 1e9) };
    }
    if (kind === "stroop") {
      if (has && (target < 1 || target > 4)) return null;
      const ask = rng() < 0.5 ? "ink" : "word";
      let word, ink;
      do {
        word = Math.floor(rng() * 4);
        ink = Math.floor(rng() * 4);
      } while (word === ink || (has && (ask === "ink" ? ink : word) !== target - 1));
      return { kind, ask, word, ink, answer: (ask === "ink" ? ink : word) + 1 };
    }
    return null;
  }

  // ---------- check an answer ----------
  function check(task, value) {
    if (task.kind === "check") {
      const v = (value || []).slice().sort((a, b) => a - b);
      return v.length === task.solution.length && v.every((x, i) => x === task.solution[i]);
    }
    if (task.kind === "code") return String(value || "").toUpperCase().replace(/\s+/g, "") === task.solution;
    if (task.kind === "stroop") return Number(value) === task.answer;
    return false;
  }

  const TILE_KEYS = ["7", "8", "9", "4", "5", "6", "1", "2", "3"]; // numpad layout = tile layout

  function explain(task) {
    if (task.kind === "check") {
      const names = task.solution.map((i) => "key " + TILE_KEYS[i]).join(", ");
      return task.answer + " tiles show the " + task.symbol + " (" + names + "). Look-alikes and rotated symbols don't count as different.";
    }
    if (task.kind === "code") return "The code was " + task.solution + ". Its digit, " + task.answer + ", goes into the register.";
    if (task.kind === "stroop") {
      const w = COLORS[task.word].name, k = COLORS[task.ink].name;
      return task.ask === "ink"
        ? "The ink was " + k + " (the word said " + w + ", which didn't matter): " + k + " = " + task.answer + "."
        : "The word said " + w + " (its ink was " + k + ", which didn't matter): " + w + " = " + task.answer + ".";
    }
    return "";
  }

  // ---------- browser: render, keyboard, reveal ----------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const svg = (name) => (root.GR_SYMBOLS ? root.GR_SYMBOLS.svg(name) : name);

  // api: { submit(value), sound(name), ready() -> bool }
  function render(task, box, api) {
    box.dataset.kind = task.kind;
    if (task.kind === "check") return renderCheck(task, box, api);
    if (task.kind === "code") return renderCode(task, box, api);
    if (task.kind === "stroop") return renderStroop(task, box, api);
  }

  function renderCheck(task, box, api) {
    task.picked = new Set();
    box.innerHTML =
      '<div class="tk-title">Suspects use bots. Prove you are a detective.</div>' +
      '<button class="tk-checkbox" id="tk-box"><span class="tk-tick"></span><span>I am a human detective</span><span class="tk-brand">PRECINCT 475<br>VERIFY-O-MATIC</span></button>' +
      '<div class="tk-grid-wrap hidden" id="tk-gridwrap">' +
      '  <div class="tk-prompt">Select <b>every</b> tile showing ' + svg(task.symbol) + ' <span class="tk-sub">(keys 1-9 like the numpad, ENTER to verify)</span></div>' +
      '  <div class="tk-grid" id="tk-grid">' + task.tiles.map((t, i) =>
        '<button class="tk-tile" data-i="' + i + '" data-sym="' + t.symbol + '"><span style="transform:rotate(' + t.rot + 'deg)">' + svg(t.symbol) + "</span><i>" + TILE_KEYS[i] + "</i></button>").join("") + "</div>" +
      '  <button class="key orange tk-verify" id="tk-verify">VERIFY</button>' +
      "</div>";
    const tick = () => {
      if (task.stage !== "box" || !api.ready()) return;
      task.stage = "spin";
      box.querySelector("#tk-box").classList.add("spinning");
      api.sound("click");
      setTimeout(() => {
        if (task.stage !== "spin") return;
        task.stage = "grid";
        box.querySelector("#tk-box").classList.replace("spinning", "done");
        box.querySelector("#tk-gridwrap").classList.remove("hidden");
      }, 500);
    };
    box.querySelector("#tk-box").addEventListener("click", tick);
    box.querySelectorAll(".tk-tile").forEach((b) => b.addEventListener("click", () => toggle(task, box, Number(b.dataset.i), api)));
    box.querySelector("#tk-verify").addEventListener("click", () => task.stage === "grid" && api.submit([...task.picked]));
    task.tick = tick;
  }

  function toggle(task, box, i, api) {
    if (task.stage !== "grid" || !api.ready()) return;
    if (task.picked.has(i)) task.picked.delete(i); else task.picked.add(i);
    box.querySelector('.tk-tile[data-i="' + i + '"]').classList.toggle("on", task.picked.has(i));
    api.sound("click");
  }

  function renderCode(task, box, api) {
    box.innerHTML =
      '<div class="tk-title">Type the code exactly as shown, then press ENTER.</div>' +
      '<canvas class="tk-code" id="tk-code" width="420" height="110" aria-label="Distorted verification code"></canvas>' +
      '<form class="tk-code-form" id="tk-form" autocomplete="off"><input class="tk-input" id="tk-input" maxlength="8" spellcheck="false" autocapitalize="characters" aria-label="Code">' +
      '<button class="key orange" type="submit">SUBMIT</button></form>';
    drawCode(box.querySelector("#tk-code"), task);
    const input = box.querySelector("#tk-input");
    box.querySelector("#tk-form").addEventListener("submit", (e) => { e.preventDefault(); api.submit(input.value); });
    setTimeout(() => input.focus(), 30);
  }

  // Distorted text: each character rotated, shifted and skewed, crossed by noise.
  function drawCode(canvas, task) {
    const ctx = canvas.getContext("2d");
    let s = task.seed;
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const W = canvas.width, H = canvas.height;
    ctx.fillStyle = "#0b1a10"; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 260; i++) { ctx.fillStyle = "rgba(125,255,160," + (0.05 + r() * 0.2) + ")"; ctx.fillRect(r() * W, r() * H, 2, 2); }
    const fonts = ["bold 54px Consolas, monospace", "bold 50px 'Courier New', monospace", "italic bold 52px Georgia, serif", "bold 56px 'Arial Black', sans-serif"];
    [...task.solution].forEach((ch, i) => {
      ctx.save();
      ctx.translate(48 + i * 74 + (r() - 0.5) * 14, H / 2 + (r() - 0.5) * 26);
      ctx.rotate((r() - 0.5) * 0.9);
      ctx.transform(1, (r() - 0.5) * 0.5, (r() - 0.5) * 0.5, 1, 0, 0);
      ctx.font = fonts[Math.floor(r() * fonts.length)];
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = r() < 0.5 ? "#9dffb8" : "#ffd27a";
      ctx.shadowColor = "rgba(125,255,160,0.6)"; ctx.shadowBlur = 6;
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    });
    for (let k = 0; k < 3; k++) {
      ctx.strokeStyle = "rgba(255,180,80," + (0.45 + r() * 0.3) + ")"; ctx.lineWidth = 2 + r() * 2;
      ctx.beginPath(); ctx.moveTo(0, r() * H);
      ctx.bezierCurveTo(W * 0.3, r() * H, W * 0.6, r() * H, W, r() * H); ctx.stroke();
    }
  }

  function renderStroop(task, box, api) {
    const w = COLORS[task.word], k = COLORS[task.ink];
    box.innerHTML =
      '<div class="tk-title">Press 1-4 or click a colour.</div>' +
      '<div class="tk-ask" data-ask="' + task.ask + '">' + (task.ask === "ink"
        ? "WHAT COLOUR IS THE <b>INK</b>?<small>ignore what the word says</small>"
        : "WHAT DOES THE <b>WORD SAY</b>?<small>ignore the colour it is printed in</small>") + "</div>" +
      '<div class="tk-word" id="tk-word" data-word="' + w.name + '" data-ink="' + k.name + '" style="color:' + k.hex + '">' + w.name + "</div>" +
      '<div class="tk-options">' + COLORS.map((c, i) =>
        '<button class="tk-opt" data-n="' + (i + 1) + '"><b>' + (i + 1) + '</b><i style="background:' + c.hex + '"></i>' + c.name + "</button>").join("") + "</div>";
    box.querySelectorAll(".tk-opt").forEach((b) => b.addEventListener("click", () => api.submit(Number(b.dataset.n))));
  }

  // Keyboard for the current task. digit = "0"-"9" or null. Returns true if handled.
  function key(task, e, digit, box, api) {
    if (task.kind === "check") {
      if (task.stage === "box" && (e.key === " " || e.key === "Enter")) { task.tick(); return true; }
      if (task.stage === "grid" && digit && digit !== "0") { toggle(task, box, TILE_KEYS.indexOf(digit), api); return true; }
      if (task.stage === "grid" && e.key === "Enter") { api.submit([...task.picked]); return true; }
    }
    if (task.kind === "stroop" && digit && digit >= "1" && digit <= "4") { api.submit(Number(digit)); return true; }
    return false;
  }

  // After a miss, show the right answer in the task itself.
  function reveal(task, box) {
    box.classList.add("resolved");
    if (task.kind === "check") {
      box.querySelector("#tk-gridwrap") && box.querySelector("#tk-gridwrap").classList.remove("hidden");
      box.querySelectorAll(".tk-tile").forEach((b) => b.classList.toggle("answer", task.solution.includes(Number(b.dataset.i))));
    }
    if (task.kind === "stroop") box.querySelectorAll(".tk-opt").forEach((b) => b.classList.toggle("answer", Number(b.dataset.n) === task.answer));
    if (task.kind === "code") {
      const input = box.querySelector("#tk-input");
      if (input) { input.value = task.solution; input.disabled = true; }
    }
  }

  const api = { KINDS: ["check", "code", "stroop"], COLORS, TILE_KEYS, make, check, explain, render, key, reveal, esc };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GR_TASKS = api;
})(typeof window !== "undefined" ? window : globalThis);
