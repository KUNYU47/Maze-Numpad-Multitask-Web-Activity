/* THE GETAWAY ROUTE — game controller */
(function () {
  const CFG = Object.assign({}, window.GETAWAY_CONFIG);
  const DEMO = /[?&]demo\b/.test(location.search);
  // Rehearsal mode: open index.html?demo for small mazes and quick audits.
  if (DEMO) {
    CFG.mazeWidth = 9;
    CFG.mazeHeight = 6;
    CFG.auditGapSeconds = [1.5, 3];
    CFG.rushGapSeconds = [0.3, 0.3];
  }
  const ROUNDS = Math.max(1, CFG.rounds | 0);
  const PER = Math.max(1, CFG.auditsPerRound | 0);
  const MAX_STRIKES = Math.max(1, CFG.maxStrikes | 0);
  // Difficulty grows every leg: more exhibits per audit and a bigger maze.
  const BASE_EXHIBITS = Math.min(9, Math.max(3, (CFG.auditExhibits | 0) || 3));
  const exhibitsFor = (r) => Math.min(9, BASE_EXHIBITS + Math.max(0, CFG.exhibitsPerLeg | 0) * r);
  const mazeSizeFor = (r) => {
    const g = Math.pow(1 + Math.max(0, +CFG.mazeGrowthPerLeg || 0), r);
    return [Math.max(4, Math.round((CFG.mazeWidth | 0) * g)), Math.max(4, Math.round((CFG.mazeHeight | 0) * g))];
  };
  const ROUTE_LIMIT = Math.max(0, CFG.routeErrorLimit | 0);
  const AUDIT_LIMIT = Math.max(0, +CFG.auditTimeLimitSeconds || 0); // seconds, 0 = untimed
  const PRACTICE = /[?&]skippractice\b/.test(location.search) ? 0 : Math.max(0, CFG.practiceAudits | 0);
  const practiceGen = window.GR_AUDIT.create(); // separate deck so practice doesn't use up the real one

  const $ = (id) => document.getElementById(id);

  // ---------- DOM ----------
  const canvas = $("maze");
  const crt = $("crt");
  const el = {
    intro: $("intro"), audit: $("audit"), exitpanel: $("exitpanel"), closed: $("closed"), failed: $("failed"),
    freeze: $("freeze-stamp"), toast: $("crt-toast"), status: $("crt-status"),
    caseTimer: $("timer"), roundLcd: $("round-lcd"), strikes: $("strikes"), auditStrikes: $("audit-strikes"),
    register: $("register"), regHint: $("register-hint"), casekey: $("casekey"),
    lampTrack: $("lamp-track"), lampAudit: $("lamp-audit"), lampExit: $("lamp-exit"),
    auditNum: $("audit-num"), auditRuleLabel: document.querySelector("#audit .rule-label"), auditRule: $("audit-rule"), auditNote: $("audit-note"),
    auditPad: $("audit-pad"), auditFeedback: $("audit-feedback"),
    exitHead: $("exit-head"), markLabel: $("mark-label"), exitSymbol: $("exit-symbol"),
    roundEnd: $("round-end"), roundEndText: $("round-end-text"), codeEntry: $("code-entry"),
    codeDisplay: $("code-display"), finalPad: $("final-pad"), finalFeedback: $("final-feedback"),
    successMsg: $("success-msg"), failMsg: $("fail-msg"), paused: $("paused"),
    numpadTask: $("numpad-task"), taskArea: $("task-area"), padSlot: $("pad-feedback-slot"), taskSlot: $("task-feedback-slot"),
    exhibits: $("exhibits"), routeMeter: $("route-meter"), routePanel: $("route-panel"),
    ready: $("ready"), clock: $("audit-timer"), clockFill: $("audit-timer-fill"), clockText: $("audit-timer-text"),
    auditTitle: $("audit-title"), failStamp: $("fail-stamp"), btnRetry: $("btn-retry")
  };
  // Rules text that depends on settings
  const stakes = (AUDIT_LIMIT ? "You have " + AUDIT_LIMIT + " seconds per audit. A wrong answer or running out of time is a strike. " : "A wrong answer is a strike. ") +
    MAX_STRIKES + " strikes restart the current leg.";
  $("intro-stakes").textContent = stakes;
  $("ready-stakes").textContent = stakes;
  $("btn-begin").textContent = PRACTICE ? "START PRACTICE" : "BEGIN TRACE";
  // Exhibit cards (A, B, C, ...); rebuilt when the count changes between legs.
  function buildExhibits(n) {
    if (el.exhibits.children.length === n) return;
    el.exhibits.style.gridTemplateColumns = "repeat(" + n + ", 1fr)";
    el.exhibits.classList.toggle("many", n > 3);
    el.exhibits.classList.toggle("lots", n > 6);
    el.exhibits.innerHTML = Array.from({ length: n }, (_, i) =>
      '<div class="exhibit"><div class="tag">' + (n > 6 ? "EX " : "EXHIBIT ") + String.fromCharCode(65 + i) + '</div><div class="digit" id="ex-' + i + '">0</div></div>'
    ).join("");
  }
  el.routePanel.classList.toggle("hidden", ROUTE_LIMIT === 0);
  $("intro-rounds").textContent = ROUNDS;

  // ---------- INTERRUPT KINDS ----------
  // Kinds are dealt from a shuffled deck built from taskMix weights, so every kind
  // comes up regularly; the same non-numpad kind never comes twice in a row.
  const MIX = Object.assign({ numpad: 1 }, CFG.taskMix || {});
  const KINDS = ["numpad"].concat(window.GR_TASKS.KINDS).filter((k) => (MIX[k] | 0) > 0);
  if (!KINDS.length) KINDS.push("numpad");
  let kindDeck = [], lastKind = null;
  function nextKind() {
    if (!kindDeck.length) {
      KINDS.forEach((k) => { for (let i = 0; i < (MIX[k] | 0); i++) kindDeck.push(k); });
      kindDeck = kindDeck.map((k) => [Math.random(), k]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    }
    let i = kindDeck.findIndex((k) => k === "numpad" || k !== lastKind);
    if (i < 0) i = 0;
    return (lastKind = kindDeck.splice(i, 1)[0]);
  }
  // Build one interrupt of a kind; falls back to the numpad audit when a kind can't
  // produce the digit a fixed code needs.
  function makeTask(kind, target, exhibits) {
    if (kind !== "numpad") {
      const t = window.GR_TASKS.make(kind, Math.random, target);
      if (t) return t;
    }
    return Object.assign(window.GR_AUDIT.make(target, exhibits), { kind: "numpad" });
  }
  const TASK_TITLES = { numpad: "EVIDENCE-ID AUDIT", check: "HUMAN CHECK", code: "VERIFICATION CODE", stroop: "COLOUR CHECK", ledger: "LEDGER CHECK", plate: "PLATE GLIMPSE" };
  const explainTask = (a) => (a.kind === "numpad" ? window.GR_AUDIT.explain(a) : window.GR_TASKS.explain(a));

  // ---------- STATE ----------
  let S = null;
  const markIndex = (r) => r * (PER + 1) + PER;
  const auditIndex = (r, i) => r * (PER + 1) + i;

  // The facilitator's fixed code as digits, or null for a random code.
  const CODE_LEN = ROUNDS * (PER + 1);
  const FIXED_CODE = (() => {
    const f = CFG.fixedCode == null ? "" : String(CFG.fixedCode);
    if (/^\d+$/.test(f) && f.length === CODE_LEN) return f.split("").map(Number);
    if (f) console.warn("[GetawayRoute] fixedCode must be " + CODE_LEN + " digits; using a random code.");
    return null;
  })();

  const buildCode = () => FIXED_CODE ? FIXED_CODE.slice() : Array.from({ length: CODE_LEN }, () => Math.floor(Math.random() * 10));

  function buildCaseKey() {
    let names = Object.keys(CFG.caseKey || {}).filter((k) => window.GR_SYMBOLS.names.includes(k));
    let key = {};
    names.forEach((n) => (key[n] = CFG.caseKey[n]));
    if (names.length !== 10 || new Set(Object.values(key)).size !== 10) {
      names = window.GR_SYMBOLS.names.slice();
      key = {};
      names.forEach((n, i) => (key[n] = i));
    }
    if (CFG.shuffleCaseKey) {
      const vals = Object.values(key).sort(() => Math.random() - 0.5);
      names.forEach((n, i) => (key[n] = vals[i]));
    }
    return key;
  }

  function newCase() {
    const code = buildCode();
    const caseKey = buildCaseKey();
    const symbolFor = (digit) => Object.keys(caseKey).find((k) => caseKey[k] === digit);
    S = {
      mode: "intro",
      code, caseKey,
      marks: Array.from({ length: ROUNDS }, (_, r) => symbolFor(code[markIndex(r)])),
      revealed: Array(ROUNDS).fill(false),
      earned: Array.from({ length: ROUNDS }, () => []),
      // Correct answers per leg. After the register is full, audits keep coming and
      // each correct answer overwrites the oldest slot (A01, A02, ... then A01 again).
      answered: Array(ROUNDS).fill(0),
      auditSlot: 0,
      round: 0,
      maze: null, pos: null, trail: null,
      sinceAudit: 0, rush: false,
      strikes: 0,
      startedAt: null, endedAt: null,
      audit: null, auditShownAt: 0, auditLocked: false,
      stats: { attempts: 0, wallHits: 0, backtracks: 0, rescrambles: 0, strikes: 0, timeouts: 0, legRestarts: 0 },
      // For the Case Closed charts: time per leg (start to exit, including restarts)
      // and every audit played (practice not included).
      legStartedAt: null, legMs: [], legRestarts: Array(ROUNDS).fill(0), auditLog: [],
      practice: { index: 0, audit: null, answered: false },
      auditDeadline: null,
      route: window.GR_ROUTE.createTracker({
        limit: ROUTE_LIMIT, wallHits: CFG.penalizeWallHits !== false, backtracks: CFG.penalizeBacktracking !== false
      }),
      entry: [],
      toastTimer: null
    };
    startRoundMaze();
    renderRegister();
    renderCaseKey();
    renderStrikes();
    showOnly("intro");
    setLamps();
    el.status.textContent = "STANDBY";
    el.caseTimer.textContent = "00:00";
    el.freeze.classList.add("hidden");
    el.freeze.textContent = "TRACE FROZEN";
    crt.classList.remove("static");
  }

  function startRoundMaze() {
    const [w, h] = mazeSizeFor(S.round);
    S.maze = window.GR_MAZE.generate(w, h, Math.min(1, Math.max(0, +CFG.mazeBranching || 0)), null, CFG.mazeCandidates);
    S.pos = { ...S.maze.start };
    S.trail = [{ ...S.maze.start }];
    S.sinceAudit = 0;
    S.nextAuditIn = null;
    S.rush = false;
    S.route.reset();
    renderRouteMeter();
    el.roundLcd.textContent = S.round + 1 + "/" + ROUNDS;
  }

  const roundDone = () => S.earned[S.round].length >= PER;

  // ---------- RENDER HELPERS ----------
  function showOnly(name) {
    ["intro", "audit", "exitpanel", "closed", "failed", "ready"].forEach((k) => el[k].classList.toggle("hidden", k !== name));
    if (name && name !== "audit") clearToast();
  }

  function renderRegister(printed) {
    el.register.innerHTML = "";
    for (let r = 0; r < ROUNDS; r++) {
      const row = document.createElement("div");
      row.className = "reg-row" + (r <= S.round ? " current" : "");
      row.innerHTML = '<div class="reg-leg">L' + (r + 1) + "</div>";
      for (let i = 0; i < PER; i++) {
        const v = S.earned[r][i];
        const slot = document.createElement("div");
        slot.className = "reg-slot" + (v !== undefined ? " filled" : "");
        if (printed && printed[0] === r && printed[1] === i) slot.classList.add("printed");
        if (r === S.round && S.earned[r].length >= PER && S.answered[r] % PER === i && S.mode !== "closed") slot.classList.add("next");
        slot.innerHTML = '<div class="reg-digit">' + (v !== undefined ? v : "&ndash;") + "</div>";
        row.appendChild(slot);
      }
      const mark = document.createElement("div");
      mark.className = "reg-slot mark" + (S.revealed[r] ? " filled" : "");
      mark.innerHTML = '<div class="reg-digit">' + (S.revealed[r] ? window.GR_SYMBOLS.svg(S.marks[r]) : "?") + "</div>";
      row.appendChild(mark);
      el.register.appendChild(row);
    }
    const left = PER - S.earned[S.round].length;
    if (left <= 0 && S.mode !== "closed" && !S.revealed[S.round]) {
      el.regHint.textContent = "LEG " + (S.round + 1) + " FULL \u00b7 NEXT AUDIT OVERWRITES A" + String((S.answered[S.round] % PER) + 1).padStart(2, "0");
      return;
    }
    el.regHint.textContent =
      left > 0 ? "LEG " + (S.round + 1) + ": " + left + " AUDIT DIGIT" + (left === 1 ? "" : "S") + " OUTSTANDING"
               : "LEG " + (S.round + 1) + " REGISTER COMPLETE · EXIT UNSEALED";
  }

  function renderCaseKey() {
    el.casekey.innerHTML = "";
    Object.keys(S.caseKey).forEach((name) => {
      const cell = document.createElement("div");
      cell.className = "ck-cell";
      cell.innerHTML = window.GR_SYMBOLS.svg(name) + '<span class="ck-eq">=</span><span class="ck-num">' + S.caseKey[name] + "</span>";
      el.casekey.appendChild(cell);
    });
  }

  function renderStrikes() {
    let html = "";
    for (let i = 0; i < MAX_STRIKES; i++) html += '<span class="strike' + (i < S.strikes ? " hit" : "") + '">&times;</span>';
    el.strikes.innerHTML = html;
    el.auditStrikes.innerHTML = "STRIKES " + html;
  }

  function renderRouteMeter(flash) {
    if (!ROUTE_LIMIT) return;
    let html = "";
    for (let i = 0; i < ROUTE_LIMIT; i++) {
      const hit = i < S.route.errors;
      const danger = hit && S.route.errors >= ROUTE_LIMIT - 2;
      html += '<span class="seg' + (hit ? " hit" : "") + (danger ? " danger" : "") + '"></span>';
    }
    el.routeMeter.innerHTML = html;
    if (flash) {
      el.routePanel.classList.remove("flash");
      void el.routePanel.offsetWidth;
      el.routePanel.classList.add("flash");
    }
  }

  function setLamps() {
    const m = S.mode;
    el.lampTrack.classList.toggle("on", m === "maze");
    el.lampAudit.classList.toggle("on", m === "audit" || m === "failed");
    el.lampAudit.classList.toggle("blink", m === "audit");
    el.lampExit.classList.toggle("on", roundDone());
  }

  // Messages show in the strip under the screen, then it goes back to the controls hint.
  const HINT = el.toast.textContent;
  function toast(msg, ms) {
    el.toast.textContent = msg;
    el.toast.classList.remove("live"); void el.toast.offsetWidth; el.toast.classList.add("live");
    clearTimeout(S.toastTimer);
    S.toastTimer = setTimeout(clearToast, ms || 2600);
  }
  function clearToast() {
    el.toast.textContent = HINT;
    el.toast.classList.remove("live");
  }

  function fmtTime(ms) {
    const s = Math.floor(ms / 1000);
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }

  function buildPad(container, layout, onPress) {
    container.innerHTML = "";
    layout.forEach((k) => {
      if (k === null) { container.appendChild(document.createElement("span")); return; }
      const b = document.createElement("button");
      b.className = "key pad-key" + (k === "ENT" ? " orange" : k === "CLR" ? " mustard" : "");
      b.textContent = k;
      b.dataset.key = k;
      b.addEventListener("click", () => { onPress(k); b.blur(); });
      container.appendChild(b);
    });
  }

  function flashKey(container, k) {
    const b = container.querySelector('[data-key="' + k + '"]');
    if (!b) return;
    b.classList.add("pressed");
    setTimeout(() => b.classList.remove("pressed"), 120);
    window.GR_SOUND.click();
  }

  // Console buttons (everything except keypad keys, which click via flashKey).
  document.addEventListener("pointerdown", (e) => {
    const b = e.target.closest && e.target.closest(".key");
    if (!b || b.classList.contains("pad-key")) return;
    if (["btn-begin-real", "btn-next-round", "btn-retry"].includes(b.id)) return; // these play the PLAY-key sound
    window.GR_SOUND.unlock();
    window.GR_SOUND.press();
  });

  // ---------- SIZING ----------
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(crt.clientWidth * dpr);
    canvas.height = Math.round(crt.clientHeight * dpr);
  }
  new ResizeObserver(resize).observe(crt);

  // ---------- FLOW ----------
  function begin() {
    if (S.mode !== "intro" && S.mode !== "ready") return;
    window.GR_SOUND.unlock();
    window.GR_SOUND.play();
    S.auditDeadline = null;
    S.mode = "maze";
    S.startedAt = performance.now();
    S.legStartedAt = S.startedAt;
    showOnly(null);
    el.status.textContent = "TRACKING";
    setLamps();
    renderRegister();
    toast("LEG 1 · TRACE ACTIVE · FOLLOW THE ROUTE", 2000);
  }

  // Even, unpredictable pacing: each gap is drawn at random from a range
  // (e.g. 8-16 s), so audits are spread across the whole run with no slow start.
  function nextGap() {
    const g = S.rush ? CFG.rushGapSeconds : CFG.auditGapSeconds;
    return (g[0] + Math.random() * (g[1] - g[0])) * 1000;
  }

  function auditTick(dt) {
    if (S.nextAuditIn == null) S.nextAuditIn = nextGap();
    S.sinceAudit += dt;
    if (S.sinceAudit >= S.nextAuditIn) openAudit();
  }

  function openAudit(retry) {
    S.mode = "audit";
    const i = S.answered[S.round] % PER; // slot this answer will fill (or overwrite)
    S.auditSlot = i;
    const idx = auditIndex(S.round, i);
    // With a random code, each audit is built first and its answer becomes that code
    // digit, so every rule is always available. With a fixed code, the audit must hit it.
    const kind = (DEMO && S.forceKind) || (retry && S.audit ? S.audit.kind : nextKind());
    S.audit = makeTask(kind, FIXED_CODE ? S.code[idx] : null, exhibitsFor(S.round));
    S.code[idx] = S.audit.answer;
    S.auditShownAt = performance.now();
    S.auditLocked = false;
    const overwriting = S.earned[S.round][i] !== undefined;
    const slotName = "A" + String(i + 1).padStart(2, "0");
    el.auditNum.textContent = "L" + (S.round + 1) + " \u00b7 " + slotName;
    el.auditRuleLabel.textContent = overwriting ? "ENTER \u00b7 OVERWRITES " + slotName + " (NOW " + S.earned[S.round][i] + ")" : "ENTER";
    el.auditTitle.textContent = TASK_TITLES[S.audit.kind];
    showAuditCard(S.audit, !!AUDIT_LIMIT);
    el.status.textContent = "FROZEN";
    setLamps();
    if (retry) window.GR_SOUND.reissue();
    else window.GR_SOUND.interrupt();
  }

  // Fill the audit device with an audit and (optionally) start its clock.
  // Input is ignored for a moment after new exhibits appear, so a key the player
  // meant for the previous exhibits is never judged against ones they haven't seen.
  const INPUT_GRACE_MS = 400;

  function showAuditCard(a, timed) {
    const pad = a.kind === "numpad";
    S.inputReadyAt = performance.now() + INPUT_GRACE_MS;
    el.numpadTask.classList.toggle("hidden", !pad);
    el.taskArea.classList.toggle("hidden", pad);
    (pad ? el.padSlot : el.taskSlot).appendChild(el.auditFeedback);
    if (pad) {
      buildExhibits(a.digits.length);
      el.exhibits.classList.remove("resolved");
      a.digits.forEach((d, k) => {
        const box = $("ex-" + k);
        box.textContent = d;
        box.parentNode.classList.remove("answer");
      });
      el.auditRule.textContent = a.criterion.text;
      el.auditNote.textContent = a.note ? "(" + a.note + ")" : "";
    } else {
      el.taskArea.classList.remove("resolved");
      window.GR_TASKS.render(a, el.taskArea, taskApi);
    }
    el.auditFeedback.textContent = "AWAITING INPUT_";
    el.auditFeedback.className = "audit-feedback";
    S.auditShownAt = performance.now();
    const extra = pad ? (CFG.auditExtraSeconds || {})[a.criterion.id] || 0 : 0;
    const secs = pad ? AUDIT_LIMIT + extra : (CFG.taskTimeSeconds || {})[a.kind] || AUDIT_LIMIT * 2;
    S.auditLimitMs = secs * 1000;
    S.auditDeadline = timed && AUDIT_LIMIT ? S.auditShownAt + S.auditLimitMs : null;
    el.clock.classList.toggle("hidden", !S.auditDeadline);
    updateClock(S.auditShownAt);
    showOnly("audit");
    el.audit.classList.remove("pop");
    void el.audit.offsetWidth;
    el.audit.classList.add("pop");
  }

  function updateClock(now) {
    if (!S.auditDeadline) return;
    const left = Math.max(0, S.auditDeadline - now);
    el.clockFill.style.width = (100 * left) / S.auditLimitMs + "%";
    el.clockText.textContent = (left / 1000).toFixed(1);
    el.clock.classList.toggle("low", left < 2000);
  }

  // Runs every tick: drains the audit clock and handles running out of time.
  function clockTick(now) {
    if (!S.auditDeadline || S.auditLocked) return;
    updateClock(now);
    if (now < S.auditDeadline) return;
    if (S.mode === "audit") strike("timeout");
    else if (S.mode === "practice") practiceAnswer(null);
  }

  // After a miss, mark the old exhibits as closed and point at the right one.
  function resolveExhibits(a) {
    el.exhibits.classList.add("resolved");
    a.digits.forEach((d, k) => $("ex-" + k).parentNode.classList.toggle("answer", d === a.answer));
  }

  // Every audit verdict is logged to the console (F12) to help check reports.
  function logAudit(verdict, pressed) {
    const a = S.audit;
    S.auditLog.push({ leg: S.round + 1, ms: performance.now() - S.auditShownAt, verdict, kind: a.kind });
    console.log("[GetawayRoute] " + a.kind, verdict, { rule: a.criterion ? a.criterion.id : a.kind, shown: a.digits ? a.digits.join("") : a.solution, answer: a.answer, pressed, ms: Math.round(performance.now() - S.auditShownAt) });
  }

  // Hooks the non-numpad tasks use to answer, play sounds and respect the input grace.
  const taskApi = {
    submit: (value) => (S.mode === "practice" ? practiceAnswer(value) : answerAudit(value)),
    sound: (name) => window.GR_SOUND[name] && window.GR_SOUND[name](),
    ready: () => performance.now() >= (S.inputReadyAt || 0) && !S.auditLocked && !S.paused
  };
  const isCorrect = (a, value) => (a.kind === "numpad" ? Number(value) === a.answer : window.GR_TASKS.check(a, value));

  // value: a digit for the numpad, or the task's own answer (tiles, code text, option).
  function answerAudit(value) {
    if (S.mode !== "audit" || S.auditLocked) return;
    if (performance.now() < (S.inputReadyAt || 0)) return; // too soon: meant for the previous exhibits
    if (S.audit.kind === "numpad") flashKey(el.auditPad, value);
    S.auditLocked = true;
    const ok = isCorrect(S.audit, value);
    const v = S.audit.answer; // the digit this task puts in the register
    logAudit(ok ? "correct" : "wrong", value);
    if (ok) {
      const slot = S.auditSlot;
      const old = S.earned[S.round][slot];
      S.earned[S.round][slot] = v;
      S.answered[S.round]++;
      el.auditFeedback.textContent = old === undefined
        ? "VERIFIED \u00b7 DIGIT " + v + " LOGGED IN A" + String(slot + 1).padStart(2, "0")
        : "VERIFIED \u00b7 A" + String(slot + 1).padStart(2, "0") + " UPDATED " + old + " \u2192 " + v;
      el.auditFeedback.className = "audit-feedback ok";
      window.GR_SOUND.correct();
      renderRegister([S.round, slot]);
      setTimeout(closeAudit, 650);
    } else {
      strike("wrong");
    }
  }

  // A wrong answer or running out of time. Enough strikes restart the current leg.
  function strike(kind) {
    S.auditLocked = true;
    S.strikes++;
    S.stats.strikes++;
    if (kind === "timeout") S.stats.timeouts++;
    renderStrikes();
    const device = el.audit.querySelector(".audit-device");
    device.classList.add("shake");
    window.GR_SOUND.wrong();
    const what = kind === "timeout" ? "TIME'S UP" : "MISMATCH";
    if (kind === "timeout") logAudit("timeout", null);
    if (S.audit.kind === "numpad") resolveExhibits(S.audit); else window.GR_TASKS.reveal(S.audit, el.taskArea);
    el.auditFeedback.className = "audit-feedback bad";
    const why = '<div class="why">' + (S.audit.kind === "numpad" ? "ANSWER: " + S.audit.answer + ". " : "") + explainTask(S.audit) + "</div>";
    if (S.strikes >= MAX_STRIKES) {
      el.auditFeedback.innerHTML = "<div>" + what + " \u00b7 STRIKE " + S.strikes + " \u00b7 LEG SCRUBBED</div>" + why;
      setTimeout(() => { device.classList.remove("shake"); failLeg(); }, 2200);
      return;
    }
    const left = MAX_STRIKES - S.strikes;
    el.auditFeedback.innerHTML = "<div>" + what + " \u00b7 STRIKE " + S.strikes + " \u00b7 " + left + " LEFT</div>" + why;
    setTimeout(() => { device.classList.remove("shake"); if (S.mode === "audit") openAudit(true); }, 2200);
  }

  function closeAudit() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    S.mode = "maze";
    S.sinceAudit = 0;
    S.nextAuditIn = null;
    showOnly(null);
    el.freeze.classList.add("hidden");
    el.status.textContent = "TRACKING";
    setLamps();
    if (roundDone()) {
      if (S.answered[S.round] === PER) toast("LEG " + (S.round + 1) + " REGISTER COMPLETE \u00b7 EXIT UNSEALED \u00b7 AUDITS CONTINUE", 2600);
      else toast("REGISTER UPDATED \u00b7 RE-CHECK YOUR DIGITS", 1800);
      if (atExit()) reachExit();
    }
  }

  function failLeg() {
    S.mode = "failed";
    S.auditDeadline = null;
    el.failStamp.textContent = "LEG " + (S.round + 1) + " SCRUBBED";
    el.btnRetry.textContent = "RESTART LEG " + (S.round + 1);
    el.failMsg.textContent = CFG.failMessage || "";
    el.freeze.classList.add("hidden");
    showOnly("failed");
    el.status.textContent = "SCRUBBED";
    setLamps();
    window.GR_SOUND.sealed();
  }

  // Start the current leg over: new maze, its register row cleared, strikes reset.
  // Earlier legs (their digits and marks) are kept. The case timer keeps running.
  function restartLeg() {
    if (S.mode !== "failed") return;
    S.stats.legRestarts++;
    S.legRestarts[S.round]++;
    S.earned[S.round] = [];
    S.answered[S.round] = 0;
    S.strikes = 0;
    startRoundMaze();
    S.mode = "maze";
    showOnly(null);
    renderRegister();
    renderStrikes();
    el.status.textContent = "TRACKING";
    setLamps();
    window.GR_SOUND.play();
    toast("LEG " + (S.round + 1) + " RESTARTED \u00b7 NEW ROUTE", 2200);
  }

  const atExit = () => S.pos.x === S.maze.exit.x && S.pos.y === S.maze.exit.y;

  // Route penalties: wall hits and turning back add route errors. Too many and
  // the suspect's trail is lost: the current leg's maze is re-randomized.
  function routePenalty(res) {
    if (!res.kind) return false;
    if (res.kind === "wall") S.stats.wallHits++;
    else S.stats.backtracks++;
    renderRouteMeter(true);
    window.GR_SOUND.penalty();
    routeAlarm();
    if (res.exceeded) { rescramble(); return true; }
    const left = res.limit - res.errors;
    toast("ROUTE ERROR \u00b7 " + (res.kind === "wall" ? "WALL CONTACT" : "DOUBLED BACK") + " \u00b7 " + left + " LEFT", 1400);
    return false;
  }

  // Visual alarm: maze lines flash red (~1 s), the screen glitches and the console shakes.
  function routeAlarm() {
    S.alertUntil = performance.now() + 1000;
    const housing = crt.closest(".crt-housing");
    [crt, housing].forEach((n) => n.classList.remove("glitch", "shake-hard"));
    void crt.offsetWidth;
    crt.classList.add("glitch");
    housing.classList.add("shake-hard");
    clearTimeout(S.alarmTimer);
    S.alarmTimer = setTimeout(() => { crt.classList.remove("glitch"); housing.classList.remove("shake-hard"); }, 600);
  }

  function rescramble() {
    S.mode = "scramble";
    S.stats.rescrambles++;
    el.freeze.textContent = "SIGNAL LOST \u00b7 RE-ACQUIRING";
    el.freeze.classList.remove("hidden");
    el.status.textContent = "SIGNAL LOST";
    crt.classList.add("static");
    toast("TOO MANY ROUTE ERRORS \u00b7 TRAIL SCRAMBLED", 2400);
    window.GR_SOUND.sealed();
    setLamps();
    setTimeout(() => {
      if (S.mode !== "scramble") return;
      crt.classList.remove("static");
      el.freeze.classList.add("hidden");
      el.freeze.textContent = "TRACE FROZEN";
      startRoundMaze();
      S.mode = "maze";
      el.status.textContent = "TRACKING";
      setLamps();
      toast("NEW ROUTE ACQUIRED \u00b7 AUDIT DIGITS KEPT", 2000);
    }, 1600);
  }

  function move(dx, dy, repeat) {
    if (S.mode !== "maze") return;
    const { x, y } = S.pos;
    if (!window.GR_MAZE.canMove(S.maze, x, y, dx, dy)) {
      if (!repeat) window.GR_SOUND.bump();
      routePenalty(S.route.bump(!!repeat));
      return;
    }
    S.pos = { x: x + dx, y: y + dy };
    const prev = S.trail[S.trail.length - 2];
    const backtrack = !!(prev && prev.x === S.pos.x && prev.y === S.pos.y);
    if (backtrack) { S.trail.pop(); window.GR_SOUND.stepBack(); }
    else { S.trail.push({ ...S.pos }); window.GR_SOUND.step(); }
    if (routePenalty(S.route.step(backtrack))) return;
    if (atExit()) {
      if (!roundDone()) {
        const left = PER - S.earned[S.round].length;
        toast("EXIT SEALED · " + left + " AUDIT" + (left === 1 ? "" : "S") + " LEFT · BACK TO BACK", 2600);
        window.GR_SOUND.sealed();
        if (!S.rush) {
          S.rush = true;
          const quick = nextGap();
          if (S.nextAuditIn == null || S.nextAuditIn - S.sinceAudit > quick) S.nextAuditIn = S.sinceAudit + quick;
        }
      } else {
        reachExit();
      }
    }
  }

  function reachExit() {
    S.mode = "exit";
    S.legMs[S.round] = performance.now() - S.legStartedAt;
    S.revealed[S.round] = true;
    renderRegister();
    const last = S.round === ROUNDS - 1;
    el.exitHead.textContent = "> LEG " + (S.round + 1) + " OF " + ROUNDS + " · SUSPECT EXIT LOCATED";
    el.markLabel.textContent = "MARK LEFT AT SCENE · L" + (S.round + 1);
    el.exitSymbol.innerHTML = window.GR_SYMBOLS.svg(S.marks[S.round], "big");
    el.roundEnd.classList.toggle("hidden", last);
    el.codeEntry.classList.toggle("hidden", !last);
    if (last) {
      S.entry = [];
      el.finalFeedback.textContent = " ";
      el.finalFeedback.className = "final-feedback";
      renderEntry();
    } else {
      el.roundEndText.textContent = "The suspect switched vehicles. Leg " + (S.round + 2) + " of " + ROUNDS + " is coming in.";
    }
    showOnly("exitpanel");
    el.status.textContent = "EXIT REACHED";
    setLamps();
    window.GR_SOUND.found();
  }

  function nextRound() {
    if (S.mode !== "exit" || S.round >= ROUNDS - 1) return;
    S.round++;
    S.legStartedAt = performance.now();
    S.strikes = 0; // strikes count per leg
    renderStrikes();
    window.GR_SOUND.play();
    startRoundMaze();
    S.mode = "maze";
    showOnly(null);
    renderRegister();
    el.status.textContent = "TRACKING";
    setLamps();
    const [w, h] = mazeSizeFor(S.round);
    toast("LEG " + (S.round + 1) + " \u00b7 BIGGER ROUTE " + w + "\u00d7" + h + " \u00b7 " + exhibitsFor(S.round) + " EXHIBITS PER AUDIT", 3000);
  }

  function renderEntry() {
    // One row per leg, laid out like the register: 4 digits then the decoded mark.
    el.codeDisplay.innerHTML = "";
    for (let r = 0; r < ROUNDS; r++) {
      const row = document.createElement("div");
      row.className = "cd-row";
      row.innerHTML = '<span class="cd-leg">L' + (r + 1) + "</span>";
      for (let j = 0; j <= PER; j++) {
        const i = r * (PER + 1) + j;
        const b = document.createElement("div");
        b.className = "cd-box" + (j === PER ? " mark" : "") + (i === S.entry.length ? " cursor" : "");
        b.textContent = S.entry[i] !== undefined ? S.entry[i] : "";
        row.appendChild(b);
      }
      el.codeDisplay.appendChild(row);
    }
  }

  function pressFinal(k) {
    if (S.mode !== "exit" || S.round !== ROUNDS - 1) return;
    flashKey(el.finalPad, k);
    if (k === "CLR") S.entry = [];
    else if (k === "DEL") S.entry.pop();
    else if (k === "ENT") return submitFinal();
    else if (S.entry.length < S.code.length) S.entry.push(Number(k));
    el.finalFeedback.textContent = " ";
    el.finalFeedback.className = "final-feedback";
    renderEntry();
  }

  function submitFinal() {
    if (S.entry.length < S.code.length) {
      el.finalFeedback.textContent = "CODE INCOMPLETE · " + S.code.length + " DIGITS REQUIRED";
      el.finalFeedback.className = "final-feedback bad";
      window.GR_SOUND.wrong();
      return;
    }
    S.stats.attempts++;
    if (S.entry.join("") === S.code.join("")) return closeCase();
    el.finalFeedback.textContent = "ACCESS DENIED · CHECK THE REGISTER AND THE CASE KEY";
    el.finalFeedback.className = "final-feedback bad";
    el.codeDisplay.classList.add("shake");
    setTimeout(() => el.codeDisplay.classList.remove("shake"), 500);
    window.GR_SOUND.wrong();
    S.entry = [];
    setTimeout(renderEntry, 500);
  }

  function renderCharts(sum) {
    const C = window.GR_CHARTS;
    $("chart-legs").innerHTML = C.legChart(S.legMs, S.legRestarts, { width: 380, height: 128 });
    $("chart-audits").innerHTML = C.auditChart(S.auditLog, { width: 380, height: 128, limitSec: AUDIT_LIMIT });
    $("chart-audit-count").textContent = "\u00b7 " + sum.total + " PLAYED \u00b7 " + sum.correct + " RIGHT \u00b7 " + sum.wrong + " WRONG \u00b7 " + sum.timeout + " TIMED OUT";
  }

  function closeCase() {
    S.mode = "closed";
    S.endedAt = performance.now();
    const sum = window.GR_CHARTS.auditSummary(S.auditLog);
    $("st-time").textContent = fmtTime(S.endedAt - S.startedAt);
    $("st-audits").textContent = sum.correct + " of " + sum.total;
    $("st-errors").textContent = S.stats.strikes + " (" + S.stats.timeouts + " timed out) \u00b7 " + S.stats.legRestarts + " leg restart" + (S.stats.legRestarts === 1 ? "" : "s");
    $("st-rt").textContent = sum.correct ? (sum.meanCorrectMs / 1000).toFixed(2) + " s" : "--";
    $("st-attempts").textContent = S.stats.attempts;
    $("st-route").textContent = S.stats.wallHits + " wall \u00b7 " + S.stats.backtracks + " back \u00b7 " + S.stats.rescrambles + " scrambles";
    const sc = window.GR_CHARTS.switchCost(S.auditLog);
    $("st-switch").textContent = sc.costMs === null ? "--"
      : (sc.costMs >= 0 ? "+" : "") + (sc.costMs / 1000).toFixed(2) + " s (" + (sc.switchMs / 1000).toFixed(2) + " vs " + (sc.repeatMs / 1000).toFixed(2) + ")";
    el.successMsg.textContent = CFG.successMessage || "";
    renderCharts(sum);
    renderRegister();
    showOnly("closed");
    el.status.textContent = "CASE CLOSED";
    setLamps();
    window.GR_SOUND.win();
    console.log("[GetawayRoute] case closed", {
      timeMs: Math.round(S.endedAt - S.startedAt), code: S.code.join(""), legMs: S.legMs.map(Math.round),
      audits: S.auditLog.map((a) => ({ leg: a.leg, ms: Math.round(a.ms), verdict: a.verdict })),
      strikes: S.stats.strikes, timeouts: S.stats.timeouts, legRestarts: S.stats.legRestarts, attempts: S.stats.attempts,
      wallHits: S.stats.wallHits, backtracks: S.stats.backtracks, rescrambles: S.stats.rescrambles
    });
  }

  // ---------- INPUT ----------
  const MOVES = {
    ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
    w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0], W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0]
  };

  // Digit from either the top row or the numpad. Uses e.code so the numpad works
  // even when NumLock is off (then e.key is "End", "ArrowDown", "PageDown", ...).
  function digitFrom(e) {
    const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code || "");
    if (m) return m[1];
    return /^[0-9]$/.test(e.key) ? e.key : null;
  }

  document.addEventListener("keydown", (e) => {
    if (window.GR_SETTINGS && window.GR_SETTINGS.isOpen()) return;
    const digit = digitFrom(e);
    if (e.ctrlKey && e.shiftKey && (e.key === "N" || e.key === "n")) { e.preventDefault(); newCase(); return; }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === "Escape" && (S.paused || PAUSABLE.includes(S.mode))) { e.preventDefault(); setPaused(!S.paused, true); return; }
    if (S.paused) { e.preventDefault(); return; }
    if (S.mode === "maze" && MOVES[e.key] && !/^Numpad/.test(e.code || "")) {
      e.preventDefault();
      move(MOVES[e.key][0], MOVES[e.key][1], e.repeat);
    } else if ((S.mode === "audit" || S.mode === "practice") && curTask() && curTask().kind !== "numpad") {
      if (S.mode === "practice" && S.practice.answered && e.key === "Enter") { e.preventDefault(); practiceNext(); return; }
      if (e.target && e.target.tagName === "INPUT") return; // typing a code
      if (!e.repeat && !S.auditLocked && window.GR_TASKS.key(curTask(), e, digit, el.taskArea, taskApi)) e.preventDefault();
    } else if (S.mode === "audit" && digit !== null) {
      e.preventDefault();
      if (!e.repeat) answerAudit(digit);
    } else if (S.mode === "exit" && S.round < ROUNDS - 1) {
      if (e.key === "Enter") { e.preventDefault(); nextRound(); }
    } else if (S.mode === "exit") {
      if (digit !== null) { e.preventDefault(); if (!e.repeat) pressFinal(digit); }
      else if (e.key === "Backspace") { e.preventDefault(); pressFinal("DEL"); }
      else if (e.key === "Delete" || e.key === "Escape") { e.preventDefault(); pressFinal("CLR"); }
      else if (e.key === "Enter") { e.preventDefault(); pressFinal("ENT"); }
    } else if (S.mode === "practice") {
      if (!S.practice.answered && digit !== null) { e.preventDefault(); if (!e.repeat) practiceAnswer(digit); }
      else if (S.practice.answered && e.key === "Enter") { e.preventDefault(); practiceNext(); }
    } else if (S.mode === "intro" && e.key === "Enter") {
      e.preventDefault(); startBriefing();
    } else if (S.mode === "ready" && e.key === "Enter") {
      e.preventDefault(); begin();
    } else if (S.mode === "failed" && e.key === "Enter") {
      e.preventDefault(); restartLeg();
    } else if (e.key.startsWith("Arrow") || e.key === " ") {
      e.preventDefault();
    }
  });

  // ---------- PRACTICE ----------
  // Practice walks through each kind of interrupt once (numpad first), with a tip.
  const PRACTICE_TIPS = {
    numpad: "Read the rule, find the matching digit among the exhibits, then type it (top row or numpad) or click the keypad. \"Left-most\" reads from Exhibit A; \"middle value\" means by size; 0 is even.",
    check: "Tick the box (or press Space), then select every tile with the symbol shown IN THE COLOUR shown: the same shape in the other colour doesn't count, nor do look-alikes. Turned or flipped symbols still count. Keys 1-9 match the numpad layout; ENTER verifies. The number of tiles goes into the register.",
    code: "Type the warped six-character code exactly and press ENTER. Letters are never B, G, I, O, Q, S, V or Z, and there is exactly one digit. That digit goes into the register.",
    stroop: "Two questions take turns: WHAT COLOUR IS THE INK? (the colour you see) or WHAT DOES THE WORD SAY? (just read it). Press the number of that colour, 1-4.",
    ledger: "Start from the opening balance, add what was RECEIVED and take away what was PAID OUT, in order. Press the closing balance (always 0-9).",
    plate: "A number plate shows for under two seconds, then hides. Remember all six digits: you'll be asked for the one in the lit position (counted from the left)."
  };
  const PRACTICE_KINDS = KINDS.slice();
  const curTask = () => (S.mode === "practice" ? S.practice.audit : S.audit);

  function startBriefing() {
    window.GR_SOUND.unlock();
    if (!PRACTICE) return begin();
    S.mode = "practice";
    S.practice.index = 0;
    el.status.textContent = "PRACTICE";
    practiceShow();
  }

  function practiceShow() {
    const i = S.practice.index;
    const kind = PRACTICE_KINDS[i % PRACTICE_KINDS.length];
    const a = kind === "numpad" ? Object.assign(practiceGen.make(null, BASE_EXHIBITS), { kind }) : window.GR_TASKS.make(kind, Math.random, null);
    S.practice.audit = a;
    S.practice.answered = false;
    S.auditLocked = false;
    const timed = AUDIT_LIMIT > 0 && i === PRACTICE - 1; // the last practice audit has the clock
    el.auditTitle.textContent = "PRACTICE \u00b7 " + TASK_TITLES[kind].replace("EVIDENCE-ID ", "");
    el.auditNum.textContent = (i + 1) + " / " + PRACTICE;
    el.auditRuleLabel.textContent = "ENTER";
    showAuditCard(a, timed);
    const tip = PRACTICE_TIPS[kind] + (timed ? " This one runs on the clock, as in the real trace." : "");
    el.auditFeedback.innerHTML = '<div class="coach"><b>BRIEFING ' + (i + 1) + "/" + PRACTICE + ".</b> " + tip + "</div>";
    window.GR_SOUND.interrupt();
  }

  // value = the player's answer, or null when the practice clock ran out.
  function practiceAnswer(value) {
    if (S.mode !== "practice" || S.practice.answered) return;
    const a = S.practice.audit;
    if (value !== null && a.kind === "numpad") flashKey(el.auditPad, value);
    S.practice.answered = true;
    S.auditLocked = true;
    const ok = value !== null && isCorrect(a, value);
    const head = ok ? "CORRECT." : value === null ? "TIME'S UP. In the trace this is a strike." : a.kind === "numpad" ? "NOT QUITE: the answer is " + a.answer + "." : "NOT QUITE.";
    if (!ok && a.kind !== "numpad") window.GR_TASKS.reveal(a, el.taskArea);
    if (ok) window.GR_SOUND.correct(); else window.GR_SOUND.wrong();
    const last = S.practice.index >= PRACTICE - 1;
    el.auditFeedback.className = "audit-feedback " + (ok ? "ok" : "bad");
    el.auditFeedback.innerHTML = '<div class="coach"><b>' + head + "</b> " + explainTask(a) +
      '<button class="key small orange practice-next" id="btn-practice-next">' + (last ? "FINISH PRACTICE" : "NEXT") + " \u25b8</button></div>";
  }

  function practiceNext() {
    if (S.mode !== "practice" || !S.practice.answered) return;
    S.practice.index++;
    if (S.practice.index < PRACTICE) return practiceShow();
    S.mode = "ready";
    S.auditDeadline = null;
    showOnly("ready");
    el.status.textContent = "STANDBY";
  }

  el.auditPad.addEventListener("click", (e) => {
    const b = e.target.closest(".pad-key");
    if (b && S.mode === "practice" && !S.practice.answered) practiceAnswer(b.dataset.key);
  });
  el.auditFeedback.addEventListener("click", (e) => {
    if (e.target.closest("#btn-practice-next")) practiceNext();
  });

  // ---------- PAUSE ----------
  // Esc (or the setup panel) pauses everything: maze clock, audit clock, case timer.
  const PAUSABLE = ["maze", "audit", "practice", "scramble"];
  function setPaused(on, showScreen) {
    const now = performance.now();
    if (on && !S.paused) {
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      S.paused = true;
      S.pausedAt = now;
    } else if (!on && S.paused) {
      const away = now - S.pausedAt;
      if (S.auditDeadline) S.auditDeadline += away;
      if (S.inputReadyAt) S.inputReadyAt += away;
      S.auditShownAt += away;
      if (S.startedAt) S.startedAt += away;
      if (S.legStartedAt) S.legStartedAt += away;
      S.paused = false;
    }
    el.paused.classList.toggle("hidden", !(S.paused && showScreen));
    el.status.textContent = S.paused && showScreen ? "PAUSED" : { maze: "TRACKING", audit: "FROZEN", practice: "PRACTICE", scramble: "SIGNAL LOST" }[S.mode] || el.status.textContent;
  }
  el.paused.addEventListener("click", () => setPaused(false));

  // Facilitator setup pauses the game while it is open.
  $("btn-setup").addEventListener("click", (e) => { e.currentTarget.blur(); window.GR_SETTINGS.open(); });
  document.addEventListener("gr-settings", (e) => setPaused(e.detail.open, false));

  $("btn-begin").addEventListener("click", startBriefing);
  $("btn-begin-real").addEventListener("click", begin);
  $("btn-again").addEventListener("click", newCase);
  $("btn-export").addEventListener("click", () => {
    const csv = window.GR_CHARTS.resultsCsv(S.auditLog, S.legMs, S.legRestarts);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "getaway-route-" + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-") + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $("btn-retry").addEventListener("click", restartLeg);
  $("btn-next-round").addEventListener("click", (e) => { e.currentTarget.blur(); nextRound(); });
  $("btn-reset").addEventListener("click", (e) => {
    e.currentTarget.blur();
    if (["intro", "closed", "failed"].includes(S.mode) || confirm("Abandon this case and open a new one?")) newCase();
  });
  const soundBtn = $("btn-sound");
  function setSound(on) {
    window.GR_SOUND.setEnabled(on);
    soundBtn.textContent = "SOUND: " + (on ? "ON" : "OFF");
  }
  soundBtn.addEventListener("click", () => { setSound(!window.GR_SOUND.isEnabled()); soundBtn.blur(); });
  setSound(CFG.sound !== false);

  buildPad(el.auditPad, ["7", "8", "9", "4", "5", "6", "1", "2", "3", null, "0", null], answerAudit);
  buildPad(el.finalPad, ["7", "8", "9", "4", "5", "6", "1", "2", "3", "CLR", "0", "ENT"], pressFinal);

  // ---------- LOOP ----------
  // Game clock runs on a timer (not animation frames) so audit timing stays
  // accurate even if the browser slows down drawing.
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const dt = Math.min(1000, now - last);
    last = now;
    if (S.paused) return;
    if (S.startedAt && S.mode !== "closed") el.caseTimer.textContent = fmtTime(now - S.startedAt);
    if (S.mode === "maze") auditTick(dt);
    clockTick(now);
  }, 50);

  function frame(now) {
    window.GR_MAZE.draw(canvas, S.maze, {
      pos: S.pos, trail: S.trail,
      frozen: S.mode !== "maze",
      alert: S.alertUntil ? (S.alertUntil - now) / 1000 : 0,
      exitSealed: !roundDone()
    }, now);
    requestAnimationFrame(frame);
  }

  if (DEMO) window.__GR = () => S; // rehearsal/debug only
  newCase();
  resize();
  requestAnimationFrame(frame);
})();
