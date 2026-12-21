// 결말 공유 링크를 짧은 코드로 만들고 되돌립니다. 서버나 DB 없이 링크 안에 모든 정보를 담습니다.
// 보내는 사람이 공개하기로 고른 조건과 선택만 코드에 넣습니다. 공개하지 않은 값은 코드에 아예 들어가지 않습니다.
(() => {
  const VERSION = "b";
  const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const SINGLE_KEYS = ["age", "job", "income", "region", "home", "tenure", "extra", "size", "family"];
  // 공개 여부를 기록하는 항목 순서입니다. choices는 이야기 속에서 고른 선택입니다.
  const DISCLOSE_KEYS = [...SINGLE_KEYS, "stocks", "choices"];
  const MAX_CHOICES = 12;

  const field = (key) => window.PROFILE_FIELDS.find((f) => f.key === key);
  const optsOf = (key) => field(key).options.map((o) => o[0]);

  // 자리마다 진법이 다른 숫자(혼합 진법)로 모든 값을 이어 붙입니다.
  // shown: 공개한 항목 이름 집합. 입력하지 않은 항목은 기본값으로 읽었으므로 공개로 표시합니다.
  const encode = ({ raw, shown, ending, mode, choices }) => {
    const out = [];
    for (const key of SINGLE_KEYS) {
      const opts = optsOf(key);
      const v = shown.has(key) ? opts.indexOf(raw[key]) + 1 : 0;
      out.push([v, opts.length + 1]);
    }
    const stockOpts = optsOf("stocks");
    const mask = shown.has("stocks") ? (raw.stocks || []).reduce((m, v) => m | (1 << stockOpts.indexOf(v)), 0) : 0;
    out.push([mask, 1 << stockOpts.length]);
    const discl = DISCLOSE_KEYS.reduce((m, k, i) => (shown.has(k) ? m | (1 << i) : m), 0);
    out.push([discl, 1 << DISCLOSE_KEYS.length]);
    out.push([window.ENDING_ORDER.indexOf(ending), window.ENDING_ORDER.length]);
    out.push([mode === "quick" ? 1 : 0, 2]);
    const list = shown.has("choices") ? choices.slice(0, MAX_CHOICES) : [];
    for (const c of list) out.push([c, 3]);
    out.push([list.length, MAX_CHOICES + 1]); // 맨 끝에 두어 해석할 때 가장 먼저 꺼냅니다.

    let n = 0n;
    for (const [d, radix] of out) n = n * BigInt(radix) + BigInt(d);
    let s = "";
    do {
      s = ALPHABET[Number(n % 62n)] + s;
      n /= 62n;
    } while (n > 0n);
    return VERSION + s;
  };

  const decode = (code) => {
    if (!code || code[0] !== VERSION) return null;
    let m = 0n;
    for (const ch of code.slice(1)) {
      const i = ALPHABET.indexOf(ch);
      if (i < 0) return null;
      m = m * 62n + BigInt(i);
    }
    const take = (radix) => {
      const d = Number(m % BigInt(radix));
      m /= BigInt(radix);
      return d;
    };
    const count = take(MAX_CHOICES + 1);
    const choices = [];
    for (let i = 0; i < count; i++) choices.unshift(take(3));
    const mode = take(2) ? "quick" : "full";
    const endingIdx = take(window.ENDING_ORDER.length);
    const discl = take(1 << DISCLOSE_KEYS.length);
    const stockOpts = optsOf("stocks");
    const mask = take(1 << stockOpts.length);
    const raw = {};
    const stocks = stockOpts.filter((_, i) => mask & (1 << i));
    if (stocks.length) raw.stocks = stocks;
    for (const key of [...SINGLE_KEYS].reverse()) {
      const opts = optsOf(key);
      const d = take(opts.length + 1);
      if (d > 0) raw[key] = opts[d - 1];
    }
    if (m !== 0n) return null;
    const shown = new Set(DISCLOSE_KEYS.filter((_, i) => discl & (1 << i)));
    return { raw, shown, ending: window.ENDING_ORDER[endingIdx], mode, choices };
  };

  window.ShareCode = { encode, decode, DISCLOSE_KEYS };
})();
