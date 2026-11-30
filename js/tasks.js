/* Interrupt tasks besides the numpad audit. Each one, answered correctly, prints one
 * digit into the code register (task.answer):
 *   check  - human check: tick the box, then pick every tile showing a given symbol in a
 *            given colour (same shape in the other colour, and look-alikes, don't count).
 *            Digit = how many tiles matched.
 *   code   - type a warped verification code (six characters, exactly one digit).
 *            Digit = the digit inside the code.
 *   stroop - a colour word printed in a different ink; enter the number of the INK
 *            or the WORD colour (the question switches). Digit = 1-4.
 *   ledger - a running balance: opening amount, then money in and out. Digit = the
 *            closing balance (mental arithmetic).
 *   plate  - a number plate flashes for a moment, then one position is asked.
 *            Digit = the digit that was there (visual short-term memory).
 * make/check/explain work in Node for tests; render/key/reveal need the browser.
 */
(function (root) {
  const COLORS = [
    { name: "RED", hex: "#ff5a40" },
    { name: "GREEN", hex: "#5fd68a" },
    { name: "BLUE", hex: "#5aa9ff" },
    { name: "YELLOW", hex: "#ffd24a" }
  ];
  // Human-check inks: amber vs blue stay apart for red/green colour blindness.
  const INKS = [
    { name: "AMBER", hex: "#ffae3d" },
    { name: "BLUE", hex: "#62b6ff" }
  ];
  const SYMBOLS = ["eye", "triangle", "hexagon", "crescent", "diamond", "star", "cross", "hourglass", "target", "boxx"];
  // Symbols that are easy to confuse at a glance, used as the distractors.
  const LOOKALIKE = {
    diamond: ["boxx", "hexagon", "target"], hexagon: ["diamond", "target", "boxx"], target: ["eye", "hexagon", "crescent"],
    eye: ["target", "crescent", "diamond"], triangle: ["hourglass", "star", "diamond"], hourglass: ["triangle", "boxx", "star"],
    star: ["cross", "triangle", "hexagon"], cross: ["star", "boxx", "hourglass"], boxx: ["cross", "diamond", "hourglass"],
    crescent: ["eye", "target", "hexagon"]
  };
  const CODE_LETTERS = "ACDEFHJKLMNPRTUWXY"; // no B/G/I/O/Q/S/Z (look like digits) or V (like U/Y)
  const CODE_LEN = 6;
  const ORD = ["1st", "2nd", "3rd", "4th", "5th", "6th"];
  const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
  const int = (rng, a, b) => a + Math.floor(rng() * (b - a + 1));
  const shuffle = (rng, arr) => arr.map((x) => [rng(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

  // ---------- make (target = the digit the answer must be, or null) ----------
  function make(kind, rng, target) {
    rng = rng || Math.random;
    const has = target !== null && target !== undefined;
    if (kind === "check") {
      if (has && (target < 1 || target > 5)) return null;
      const count = has ? target : int(rng, 2, 5);
      const sym = pick(rng, SYMBOLS);
      const ink = int(rng, 0, 1), other = 1 - ink;
      const near = shuffle(rng, LOOKALIKE[sym]);
      const rest = 9 - count;
      const tiles = [];
      // a conjunction search: decoys share either the shape or the colour with the target
      const sameShape = Math.min(rest, int(rng, 2, 3));
      for (let i = 0; i < sameShape; i++) tiles.push({ symbol: sym, ink: other });
      for (let i = 0; tiles.length < rest; i++) {
        tiles.push(i < 3 ? { symbol: near[i % near.length], ink } : { symbol: pick(rng, SYMBOLS.filter((s) => s !== sym)), ink: int(rng, 0, 1) });
      }
      for (let i = 0; i < count; i++) tiles.push({ symbol: sym, ink });
      const order = shuffle(rng, tiles).map((t) => Object.assign(t, {
        rot: int(rng, 0, 359), scale: 0.72 + rng() * 0.4, flip: rng() < 0.5, dx: int(rng, -7, 7), dy: int(rng, -5, 5),
        clutter: Array.from({ length: 2 }, () => [int(rng, 0, 56), int(rng, 0, 50), int(rng, 0, 56), int(rng, 0, 50), int(rng, 0, 1)])
      }));
      const solution = order.map((t, idx) => (t.symbol === sym && t.ink === ink ? idx : -1)).filter((i) => i >= 0);
      return { kind, symbol: sym, ink, tiles: order, solution, answer: count, stage: "box" };
    }
    if (kind === "code") {
      if (has && (target < 2 || target > 9)) return null; // 0/1 look like O/I
      const digit = has ? target : int(rng, 2, 9);
      const chars = Array.from({ length: CODE_LEN }, () => pick(rng, CODE_LETTERS));
      chars[Math.floor(rng() * CODE_LEN)] = String(digit);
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
    if (kind === "ledger") {
      if (has && (target < 0 || target > 9)) return null;
      for (;;) {
        const open = int(rng, 2, 9);
        let bal = open, ok = true;
        const moves = [];
        for (let i = 0; i < 4; i++) {
          const m = (rng() < 0.5 ? -1 : 1) * int(rng, 2, 9);
          bal += m;
          if (bal < 0 || bal > 19) { ok = false; break; }
          moves.push(m);
        }
        if (ok && bal <= 9 && (!has || bal === target) && moves.some((m) => m < 0) && moves.some((m) => m > 0)) return { kind, open, moves, answer: bal };
      }
    }
    if (kind === "plate") {
      if (has && (target < 0 || target > 9)) return null;
      const digits = Array.from({ length: 6 }, () => int(rng, 0, 9));
      const pos = int(rng, 0, 5);
      if (has) digits[pos] = target;
      return { kind, digits, pos, answer: digits[pos], stage: "look" };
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
    return value !== null && value !== "" && Number(value) === task.answer;
  }

  const TILE_KEYS = ["7", "8", "9", "4", "5", "6", "1", "2", "3"]; // numpad layout = tile layout
  const signed = (m) => (m < 0 ? "− " + -m : "+ " + m);

  function explain(task) {
    if (task.kind === "check") {
      const names = task.solution.map((i) => "key " + TILE_KEYS[i]).join(", ");
      const other = INKS[1 - task.ink].name.toLowerCase();
      return task.answer + " tiles show a " + INKS[task.ink].name + " " + task.symbol + " (" + names + "). A " + other + " " + task.symbol + " or a look-alike shape doesn't count; turned or flipped ones do.";
    }
    if (task.kind === "code") return "The code was " + task.solution + ". Its digit, " + task.answer + ", goes into the register.";
    if (task.kind === "stroop") {
      const w = COLORS[task.word].name, k = COLORS[task.ink].name;
      return task.ask === "ink"
        ? "The ink was " + k + " (the word said " + w + ", which didn't matter): " + k + " = " + task.answer + "."
        : "The word said " + w + " (its ink was " + k + ", which didn't matter): " + w + " = " + task.answer + ".";
    }
    if (task.kind === "ledger") return task.open + " " + task.moves.map(signed).join(" ") + " = " + task.answer + ".";
    if (task.kind === "plate") return "The plate read " + task.digits.join(" ") + ". The " + ORD[task.pos] + " digit was " + task.answer + ".";
    return "";
  }

  // ---------- browser: render, keyboard, reveal ----------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const svg = (name) => (root.GR_SYMBOLS ? root.GR_SYMBOLS.svg(name) : name);
  const later = (box, task, ms, fn) => setTimeout(() => { if (box._task === task) fn(); }, ms);
  const digitRow = (from, to) => '<div class="tk-digits">' + Array.from({ length: to - from + 1 }, (_, i) =>
    '<button class="tk-dig" data-n="' + (from + i) + '">' + (from + i) + "</button>").join("") + "</div>";
  function wireDigits(task, box, api, canAnswer) {
    box.querySelectorAll(".tk-dig").forEach((b) => b.addEventListener("click", () => canAnswer() && api.submit(Number(b.dataset.n))));
  }

  // api: { submit(value), sound(name), ready() -> bool }
  function render(task, box, api) {
    box.dataset.kind = task.kind;
    box._task = task;
    if (task.kind === "check") return renderCheck(task, box, api);
    if (task.kind === "code") return renderCode(task, box, api);
    if (task.kind === "stroop") return renderStroop(task, box, api);
    if (task.kind === "ledger") return renderLedger(task, box, api);
    if (task.kind === "plate") return renderPlate(task, box, api);
  }

  function renderCheck(task, box, api) {
    task.picked = new Set();
    const ink = INKS[task.ink];
    const tile = (t, i) => {
      const lines = t.clutter.map((c) => '<line x1="' + c[0] + '" y1="' + c[1] + '" x2="' + c[2] + '" y2="' + c[3] + '" stroke="' + INKS[c[4]].hex + '"/>').join("");
      return '<button class="tk-tile" data-i="' + i + '" data-sym="' + t.symbol + '" data-ink="' + INKS[t.ink].name + '" style="color:' + INKS[t.ink].hex + '">' +
        '<svg class="tk-clutter" viewBox="0 0 56 50" preserveAspectRatio="none">' + lines + "</svg>" +
        '<span style="transform:translate(' + t.dx + "px," + t.dy + "px) rotate(" + t.rot + "deg) scale(" + (t.flip ? -t.scale : t.scale).toFixed(2) + "," + t.scale.toFixed(2) + ')">' + svg(t.symbol) + "</span><i>" + TILE_KEYS[i] + "</i></button>";
    };
    box.innerHTML =
      '<div class="tk-title">Suspects use bots. Prove you are a detective.</div>' +
      '<button class="tk-checkbox" id="tk-box"><span class="tk-tick"></span><span>I am a human detective</span><span class="tk-brand">PRECINCT 475<br>VERIFY-O-MATIC</span></button>' +
      '<div class="tk-grid-wrap hidden" id="tk-gridwrap">' +
      '  <div class="tk-prompt" data-sym="' + task.symbol + '" data-ink="' + ink.name + '">Select <b>every</b> <b style="color:' + ink.hex + '">' + ink.name + "</b> " +
      '<span class="tk-target" style="color:' + ink.hex + '">' + svg(task.symbol) + "</span>" +
      ' <span class="tk-sub">the ' + INKS[1 - task.ink].name.toLowerCase() + " one doesn't count · keys 1-9 like the numpad, ENTER to verify</span></div>" +
      '  <div class="tk-grid" id="tk-grid">' + task.tiles.map(tile).join("") + "</div>" +
      '  <button class="key orange tk-verify" id="tk-verify">VERIFY</button>' +
      "</div>";
    const tick = () => {
      if (task.stage !== "box" || !api.ready()) return;
      task.stage = "spin";
      box.querySelector("#tk-box").classList.add("spinning");
      api.sound("click");
      later(box, task, 500, () => {
        if (task.stage !== "spin") return;
        task.stage = "grid";
        box.querySelector("#tk-box").classList.replace("spinning", "done");
        box.querySelector("#tk-gridwrap").classList.remove("hidden");
      });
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
      '<canvas class="tk-code" id="tk-code" width="440" height="120" aria-label="Distorted verification code"></canvas>' +
      '<form class="tk-code-form" id="tk-form" autocomplete="off"><input class="tk-input" id="tk-input" maxlength="8" spellcheck="false" autocapitalize="characters" aria-label="Code">' +
      '<button class="key orange" type="submit">SUBMIT</button></form>';
    drawCode(box.querySelector("#tk-code"), task);
    const input = box.querySelector("#tk-input");
    box.querySelector("#tk-form").addEventListener("submit", (e) => { e.preventDefault(); api.submit(input.value); });
    setTimeout(() => input.focus(), 30);
  }

  // Warped text: crowded, rotated, skewed characters over faint decoy glyphs, crossed by
  // lines in the same colours, then bent by a wave and covered in scanlines.
  function drawCode(canvas, task) {
    const W = canvas.width, H = canvas.height;
    let s = task.seed;
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const inks = ["#9dffb8", "#ffd27a", "#c9f27a"];
    const fonts = ["Consolas, monospace", "'Courier New', monospace", "Georgia, serif", "'Arial Black', sans-serif", "Impact, sans-serif"];
    const off = document.createElement("canvas");
    off.width = W; off.height = H;
    const o = off.getContext("2d");
    o.textAlign = "center"; o.textBaseline = "middle";
    // decoys: small faint letters behind the code
    for (let i = 0; i < 14; i++) {
      o.save();
      o.globalAlpha = 0.16 + r() * 0.12;
      o.fillStyle = inks[Math.floor(r() * inks.length)];
      o.font = "bold " + (22 + Math.floor(r() * 14)) + "px " + fonts[Math.floor(r() * fonts.length)];
      o.translate(r() * W, r() * H);
      o.rotate((r() - 0.5) * 1.6);
      o.fillText(CODE_LETTERS[Math.floor(r() * CODE_LETTERS.length)], 0, 0);
      o.restore();
    }
    const step = (W - 70) / (task.solution.length - 1);
    [...task.solution].forEach((ch, i) => {
      o.save();
      o.translate(35 + i * step + (r() - 0.5) * 16, H / 2 + (r() - 0.5) * 30);
      o.rotate((r() - 0.5) * 1.0);
      o.transform(1, (r() - 0.5) * 0.6, (r() - 0.5) * 0.6, 1, 0, 0);
      o.font = (r() < 0.3 ? "italic " : "") + "bold " + (46 + Math.floor(r() * 16)) + "px " + fonts[Math.floor(r() * fonts.length)];
      o.fillStyle = inks[Math.floor(r() * inks.length)];
      o.shadowColor = "rgba(125,255,160,0.5)"; o.shadowBlur = 5;
      o.fillText(ch, 0, 0);
      o.restore();
    });
    for (let k = 0; k < 5; k++) {
      o.strokeStyle = inks[Math.floor(r() * inks.length)];
      o.globalAlpha = 0.5 + r() * 0.4;
      o.lineWidth = 1.5 + r() * 2.5;
      o.beginPath(); o.moveTo(0, r() * H);
      o.bezierCurveTo(W * 0.3, r() * H, W * 0.6, r() * H, W, r() * H); o.stroke();
    }
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0b1a10"; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 420; i++) { ctx.fillStyle = "rgba(125,255,160," + (0.05 + r() * 0.22) + ")"; ctx.fillRect(r() * W, r() * H, 2, 2); }
    // wave warp: copy the text in 2 px columns, each shifted up or down
    const amp = 6 + r() * 4, freq = 0.025 + r() * 0.02, ph = r() * 6.3;
    for (let x = 0; x < W; x += 2) ctx.drawImage(off, x, 0, 2, H, x, Math.sin(x * freq + ph) * amp, 2, H);
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);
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

  function renderLedger(task, box, api) {
    const rows = ['<div class="tk-lrow"><span>OPENING BALANCE</span><b>' + task.open + "</b></div>"].concat(task.moves.map((m) =>
      '<div class="tk-lrow" data-m="' + m + '"><span>' + (m < 0 ? "PAID OUT" : "RECEIVED") + "</span><b>" + signed(m) + "</b></div>"));
    box.innerHTML =
      '<div class="tk-title">The suspect\'s ledger. Work out the closing balance (0-9).</div>' +
      '<div class="tk-ledger" id="tk-ledger" data-open="' + task.open + '">' + rows.join("") +
      '<div class="tk-lrow total"><span>CLOSING BALANCE</span><b>?</b></div></div>' +
      digitRow(0, 9);
    wireDigits(task, box, api, () => true);
  }

  // Plate glimpse: the plate shows for 1.6 s, then one position is asked.
  const PLATE_MS = 1600;
  function renderPlate(task, box, api) {
    box.innerHTML =
      '<div class="tk-title">Memorise the plate. It disappears in a moment.</div>' +
      '<div class="tk-plate" id="tk-plate"><small>PRECINCT 475 · SUSPECT VEHICLE</small><div class="tk-plate-digits">' +
      task.digits.map((d, i) => '<span data-i="' + i + '">' + d + "</span>").join("") + "</div></div>" +
      '<div class="tk-ask hidden" id="tk-plate-ask">WHICH DIGIT WAS <b>' + ORD[task.pos] + "</b> FROM THE LEFT?<small>the lit box below</small></div>" +
      digitRow(0, 9);
    wireDigits(task, box, api, () => task.stage === "ask");
    box.classList.add("waiting");
    later(box, task, PLATE_MS, () => {
      task.stage = "ask";
      box.classList.remove("waiting");
      box.querySelector("#tk-plate").classList.add("covered");
      box.querySelectorAll(".tk-plate-digits span").forEach((s, i) => s.classList.toggle("asked", i === task.pos));
      box.querySelector("#tk-plate-ask").classList.remove("hidden");
    });
  }

  // Keyboard for the current task. digit = "0"-"9" or null. Returns true if handled.
  function key(task, e, digit, box, api) {
    if (task.kind === "check") {
      if (task.stage === "box" && (e.key === " " || e.key === "Enter")) { task.tick(); return true; }
      if (task.stage === "grid" && digit && digit !== "0") { toggle(task, box, TILE_KEYS.indexOf(digit), api); return true; }
      if (task.stage === "grid" && e.key === "Enter") { api.submit([...task.picked]); return true; }
    }
    if (task.kind === "stroop" && digit && digit >= "1" && digit <= "4") { api.submit(Number(digit)); return true; }
    if (task.kind === "ledger" && digit) { api.submit(Number(digit)); return true; }
    if (task.kind === "plate" && digit) { if (task.stage === "ask") api.submit(Number(digit)); return true; }
    return false;
  }

  // After a miss, show the right answer in the task itself.
  function reveal(task, box) {
    box.classList.add("resolved");
    box.classList.remove("waiting");
    if (task.kind === "check") {
      box.querySelector("#tk-gridwrap") && box.querySelector("#tk-gridwrap").classList.remove("hidden");
      box.querySelectorAll(".tk-tile").forEach((b) => b.classList.toggle("answer", task.solution.includes(Number(b.dataset.i))));
    }
    if (task.kind === "stroop") box.querySelectorAll(".tk-opt").forEach((b) => b.classList.toggle("answer", Number(b.dataset.n) === task.answer));
    if (task.kind === "code") {
      const input = box.querySelector("#tk-input");
      if (input) { input.value = task.solution; input.disabled = true; }
    }
    if (task.kind === "ledger" || task.kind === "plate") {
      task.stage = "done";
      box.querySelectorAll(".tk-dig").forEach((b) => b.classList.toggle("answer", Number(b.dataset.n) === task.answer));
    }
    if (task.kind === "plate") { const p = box.querySelector("#tk-plate"); if (p) p.classList.remove("covered"); }
  }

  const api = { KINDS: ["check", "code", "stroop", "ledger", "plate"], COLORS, INKS, TILE_KEYS, make, check, explain, render, key, reveal, esc };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GR_TASKS = api;
})(typeof window !== "undefined" ? window : globalThis);
