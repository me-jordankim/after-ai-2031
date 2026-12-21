// 배당일 화면 동작입니다.
// 첫 화면 → 조건 입력(모두 선택) → 이야기(천천히 읽기 또는 빠르게 읽기) → 결말 순서로 진행합니다.
// 처음은 절망편이고 늘 절망 결말로 끝납니다. 절망편을 끝까지 읽으면 희망편이 열립니다.
// 조건과 진행 상황은 이 브라우저의 localStorage에만 저장합니다.
// 공유 링크(/r/코드)로 들어오면 보낸 사람의 결말을 먼저 보여 줍니다.
(() => {
  const SAVE_KEY = "baedangil.save.v3";
  const PROFILE_KEY = "baedangil.profile.v2";
  const FRIEND_KEY = "baedangil.friend.v1";
  const HOPE_KEY = "baedangil.hope.v1"; // 절망편을 끝까지 읽으면 1이 되고, 희망편이 열립니다.
  const REPO_URL = "https://github.com/me-jordankim/after-ai-2031";
  // 선택 뒤 장면은 한 번에 띄우고, 문단마다 살짝 늦게 나타나게만 합니다. 스크롤은 독자가 직접 합니다.
  const FADE_STEP_MS = 60;
  const FADE_MAX_STEPS = 8;

  const $ = (id) => document.getElementById(id);
  const story = $("story");
  const intro = $("intro");
  const profileView = $("profile");
  const sharedView = $("shared");
  const statsBar = $("stats");
  const more = $("more"); // 다음 문단이 이어서 나올 때 보이는 점 세 개

  let raw = {}; // 독자가 고른 조건 원본
  let mode = "full";
  let scenario = "despair"; // despair: 절망편(기본), hope: 희망편
  let state;
  let log; // [{ node, choice, text }] 진행 기록
  let queue = [];
  let timer = null;
  let instant = false;
  let fadeIndex = 0; // 이번에 띄우는 장면에서 몇 번째 문단인지
  let anchorNext = false; // 다음에 붙는 요소를 화면 맨 위로 올릴지
  let anchorEl = null;

  const read = (key, fallback, store = localStorage) => {
    try {
      return JSON.parse(store.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const save = () => localStorage.setItem(SAVE_KEY, JSON.stringify({ raw, mode, scenario, log }));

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
    more.hidden = true;
    statsBar.hidden = true; // 소설처럼 읽히도록 점수판은 보여 주지 않습니다.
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
      if (f.hint) row.appendChild(el("div", "field-hint", esc(val(f.hint, raw))));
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
  };

  const labelOf = (key, v) => window.PROFILE_FIELDS.find((f) => f.key === key)?.options.find((o) => o[0] === v)?.[1];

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
      <div class="stat" data-key="bond"><span>가까운 사람</span><b class="dots">${dots(state.bond)}</b></div>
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
    if (instant) return pump();
    if (!timer) {
      timer = true;
      queueMicrotask(pump);
    }
  };
  // 쌓인 장면을 한 번에 그립니다. 다 그린 뒤 방금 고른 선택이 화면 위쪽에 오도록 한 번만 스크롤합니다.
  const pump = () => {
    timer = true;
    while (queue.length) queue.shift()();
    timer = null;
    more.hidden = true;
    fadeIndex = 0;
    if (anchorEl && !instant) {
      const top = anchorEl.getBoundingClientRect().top + window.scrollY - 24;
      if (top > window.scrollY) window.scrollTo({ top, behavior: "smooth" });
    }
    anchorEl = null;
  };
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    const prev = instant;
    instant = true;
    while (queue.length) queue.shift()();
    instant = prev;
    more.hidden = true;
  };

  const append = (node) => {
    if (!instant) {
      node.classList.add("enter");
      node.style.animationDelay = `${Math.min(fadeIndex++, FADE_MAX_STEPS) * FADE_STEP_MS}ms`;
      if (anchorNext) {
        anchorEl = node;
        anchorNext = false;
      }
    }
    story.appendChild(node);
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
      anchorNext = true;
      advance(next);
    });
    box.appendChild(btn);
    append(box);
  };

  const choose = (id, i) => {
    const c = window.STORY[id].choices[i];
    [...story.querySelectorAll(".choices")].pop()?.remove();
    const text = val(c.text, state);
    anchorNext = true;
    append(el("p", "chosen", esc(text)));
    applyEffect(c.effect);
    log.push({ node: id, choice: i, text });
    save();
    showBlocks(mode === "quick" ? (c.after || []).filter((b, i) => i === 0 || (b && b.hook)) : c.after);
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

  // 결과 카드: 큰 등급 글자, 칭호, 등급제가 통과됐다면 달라졌을 배당, 명대사입니다.
  // grade가 없으면(공유 링크에서 등급을 숨긴 경우) 물음표와 결말 칭호만 보여 줍니다.
  const won = (n) => n.toLocaleString("ko-KR");
  const resultCardHtml = (key, grade, reason, who) => {
    const R = window.RESULT;
    const nick = R.nick[key][grade || "none"];
    const q = R.quote[key];
    const rows = [];
    if (grade && reason) rows.push(["등급 사유", reason]);
    if (grade) {
      const diff = window.GRADE_PAY[grade] - window.NOW_PAY;
      rows.push(["등급제가 통과됐다면", `배당이 매달 ${won(Math.abs(diff))}원 ${diff > 0 ? "늘었을" : "줄었을"} 뻔`]);
    }
    return `
      <div class="result-card rc-${key}">
        <p class="rc-who">${esc(who)}</p>
        <div class="rc-grade">${grade ? esc(grade) : "?"}<small>등급</small></div>
        <p class="rc-nick">${esc(nick)}</p>
        <p class="rc-ending"><span class="mark-${key}">${esc(window.ENDINGS[key].label)}</span> · ${esc(window.ENDINGS[key].title)}</p>
        ${rows.length ? `<ul class="rc-rows">${rows.map(([k, v]) => `<li><span>${esc(k)}</span>${esc(v)}</li>`).join("")}</ul>` : ""}
        <blockquote class="rc-quote"><p>${esc(q.s)}</p><cite>${esc(q.who)}</cite></blockquote>
      </div>`;
  };

  const showEnding = () => {
    const reached = window.decideEnding(state);
    const e = window.ENDINGS[reached];
    enqueue(() => append(el("div", `ending-mark mark-${reached}`, `${esc(e.label)} · ${esc(e.title)}`)));
    endingBlocks(reached, state).forEach((b) => enqueue(() => append(blockEl(b))));
    enqueue(() => {
      if (scenario === "despair") localStorage.setItem(HOPE_KEY, "1");
      append(endingPanel(reached));
      localStorage.removeItem(SAVE_KEY);
    });
  };

  // 공개 범위의 기본값: 소득과 자산(보유 주택, 주식, 투자 규모)은 비공개입니다.
  const PRIVATE_BY_DEFAULT = ["income", "extra", "stocks", "size"];
  const SHARE_LABELS = { choices: "내가 고른 길", grade: "내 등급" };

  // 입력한 항목만 공개 여부를 고릅니다. 입력하지 않은 항목은 기본값으로 읽었으므로 늘 공개로 둡니다.
  const defaultShown = () => {
    const extra = ["choices", "grade"];
    const shown = new Set(window.ShareCode.DISCLOSE_KEYS.filter((k) => !extra.includes(k) && raw[k] == null));
    for (const k of window.ShareCode.DISCLOSE_KEYS) if (extra.includes(k) || (raw[k] != null && !PRIVATE_BY_DEFAULT.includes(k))) shown.add(k);
    return shown;
  };

  const shareUrl = (reached, shown) => {
    const choices = log.filter((l) => l.choice != null).map((l) => l.choice);
    const code = window.ShareCode.encode({ raw, shown, ending: reached, mode, choices, grade: state.p.grade });
    return `${location.origin}/r/${code}`;
  };

  const discloseItems = () =>
    window.ShareCode.DISCLOSE_KEYS.filter((k) => k === "choices" || k === "grade" || raw[k] != null).map((k) => {
      if (k === "choices") return [k, SHARE_LABELS.choices, ""];
      if (k === "grade") return [k, SHARE_LABELS.grade, state.p.grade];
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
        <h4>보낸 사람과 나</h4>
        <div class="compare-row">
          <div class="compare-card c-${f.ending}"><span>보낸 사람</span><b>${esc(fe.label)}</b><em>${esc(fe.title)}</em></div>
          <div class="compare-card c-${reached}"><span>나</span><b>${esc(me.label)}</b><em>${esc(me.title)}</em></div>
        </div>
        <p class="muted">${same ? "보낸 사람과 같은 결말에 닿았습니다." : "보낸 사람과 다른 결말에 닿았습니다."}</p>
      </div>`;
  };

  const endingPanel = (reached) => {
    const panel = el("section", "ending-panel");
    const shown = defaultShown();
    const shownNow = shown;
    let url = shareUrl(reached, shown);
    const tabs = window.ENDING_ORDER.map(
      (k) => `<button class="tab tab-${k}${k === reached ? " active" : ""}" data-k="${k}">${esc(window.ENDINGS[k].label)}${k === reached ? "<em>내 결말</em>" : ""}</button>`
    ).join("");
    panel.innerHTML = `
      ${resultCardHtml(reached, state.p.grade, window.gradeReason(state.p), "2031년의 나")}
      ${
        scenario === "despair"
          ? `<div class="hope-box">
        <h4>희망편이 열렸습니다</h4>
        <p>같은 일주일을 한 번 더 삽니다. 이번에는 내 선택에 따라 희망 결말에 닿을 수 있습니다.</p>
        <button class="continue" data-act="hope">희망편 시작하기</button>
      </div>`
          : reached === "despair"
            ? `<div class="hope-box">
        <h4>이번에도 절망 결말입니다</h4>
        <p>다른 선택을 하면 희망 결말에 닿을 수 있습니다.</p>
        <button class="continue" data-act="same">다른 선택으로 다시 하기</button>
      </div>`
            : ""
      }
      ${friendCompareHtml(reached)}
      <div class="share-box">
        <h4>내 결말 보내기</h4>
        <p class="muted small">받는 사람에게 보여 줄 정보만 켜 두세요. 꺼 둔 정보는 링크에 담기지 않습니다.</p>
        <div class="disclose"></div>
        <div class="share-url"></div>
        <div class="share-actions">
          <button class="continue" data-act="share">보내기</button>
          <button class="ghost" data-act="copy">링크 복사</button>
        </div>
      </div>
      ${
        scenario === "hope"
          ? `<h3>두 결말 읽어 보기</h3>
      <div class="tabs" role="tablist">${tabs}</div>
      <div class="tab-body"></div>`
          : ""
      }
      <div class="recap">
        <h4>내가 고른 길</h4>
        <ol class="picks">${log.filter((l) => l.choice != null).map((l) => `<li>${esc(l.text || "")}</li>`).join("")}</ol>
      </div>
      <p class="disclaimer">이 이야기는 소설입니다. 숫자와 전망은 지어낸 것이니 투자나 집 문제를 정하는 근거로 삼지 말아 주세요.</p>
      <div class="end-actions">
        ${scenario === "hope" && reached === "happy" ? `<button class="continue" data-act="same2">다른 선택으로 다시 읽기</button>` : ""}
        <button class="ghost" data-act="change">내 상황 바꿔 다시 읽기</button>
        <button class="ghost" data-act="mode">${mode === "quick" ? "천천히 다시 읽기" : "빠르게 다시 읽기"}</button>
      </div>
      <p class="repo">만든 과정이 궁금하다면 <a href="${REPO_URL}" target="_blank" rel="noopener">${REPO_URL.replace("https://", "")}</a></p>`;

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
        : "";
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
        ${isReached ? "" : `<div class="alt-text">${text}</div><p class="hint"><span>이 결말의 나는</span>${esc(e.hint)}</p>`}`;
    };
    panel.querySelectorAll(".tab").forEach((t) =>
      t.addEventListener("click", (ev) => {
        ev.stopPropagation();
        show(t.dataset.k);
      })
    );
    const on = (act, fn) =>
      panel.querySelector(`[data-act="${act}"]`)?.addEventListener("click", (ev) => {
        ev.stopPropagation();
        fn();
      });
    const e = window.ENDINGS[reached];
    on("share", async () => {
      const nick = window.RESULT.nick[reached][shownNow.has("grade") ? state.p.grade : "none"];
      const text = shownNow.has("grade") ? `AI가 매긴 내 등급은 ${state.p.grade}, 칭호는 ${nick}입니다. 당신은 몇 등급일까요?` : `5년 뒤 나의 칭호는 ${nick}입니다. 당신은 몇 등급일까요?`;
      if (navigator.share) {
        try {
          await navigator.share({ title: "배당일", text, url });
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
      }
      toast((await copyText(url)) ? "링크를 복사했습니다." : "이 브라우저에서는 자동으로 복사하지 못했습니다. 주소를 길게 눌러 복사해 주세요.");
    });
    on("copy", async () => toast((await copyText(url)) ? "링크를 복사했습니다." : "이 브라우저에서는 자동으로 복사하지 못했습니다. 주소를 길게 눌러 복사해 주세요."));
    on("same", () => startStory(false, true));
    on("same2", () => startStory(false, true));
    on("hope", () => {
      scenario = "hope";
      startStory(false, true);
    });
    on("change", () => openProfile());
    on("mode", () => {
      mode = mode === "quick" ? "full" : "quick";
      startStory(false, true);
    });
    if (body) show(reached);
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
      ${resultCardHtml(data.ending, data.grade, data.shown.has("job") ? window.gradeReason(s.p) : null, "이 사람의 2031년")}
      ${tags.length ? `<p class="tags">${tags.map((t) => `<span>${esc(t)}</span>`).join("")}</p>` : ""}
      ${summaryHtml(data.ending, s, data.shown)}
      ${
        picked.length
          ? `<details class="shared-more">
        <summary>이 사람이 고른 길 보기</summary>
        <ol class="picks">${picked.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>
      </details>`
          : ""
      }`;
  };

  // ---------- 화면 전환 ----------
  const openProfile = () => {
    flush();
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
      scenario = saved.scenario || "despair";
    } else if (!keepRaw && !raw) raw = {};
    state = freshState(raw);
    state.scenario = scenario;
    story.appendChild(el("p", `scenario-mark sm-${scenario}`, scenario === "hope" ? "희망편" : "절망편"));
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
    anchorNext = false;
    save();
    window.scrollTo({ top: document.body.scrollHeight });
  };

  const bind = (id, fn) =>
    $(id).addEventListener("click", (e) => {
      e.stopPropagation();
      fn();
    });
  bind("begin", () => openProfile());
  bind("shared-begin", () => {
    history.replaceState(null, "", "/");
    openProfile();
  });
  const startWith = (m) => {
    mode = m;
    localStorage.setItem(PROFILE_KEY, JSON.stringify(raw));
    startStory(false, true);
  };
  bind("profile-full", () => startWith("full"));
  bind("profile-quick", () => startWith("quick"));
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

  const hopeBtn = $("hope-start");
  if (localStorage.getItem(HOPE_KEY)) {
    hopeBtn.hidden = false;
    bind("hope-start", () => {
      scenario = "hope";
      raw = read(PROFILE_KEY, {});
      startStory(false, true);
    });
  }

  const code = sharedCode();
  const data = code && window.ShareCode.decode(code);
  if (data) openShared(data);
  else showOnly(intro);
})();
