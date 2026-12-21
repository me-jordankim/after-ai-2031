// 배당일 화면 동작입니다.
// 첫 화면 → 조건 입력(모두 선택) → 이야기 → 결말(행복·평범·절망 탭) 순서로 진행합니다.
// 조건과 진행 상황은 이 브라우저의 localStorage에만 저장합니다.
(() => {
  const SAVE_KEY = "baedangil.save.v2";
  const PROFILE_KEY = "baedangil.profile.v2";
  const STEP_MS = 650;

  const $ = (id) => document.getElementById(id);
  const story = $("story");
  const intro = $("intro");
  const profileView = $("profile");
  const statsBar = $("stats");

  let raw = {}; // 독자가 고른 조건 원본
  let state;
  let log; // [{ node, choice }] 선택 기록
  let queue = [];
  let timer = null;
  let instant = false;

  const read = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const save = () => localStorage.setItem(SAVE_KEY, JSON.stringify({ raw, log }));

  const val = (v, s) => (typeof v === "function" ? v(s) : v);
  const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };

  // ---------- 조건 입력 ----------
  const renderProfileForm = () => {
    const form = $("profile-fields");
    form.innerHTML = "";
    for (const f of window.PROFILE_FIELDS) {
      if (f.showIf && !f.showIf(raw)) {
        delete raw[f.key];
        continue;
      }
      const row = el("div", "field");
      row.appendChild(el("div", "field-label", `${esc(f.label)}${f.multi ? ' <span class="multi">복수 선택</span>' : ""}`));
      if (f.hint) row.appendChild(el("div", "field-hint", esc(f.hint)));
      const chips = el("div", "chips");
      for (const [value, label] of f.options) {
        const on = f.multi ? (raw[f.key] || []).includes(value) : raw[f.key] === value;
        const chip = el("button", "chip" + (on ? " on" : ""), esc(label));
        chip.type = "button";
        chip.setAttribute("aria-pressed", on);
        chip.addEventListener("click", () => {
          if (f.multi) {
            let list = raw[f.key] || [];
            if (list.includes(value)) list = list.filter((x) => x !== value);
            else if (value === "none") list = ["none"];
            else list = list.filter((x) => x !== "none").concat(value);
            if (list.length) raw[f.key] = list;
            else delete raw[f.key];
          } else if (raw[f.key] === value) delete raw[f.key];
          else raw[f.key] = value;
          renderProfileForm();
        });
        chips.appendChild(chip);
      }
      row.appendChild(chips);
      form.appendChild(row);
    }
    const n = Object.keys(raw).length;
    $("profile-count").textContent = n ? `${n}개 항목 선택` : "선택 항목 없음";
  };

  const profileSummary = () => {
    const parts = window.PROFILE_FIELDS.filter((f) => raw[f.key] != null).map((f) => {
      const vals = [].concat(raw[f.key]);
      const labels = vals.map((v) => f.options.find((o) => o[0] === v)?.[1]).filter(Boolean);
      return `<li><span>${esc(f.label)}</span>${esc(labels.join(", "))}</li>`;
    });
    return parts.length ? `<ul class="profile-list">${parts.join("")}</ul>` : '<p class="muted">입력한 조건 없음. 기본 설정(30대, 사무·전문직, 서울, 월세)으로 읽었습니다.</p>';
  };

  // ---------- 상태 ----------
  const freshState = () => {
    const p = window.deriveProfile(raw);
    return { p, savings: p.savings, bond: 0, voice: 0, flags: {} };
  };

  const applyEffect = (effect) => {
    if (!effect) return;
    for (const key of ["savings", "bond", "voice"]) {
      if (effect[key]) {
        state[key] = Math.max(0, state[key] + effect[key]);
        flash(key);
      }
    }
    if (effect.flags) Object.assign(state.flags, effect.flags);
    renderStats();
  };

  const dots = (n, max = 3) => Array.from({ length: max }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("");

  const renderStats = () => {
    statsBar.innerHTML = `
      <div class="stat" data-key="savings"><span>비상금</span><b>${state.savings.toLocaleString()}만 원</b></div>
      <div class="stat" data-key="bond"><span>이웃 관계</span><b class="dots">${dots(state.bond)}</b></div>
      <div class="stat" data-key="voice"><span>시민 참여</span><b class="dots">${dots(state.voice)}</b></div>`;
  };

  const flash = (key) => {
    if (instant) return;
    requestAnimationFrame(() => {
      const e = statsBar.querySelector(`[data-key="${key}"]`);
      if (!e) return;
      e.classList.remove("flash");
      void e.offsetWidth;
      e.classList.add("flash");
    });
  };

  // ---------- 본문 그리기 ----------
  const blockEl = (b) => {
    if (typeof b === "string") b = { t: "p", s: b };
    const text = val(b.s, state);
    if (b.t === "notice") return el("div", "notice", `<div class="from">${esc(b.from || "알림")}</div><div class="msg">${esc(text)}</div>`);
    if (b.t === "d") return el("p", "dialogue", `“${esc(text)}”`);
    if (b.t === "chapter") return el("h2", "chapter", esc(text));
    return el("p", "para", esc(text));
  };

  // 함수 문단은 null을 돌려주면 건너뜁니다.
  const normalize = (b) => (typeof b === "function" ? { t: "p", s: b(state) } : b);
  const visible = (b) => {
    if (b == null) return false;
    if (typeof b === "string") return true;
    if (b.if && !b.if(state)) return false;
    return val(b.s, state) != null;
  };

  const enqueue = (fn) => {
    queue.push(fn);
    if (!timer) pump();
  };
  const pump = () => {
    if (!queue.length) {
      timer = null;
      return;
    }
    queue.shift()();
    if (instant) return pump();
    timer = setTimeout(pump, STEP_MS);
  };
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    const prev = instant;
    instant = true;
    while (queue.length) queue.shift()();
    instant = prev;
  };

  const append = (node) => {
    if (!instant) node.classList.add("enter");
    story.appendChild(node);
    if (!instant) window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
  };

  const showBlocks = (blocks) => {
    (blocks || []).forEach((b) =>
      enqueue(() => {
        const nb = normalize(b);
        if (visible(nb)) append(blockEl(nb));
      })
    );
  };

  const goTo = (id) => {
    if (id === "ending") return showEnding();
    const node = window.STORY[id];
    if (!node) throw new Error("없는 장면: " + id);
    if (node.onEnter) node.onEnter(state);
    if (node.chapter) enqueue(() => append(blockEl({ t: "chapter", s: node.chapter })));
    showBlocks(node.blocks);
    enqueue(() => (node.choices ? showChoices(id, node) : showContinue(val(node.next, state))));
  };

  const showChoices = (id, node) => {
    const box = el("div", "choices");
    node.choices.forEach((c, i) => {
      if (c.if && !c.if(state)) return;
      const btn = el("button", "choice", esc(val(c.text, state)));
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        choose(id, i);
      });
      box.appendChild(btn);
    });
    append(box);
  };

  const showContinue = (next) => {
    const box = el("div", "choices");
    const btn = el("button", "continue", "계속");
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      box.remove();
      log.push({ node: next, choice: null });
      save();
      goTo(next);
    });
    box.appendChild(btn);
    append(box);
  };

  const choose = (id, i) => {
    const c = window.STORY[id].choices[i];
    [...story.querySelectorAll(".choices")].pop()?.remove();
    append(el("p", "chosen", esc(val(c.text, state))));
    applyEffect(c.effect);
    log.push({ node: id, choice: i, text: val(c.text, state) });
    save();
    showBlocks(c.after);
    goTo(val(c.next, state));
  };

  // ---------- 결말 ----------
  const endingTextHtml = (key) =>
    window.ENDINGS[key].blocks
      .map(normalize)
      .filter(visible)
      .map((b) => blockEl(b).outerHTML)
      .join("");

  const summaryHtml = (key) => {
    const e = window.ENDINGS[key];
    const rows = e.summary(state).map(([k, v]) => `<li><span>${esc(k)}</span>${esc(v)}</li>`).join("");
    return `<div class="ending-summary"><h4>요약</h4><p class="logline">${esc(e.logline)}</p><ul>${rows}</ul></div>`;
  };

  const showEnding = () => {
    const reached = window.decideEnding(state);
    const e = window.ENDINGS[reached];
    enqueue(() => append(el("div", "ending-mark", `${esc(e.label)} · ${esc(e.title)}`)));
    showBlocks(e.blocks);
    enqueue(() => {
      append(endingPanel(reached));
      localStorage.removeItem(SAVE_KEY);
    });
  };

  const endingPanel = (reached) => {
    const panel = el("section", "ending-panel");
    const tabs = window.ENDING_ORDER.map(
      (k) => `<button class="tab tab-${k}${k === reached ? " active" : ""}" data-k="${k}">${esc(window.ENDINGS[k].label)}${k === reached ? '<em>당신의 결말</em>' : ""}</button>`
    ).join("");
    panel.innerHTML = `
      <h3>세 갈래 결말</h3>
      <p class="muted">선택에 따라 행복, 평범, 절망 결말 가운데 하나에 닿습니다. 다른 탭을 누르면 다른 선택을 했을 때의 결말을 읽을 수 있습니다.</p>
      <div class="tabs" role="tablist">${tabs}</div>
      <div class="tab-body"></div>
      <div class="recap">
        <h4>입력한 조건</h4>
        ${profileSummary()}
        <h4>당신이 고른 길</h4>
        <ol class="picks">${log.filter((l) => l.choice != null).map((l) => `<li>${esc(l.text || "")}</li>`).join("")}</ol>
      </div>
      <p class="disclaimer">이 이야기는 소설입니다. 등장하는 수치와 전망은 지어낸 것이며, 투자나 주거 결정의 근거가 아닙니다.</p>
      <div class="end-actions">
        <button class="continue" data-act="same">같은 조건으로 다시 읽기</button>
        <button class="ghost" data-act="change">조건 바꿔 다시 읽기</button>
      </div>`;

    const body = panel.querySelector(".tab-body");
    const show = (k) => {
      panel.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.k === k));
      const e = window.ENDINGS[k];
      const isReached = k === reached;
      body.innerHTML = `
        <div class="tab-title">${esc(e.title)}</div>
        ${summaryHtml(k)}
        ${isReached ? '<p class="muted">이 결말의 전문은 위에 있습니다.</p>' : `<div class="alt-text">${endingTextHtml(k)}</div><p class="hint"><span>이 결말로 가는 길</span>${esc(e.hint)}</p>`}`;
    };
    panel.querySelectorAll(".tab").forEach((t) =>
      t.addEventListener("click", (ev) => {
        ev.stopPropagation();
        show(t.dataset.k);
      })
    );
    panel.querySelector('[data-act="same"]').addEventListener("click", (ev) => {
      ev.stopPropagation();
      startStory(false);
    });
    panel.querySelector('[data-act="change"]').addEventListener("click", (ev) => {
      ev.stopPropagation();
      openProfile();
    });
    show(reached);
    return panel;
  };

  // ---------- 화면 전환 ----------
  const openProfile = () => {
    flush();
    intro.hidden = true;
    story.innerHTML = "";
    statsBar.hidden = true;
    profileView.hidden = false;
    raw = read(PROFILE_KEY, {});
    renderProfileForm();
    window.scrollTo({ top: 0 });
  };

  const startStory = (resume) => {
    flush();
    intro.hidden = true;
    profileView.hidden = true;
    story.innerHTML = "";
    statsBar.hidden = false;
    const saved = resume ? read(SAVE_KEY, null) : null;
    if (saved) raw = saved.raw || {};
    state = freshState();
    renderStats();
    log = [];
    window.scrollTo({ top: 0 });
    if (!saved || !saved.log?.length) {
      save();
      goTo("start");
      return;
    }
    // 저장된 선택을 애니메이션 없이 다시 재생합니다.
    instant = true;
    goTo("start");
    for (const step of saved.log) {
      if (step.choice == null) {
        [...story.querySelectorAll(".choices")].pop()?.remove();
        log.push(step);
        goTo(step.node);
      } else choose(step.node, step.choice);
    }
    instant = false;
    save();
    window.scrollTo({ top: document.body.scrollHeight });
  };

  document.addEventListener("click", () => {
    if (timer) flush();
  });

  $("begin").addEventListener("click", (e) => {
    e.stopPropagation();
    openProfile();
  });
  $("profile-start").addEventListener("click", (e) => {
    e.stopPropagation();
    localStorage.setItem(PROFILE_KEY, JSON.stringify(raw));
    startStory(false);
  });
  $("profile-skip").addEventListener("click", (e) => {
    e.stopPropagation();
    raw = {};
    localStorage.setItem(PROFILE_KEY, "{}");
    startStory(false);
  });
  $("profile-reset").addEventListener("click", (e) => {
    e.stopPropagation();
    raw = {};
    renderProfileForm();
  });

  const resumeBtn = $("resume");
  if (read(SAVE_KEY, null)?.log?.length) {
    resumeBtn.hidden = false;
    resumeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      startStory(true);
    });
  }
})();
