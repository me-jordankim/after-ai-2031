// 배당일 화면 동작입니다.
// 첫 화면 → 조건 입력(모두 선택) → 이야기(전체판 또는 3분 요약판) → 결말(행복·평범·절망 탭) 순서로 진행합니다.
// 조건과 진행 상황은 이 브라우저의 localStorage에만 저장합니다.
// 공유 링크(/r/코드)로 들어오면 보낸 사람의 결말을 먼저 보여 줍니다.
(() => {
  const SAVE_KEY = "baedangil.save.v3";
  const PROFILE_KEY = "baedangil.profile.v2";
  const FRIEND_KEY = "baedangil.friend.v1";
  const REPO_URL = "https://github.com/me-jordankim/after-ai-2031";
  const STEP_MS = { full: 650, quick: 380 };

  const $ = (id) => document.getElementById(id);
  const story = $("story");
  const intro = $("intro");
  const profileView = $("profile");
  const sharedView = $("shared");
  const statsBar = $("stats");

  let raw = {}; // 독자가 고른 조건 원본
  let mode = "full";
  let state;
  let log; // [{ node, choice, text }] 진행 기록
  let queue = [];
  let timer = null;
  let instant = false;

  const read = (key, fallback, store = localStorage) => {
    try {
      return JSON.parse(store.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const save = () => localStorage.setItem(SAVE_KEY, JSON.stringify({ raw, mode, log }));

  const val = (v, s) => (typeof v === "function" ? v(s) : v);
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };
  const showOnly = (view) => {
    for (const v of [intro, profileView, sharedView]) v.hidden = v !== view;
    if (view) story.innerHTML = "";
    statsBar.hidden = !!view;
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
    $("mode-label").textContent = mode === "quick" ? "3분 요약판" : "전체판";
  };

  const labelOf = (key, v) => window.PROFILE_FIELDS.find((f) => f.key === key)?.options.find((o) => o[0] === v)?.[1];

  const profileSummary = (r, s) => {
    const parts = window.PROFILE_FIELDS.filter((f) => r[f.key] != null).map((f) => {
      const labels = [].concat(r[f.key]).map((v) => labelOf(f.key, v)).filter(Boolean);
      return `<li><span>${esc(f.label)}</span>${esc(labels.join(", "))}</li>`;
    });
    const notes = [];
    if (s.p.incomeDefaulted) notes.push(`가구 연 소득은 2026년 기준 중위소득(${s.p.householdSize}인 가구 월 ${Math.round(s.p.medianMonthly / 10000).toLocaleString()}만 원)으로 계산했습니다.`);
    if (r.extra == null || r.stocks == null) notes.push("입력하지 않은 자산 항목은 없음으로 봤습니다.");
    if (!parts.length) notes.unshift("입력한 조건이 없어 기본 설정(30대, 사무·전문직, 서울, 월세)으로 읽었습니다.");
    return (parts.length ? `<ul class="profile-list">${parts.join("")}</ul>` : "") + notes.map((n) => `<p class="muted">${esc(n)}</p>`).join("");
  };

  // ---------- 상태 ----------
  const freshState = (r) => {
    const p = window.deriveProfile(r);
    return { p, savings: p.savings, bond: 0, voice: 0, flags: {} };
  };

  const applyEffectTo = (s, effect) => {
    if (!effect) return;
    for (const key of ["savings", "bond", "voice"]) if (effect[key]) s[key] = Math.max(0, s[key] + effect[key]);
    if (effect.flags) Object.assign(s.flags, effect.flags);
  };

  // 화면 없이 선택만 따라가 최종 상태를 계산합니다. 공유 링크를 받은 쪽에서 씁니다.
  const replayState = (r, choices) => {
    const s = freshState(r);
    let id = "start";
    let i = 0;
    const picked = [];
    for (let guard = 0; guard < 50 && id !== "ending"; guard++) {
      const node = window.STORY[id];
      if (!node) break;
      if (node.onEnter) node.onEnter(s);
      if (node.choices) {
        const c = node.choices[choices[i++]];
        if (!c) break;
        picked.push(val(c.text, s));
        applyEffectTo(s, c.effect);
        id = val(c.next, s);
      } else id = val(node.next, s);
    }
    return { state: s, picked };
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

  const applyEffect = (effect) => {
    if (!effect) return;
    applyEffectTo(state, effect);
    for (const key of ["savings", "bond", "voice"]) if (effect[key]) flash(key);
    renderStats();
  };

  // ---------- 본문 그리기 ----------
  const blockEl = (b, s = state) => {
    if (typeof b === "string") b = { t: "p", s: b };
    const text = val(b.s, s);
    if (b.t === "notice") return el("div", "notice", `<div class="from">${esc(b.from || "알림")}</div><div class="msg">${esc(text)}</div>`);
    if (b.t === "d") return el("p", "dialogue", `“${esc(text)}”`);
    if (b.t === "th") return el("p", "thought", `'${esc(text)}'`);
    if (b.t === "chapter") return el("h2", "chapter", esc(text));
    return el("p", "para", esc(text));
  };

  // 함수 문단은 null을 돌려주면 건너뜁니다.
  const normalize = (b, s = state) => (typeof b === "function" ? { t: "p", s: b(s) } : b);
  const visible = (b, s = state) => {
    if (b == null) return false;
    if (typeof b === "string") return true;
    if (b.if && !b.if(s)) return false;
    return val(b.s, s) != null;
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
    timer = setTimeout(pump, STEP_MS[mode]);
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
    showBlocks(mode === "quick" ? window.QUICK[id] : node.blocks);
    enqueue(() => {
      if (node.choices) return showChoices(id, node);
      const next = val(node.next, state);
      if (mode === "quick") return advance(next);
      showContinue(next);
    });
  };

  const advance = (next) => {
    log.push({ node: next, choice: null });
    save();
    goTo(next);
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
      advance(next);
    });
    box.appendChild(btn);
    append(box);
  };

  const choose = (id, i) => {
    const c = window.STORY[id].choices[i];
    [...story.querySelectorAll(".choices")].pop()?.remove();
    const text = val(c.text, state);
    append(el("p", "chosen", esc(text)));
    applyEffect(c.effect);
    log.push({ node: id, choice: i, text });
    save();
    showBlocks(mode === "quick" ? (c.after || []).slice(0, 1) : c.after);
    goTo(val(c.next, state));
  };

  // ---------- 결말 ----------
  const endingBlocks = (key, s) => {
    const list = window.ENDINGS[key].blocks.map((b) => normalize(b, s)).filter((b) => visible(b, s));
    return mode === "quick" && s === state ? [list[0], list[list.length - 1]] : list;
  };

  // 요약 줄마다 필요한 정보입니다. 공유받은 화면에서는 공개된 정보로 쓸 수 있는 줄만 보여 줍니다.
  const ROW_NEEDS = { 집: ["tenure", "extra", "region"], 일: ["job"], 돈: ["stocks", "choices"], 사람: [] };
  const summaryHtml = (key, s, known) => {
    const e = window.ENDINGS[key];
    const ok = ([k]) => {
      if (!known) return true;
      const needs = [...(ROW_NEEDS[k] || [])];
      if (k === "돈" && s.p.aiStock) needs.push("size");
      return needs.every((n) => known.has(n));
    };
    const rows = e.summary(s).filter(ok).map(([k, v]) => `<li><span>${esc(k)}</span>${esc(v)}</li>`).join("");
    return `<div class="ending-summary"><h4>요약</h4><p class="logline">${esc(e.logline)}</p><ul>${rows}</ul></div>`;
  };

  const showEnding = () => {
    const reached = window.decideEnding(state);
    const e = window.ENDINGS[reached];
    enqueue(() => append(el("div", `ending-mark mark-${reached}`, `${esc(e.label)} · ${esc(e.title)}`)));
    endingBlocks(reached, state).forEach((b) => enqueue(() => append(blockEl(b))));
    enqueue(() => {
      append(endingPanel(reached));
      localStorage.removeItem(SAVE_KEY);
    });
  };

  // 공개 범위의 기본값: 소득과 자산(보유 주택, 주식, 투자 규모)은 비공개입니다.
  const PRIVATE_BY_DEFAULT = ["income", "extra", "stocks", "size"];
  const SHARE_LABELS = { choices: "이야기 속 선택" };

  // 입력한 항목만 공개 여부를 고릅니다. 입력하지 않은 항목은 기본값으로 읽었으므로 늘 공개로 둡니다.
  const defaultShown = () => {
    const shown = new Set(window.ShareCode.DISCLOSE_KEYS.filter((k) => k !== "choices" && raw[k] == null));
    for (const k of window.ShareCode.DISCLOSE_KEYS) if (k === "choices" || (raw[k] != null && !PRIVATE_BY_DEFAULT.includes(k))) shown.add(k);
    return shown;
  };

  const shareUrl = (reached, shown) => {
    const choices = log.filter((l) => l.choice != null).map((l) => l.choice);
    const code = window.ShareCode.encode({ raw, shown, ending: reached, mode, choices });
    return `${location.origin}/r/${code}`;
  };

  const discloseItems = () =>
    window.ShareCode.DISCLOSE_KEYS.filter((k) => k === "choices" || raw[k] != null).map((k) => {
      if (k === "choices") return [k, SHARE_LABELS.choices, `${log.filter((l) => l.choice != null).length}개`];
      const f = window.PROFILE_FIELDS.find((x) => x.key === k);
      return [k, f.label, [].concat(raw[k]).map((v) => labelOf(k, v)).join(", ")];
    });

  const toast = (msg) => {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.remove("show"), 2200);
  };

  const copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = el("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    }
  };

  const friendCompareHtml = (reached) => {
    const f = read(FRIEND_KEY, null, sessionStorage);
    if (!f) return "";
    const fe = window.ENDINGS[f.ending];
    const me = window.ENDINGS[reached];
    const same = f.ending === reached;
    return `
      <div class="compare">
        <h4>링크를 보낸 사람과 비교</h4>
        <div class="compare-row">
          <div class="compare-card c-${f.ending}"><span>보낸 사람</span><b>${esc(fe.label)}</b><em>${esc(fe.title)}</em></div>
          <div class="compare-card c-${reached}"><span>나</span><b>${esc(me.label)}</b><em>${esc(me.title)}</em></div>
        </div>
        <p class="muted">${same ? "같은 결말에 닿았습니다." : "서로 다른 결말에 닿았습니다. 내 결말 링크를 보내 비교해 보세요."}</p>
      </div>`;
  };

  const endingPanel = (reached) => {
    const panel = el("section", "ending-panel");
    const shown = defaultShown();
    let url = shareUrl(reached, shown);
    const tabs = window.ENDING_ORDER.map(
      (k) => `<button class="tab tab-${k}${k === reached ? " active" : ""}" data-k="${k}">${esc(window.ENDINGS[k].label)}${k === reached ? "<em>내 결말</em>" : ""}</button>`
    ).join("");
    panel.innerHTML = `
      ${friendCompareHtml(reached)}
      <div class="share-box">
        <h4>내 결말 공유</h4>
        <p class="muted small">링크를 받은 사람에게 보여 줄 정보를 골라 주세요. 끈 항목은 링크에 아예 담기지 않습니다. 결말 이름과 한 줄 요약은 늘 공개됩니다.</p>
        <div class="disclose"></div>
        <div class="share-url"></div>
        <div class="share-actions">
          <button class="continue" data-act="share">공유하기</button>
          <button class="ghost" data-act="copy">링크 복사</button>
        </div>
      </div>
      <h3>세 갈래 결말</h3>
      <p class="muted">선택에 따라 행복, 평범, 절망 결말 가운데 하나에 닿습니다. 다른 탭을 누르면 다른 선택을 했을 때의 결말을 읽을 수 있습니다.</p>
      <div class="tabs" role="tablist">${tabs}</div>
      <div class="tab-body"></div>
      <div class="recap">
        <h4>입력한 조건</h4>
        ${profileSummary(raw, state)}
        <h4>내가 고른 길</h4>
        <ol class="picks">${log.filter((l) => l.choice != null).map((l) => `<li>${esc(l.text || "")}</li>`).join("")}</ol>
      </div>
      <p class="disclaimer">이 이야기는 소설입니다. 등장하는 수치와 전망은 지어낸 것이며, 투자나 주거 결정의 근거가 아닙니다. 기준 중위소득은 보건복지부가 고시한 2026년 값입니다.</p>
      <div class="end-actions">
        <button class="continue" data-act="same">같은 조건으로 다시 읽기</button>
        <button class="ghost" data-act="change">조건 바꿔 다시 읽기</button>
        <button class="ghost" data-act="mode">${mode === "quick" ? "전체판으로 읽기" : "3분 요약판으로 읽기"}</button>
      </div>
      <p class="repo">이 소설의 소스 코드 <a href="${REPO_URL}" target="_blank" rel="noopener">${REPO_URL.replace("https://", "")}</a></p>`;

    const discloseBox = panel.querySelector(".disclose");
    const urlBox = panel.querySelector(".share-url");
    const renderDisclose = () => {
      url = shareUrl(reached, shown);
      urlBox.textContent = url.replace(/^https?:\/\//, "");
      const items = discloseItems();
      discloseBox.innerHTML = items.length
        ? items
            .map(([k, label, value]) => `<button type="button" class="toggle${shown.has(k) ? " on" : ""}" data-k="${k}" aria-pressed="${shown.has(k)}"><span class="box"></span><span class="t">${esc(label)}</span><span class="v">${esc(value)}</span></button>`)
            .join("")
        : '<p class="muted small">입력한 조건이 없어 공개 범위를 고를 항목이 없습니다.</p>';
      discloseBox.querySelectorAll(".toggle").forEach((b) =>
        b.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const k = b.dataset.k;
          if (shown.has(k)) shown.delete(k);
          else shown.add(k);
          renderDisclose();
        })
      );
    };
    renderDisclose();

    const body = panel.querySelector(".tab-body");
    const show = (k) => {
      panel.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.k === k));
      const e = window.ENDINGS[k];
      const isReached = k === reached;
      const text = endingBlocks(k, state).map((b) => blockEl(b).outerHTML).join("");
      body.innerHTML = `
        <div class="tab-title">${esc(e.title)}</div>
        ${summaryHtml(k, state)}
        ${isReached ? '<p class="muted">이 결말의 본문은 위에 있습니다.</p>' : `<div class="alt-text">${text}</div><p class="hint"><span>이 결말로 가는 길</span>${esc(e.hint)}</p>`}`;
    };
    panel.querySelectorAll(".tab").forEach((t) =>
      t.addEventListener("click", (ev) => {
        ev.stopPropagation();
        show(t.dataset.k);
      })
    );
    const on = (act, fn) =>
      panel.querySelector(`[data-act="${act}"]`).addEventListener("click", (ev) => {
        ev.stopPropagation();
        fn();
      });
    const e = window.ENDINGS[reached];
    on("share", async () => {
      const text = `배당일, 2031년의 나는 ${e.label} "${e.title}"에 닿았습니다. ${e.logline}`;
      if (navigator.share) {
        try {
          await navigator.share({ title: "배당일", text, url });
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
      }
      toast((await copyText(url)) ? "링크를 복사했습니다." : "복사하지 못했습니다. 주소를 길게 눌러 복사해 주세요.");
    });
    on("copy", async () => toast((await copyText(url)) ? "링크를 복사했습니다." : "복사하지 못했습니다. 주소를 길게 눌러 복사해 주세요."));
    on("same", () => startStory(false));
    on("change", () => openProfile(mode));
    on("mode", () => {
      mode = mode === "quick" ? "full" : "quick";
      startStory(false, true);
    });
    show(reached);
    return panel;
  };

  // ---------- 공유 링크로 들어온 경우 ----------
  const sharedCode = () => {
    const m = location.pathname.match(/^\/r\/([0-9A-Za-z]+)/);
    return m ? m[1] : new URLSearchParams(location.search).get("r");
  };

  const openShared = (data) => {
    showOnly(sharedView);
    const { state: s, picked } = replayState(data.raw, data.choices);
    const e = window.ENDINGS[data.ending];
    sessionStorage.setItem(FRIEND_KEY, JSON.stringify({ ending: data.ending }));
    const tags = window.PROFILE_FIELDS.filter((f) => data.raw[f.key] != null).flatMap((f) => [].concat(data.raw[f.key]).map((v) => labelOf(f.key, v)));
    $("shared-body").innerHTML = `
      <div class="ending-mark mark-${data.ending}">${esc(e.label)} · ${esc(e.title)}</div>
      ${tags.length ? `<p class="tags">${tags.map((t) => `<span>${esc(t)}</span>`).join("")}</p>` : ""}
      ${summaryHtml(data.ending, s, data.shown)}
      ${picked.length ? `<h4 class="sub">보낸 사람이 고른 길</h4><ol class="picks">${picked.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>` : ""}`;
  };

  // ---------- 화면 전환 ----------
  const openProfile = (m) => {
    flush();
    mode = m;
    showOnly(profileView);
    raw = read(PROFILE_KEY, {});
    renderProfileForm();
    window.scrollTo({ top: 0 });
  };

  const startStory = (resume, keepRaw) => {
    flush();
    showOnly(null);
    story.innerHTML = "";
    const saved = resume ? read(SAVE_KEY, null) : null;
    if (saved) {
      raw = saved.raw || {};
      mode = saved.mode || "full";
    } else if (!keepRaw && !raw) raw = {};
    state = freshState(raw);
    renderStats();
    log = [];
    window.scrollTo({ top: 0 });
    if (!saved || !saved.log?.length) {
      save();
      goTo("start");
      return;
    }
    // 저장된 진행을 애니메이션 없이 다시 재생합니다.
    instant = true;
    goTo("start");
    for (const step of saved.log) {
      if (step.choice == null) {
        if (mode === "quick") continue; // 요약판은 자동으로 넘어갑니다.
        [...story.querySelectorAll(".choices")].pop()?.remove();
        advance(step.node);
      } else choose(step.node, step.choice);
    }
    instant = false;
    save();
    window.scrollTo({ top: document.body.scrollHeight });
  };

  document.addEventListener("click", () => {
    if (timer) flush();
  });

  const bind = (id, fn) =>
    $(id).addEventListener("click", (e) => {
      e.stopPropagation();
      fn();
    });
  bind("begin-full", () => openProfile("full"));
  bind("begin-quick", () => openProfile("quick"));
  bind("shared-full", () => {
    history.replaceState(null, "", "/");
    openProfile("full");
  });
  bind("shared-quick", () => {
    history.replaceState(null, "", "/");
    openProfile("quick");
  });
  bind("profile-start", () => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(raw));
    startStory(false, true);
  });
  bind("profile-skip", () => {
    raw = {};
    localStorage.setItem(PROFILE_KEY, "{}");
    startStory(false, true);
  });
  bind("profile-reset", () => {
    raw = {};
    renderProfileForm();
  });
  bind("profile-back", () => showOnly(intro));

  const resumeBtn = $("resume");
  if (read(SAVE_KEY, null)?.log?.length) {
    resumeBtn.hidden = false;
    bind("resume", () => startStory(true));
  }

  const code = sharedCode();
  const data = code && window.ShareCode.decode(code);
  if (data) openShared(data);
  else showOnly(intro);
})();
