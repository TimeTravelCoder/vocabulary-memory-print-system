/* Optional advanced learning, layout and export helpers. Pure functions stay testable. */
(() => {
  'use strict';

  const DAY = 86400000;
  const DEFAULT_INTERVALS = Object.freeze([1, 2, 4, 7, 15, 30]);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, Number(value) || 0));
  const key = value => String(value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));

  function hashSeed(value) {
    let hash = 2166136261;
    for (const character of String(value ?? '')) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
    return hash >>> 0;
  }

  function seededRandom(seed) {
    let state = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
    return () => {
      state += 0x6D2B79F5;
      let value = state;
      value = Math.imul(value ^ value >>> 15, value | 1);
      value ^= value + Math.imul(value ^ value >>> 7, value | 61);
      return ((value ^ value >>> 14) >>> 0) / 4294967296;
    };
  }

  function seededShuffle(items, seed = 'vocabulary') {
    const output = Array.from(items || []);
    const random = seededRandom(seed);
    for (let index = output.length - 1; index > 0; index--) {
      const target = Math.floor(random() * (index + 1));
      [output[index], output[target]] = [output[target], output[index]];
    }
    return output;
  }

  function latinLength(value) {
    return String(value || '').match(/\p{Script=Latin}/gu)?.length || 0;
  }

  function difficultyScore(word) {
    const spelling = String(word?.['单词'] || '');
    const english = String(word?.['释义(英文)'] || '');
    const chinese = String(word?.['释义(中文)'] || '');
    const letters = latinLength(spelling);
    let score = letters * 0.55 + Math.min(6, english.length / 55) + Math.min(3, chinese.length / 35);
    if (/[-'’]/.test(spelling)) score += 1;
    if (/\s/.test(spelling.trim())) score += 2;
    if (letters >= 14) score += 2;
    if (/[^\x00-\x7f]/.test(spelling)) score += 0.5;
    return Math.round(score * 10) / 10;
  }

  function classifyDifficulty(word) {
    const score = difficultyScore(word);
    if (score < 6.5) return 'basic';
    if (score < 11.5) return 'intermediate';
    return 'advanced';
  }

  function englishDefinitions(value, maximum = 99) {
    const raw = String(value ?? '').replace(/\r\n?/g, '\n').trim();
    if (!raw || raw === '—' || raw.toLowerCase() === 'none') return [];
    const limit = Math.max(1, Number(maximum) || 1);
    return raw
      .split(/\n+|(?=\(\d+\)\s*)/)
      .map(item => item.trim().replace(/^\(\d+\)\s*/, ''))
      .filter(Boolean)
      .slice(0, limit);
  }

  function wordWeight(word, config = {}) {
    const spelling = String(word?.['单词'] || '');
    const zh = String(word?.['释义(中文)'] || '');
    const en = String(word?.['释义(英文)'] || '');
    const example = String(word?.['例句'] || word?.['英文例句'] || word?.example || '');
    let weight = 1;
    weight += Math.max(0, latinLength(spelling) - 10) / 18;
    weight += Math.min(1.4, zh.length / (config.definitionDetail === 'full' ? 100 : 180));
    weight += Math.min(2.2, en.length / (config.definitionDetail === 'full' ? 170 : 360));
    if (config.exampleMode && config.exampleMode !== 'off') weight += Math.min(0.8, example.length / 180);
    if (config.showMorphology) weight += 0.18;
    if (config.showPronunciationQr) weight += 0.2;
    const copyFieldCount = [
      config.showWordSlot !== false,
      config.showPhoneticSlot !== false,
      config.showZhDefinitionSlot === true,
      config.showEnDefinitionSlot !== false
    ].filter(Boolean).length;
    weight += (copyFieldCount - 3) * 0.08;
    return clamp(weight, 0.8, 4);
  }

  function smartPageGroups(words, config = {}) {
    const maximum = clamp(config.wordsPerPage || 10, 2, 20);
    if (!Array.isArray(words) || !words.length) return [];
    const budget = maximum * (config.definitionDetail === 'full' ? 0.92 : 1);
    const groups = [];
    let current = [], used = 0;
    for (const word of words) {
      const weight = wordWeight(word, config);
      if (current.length && (current.length >= maximum || used + weight > budget)) {
        groups.push(current); current = []; used = 0;
      }
      current.push(word); used += weight;
    }
    if (current.length) groups.push(current);
    return groups;
  }

  function overflowRecommendation(words, config = {}) {
    const list = Array.isArray(words) ? words : [];
    const base = clamp(config.wordsPerPage || 10, 4, 16);
    const average = list.length ? list.reduce((sum, word) => sum + wordWeight(word, config), 0) / list.length : 1;
    const recommended = clamp(Math.floor(base / Math.max(1, average * 0.82)), 4, base);
    const severe = average > 1.9 || list.some(word => wordWeight(word, config) >= 3.2);
    return {
      wordsPerPage: recommended,
      fontSizeMode: severe ? 'small' : (config.fontSizeMode || 'medium'),
      definitionDetail: severe && config.overflowStrategy === 'brief' ? 'brief' : (config.definitionDetail || 'brief'),
      smartDensity: true,
      reason: severe ? '检测到超长单词或释义，已降低密度并缩小字号。' : '已根据内容长度自动调整每页容量。'
    };
  }

  function firstLetterMask(value) {
    return String(value || '').replace(/\p{Script=Latin}+/gu, token => token.slice(0, 1) + '_'.repeat(Math.max(1, token.length - 1)));
  }

  function missingLetterMask(value) {
    let position = 0;
    return String(value || '').replace(/\p{Script=Latin}/gu, character => (++position % 2 ? character : '_'));
  }

  function buildPracticeWord(word, mode = 'study') {
    const spelling = String(word?.['单词'] || '');
    const zh = String(word?.['释义(中文)'] || '');
    const en = String(word?.['释义(英文)'] || '');
    const output = {word: spelling, zh, en, showPhonetic: true, mode};
    if (mode === 'hide_zh') output.zh = '';
    else if (mode === 'hide_en') output.en = '';
    else if (mode === 'en_to_zh') { output.zh = ''; output.en = ''; }
    else if (mode === 'zh_to_en') { output.word = '_'.repeat(Math.max(8, latinLength(spelling))); output.en = ''; output.showPhonetic = false; }
    else if (mode === 'first_letter') { output.word = firstLetterMask(spelling); output.showPhonetic = false; }
    else if (mode === 'missing_letters') { output.word = missingLetterMask(spelling); output.showPhonetic = false; }
    else if (mode === 'blank') { output.word = '________________'; output.zh = ''; output.en = ''; output.showPhonetic = false; }
    return output;
  }

  function resolveExerciseMode(config = {}) {
    if (config.template !== 'cloze') return 'study';
    if (config.exerciseMode && config.exerciseMode !== 'study') return config.exerciseMode;
    return {zh:'hide_zh', en:'hide_en', both_def:'en_to_zh', word:'zh_to_en', first_letter:'first_letter'}[config.clozeType] || 'hide_zh';
  }

  function parseIntervals(value) {
    const source = Array.isArray(value) ? value : String(value || '').split(/[\s,，;；]+/);
    const parsed = source.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 3650);
    return Array.from(new Set(parsed.length ? parsed : DEFAULT_INTERVALS)).sort((a, b) => a - b).slice(0, 30);
  }

  function parseDate(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return Number.isNaN(date.valueOf()) ? null : date;
  }

  function isoDate(date) {
    return new Date(date).toISOString().slice(0, 10);
  }

  function reviewSchedule(startDate, intervals = DEFAULT_INTERVALS) {
    const start = parseDate(startDate) || new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()));
    return parseIntervals(intervals).map(day => ({day, date: isoDate(start.valueOf() + day * DAY)}));
  }

  function normalizeReviewItem(item = {}) {
    return {
      stage: Math.max(0, Math.trunc(Number(item.stage) || 0)),
      due: Number.isFinite(Number(item.due)) ? Number(item.due) : Date.now(),
      mistakes: Math.max(0, Math.trunc(Number(item.mistakes) || 0)),
      successes: Math.max(0, Math.trunc(Number(item.successes) || 0)),
      lastReviewed: Number.isFinite(Number(item.lastReviewed)) ? Number(item.lastReviewed) : 0,
      word: item.word
    };
  }

  function advanceReview(item, correct, now = Date.now(), intervals = DEFAULT_INTERVALS) {
    const result = normalizeReviewItem(item);
    result.lastReviewed = now;
    const parsed = parseIntervals(intervals).filter(day => day > 0);
    if (correct) {
      result.successes++;
      const delay = parsed[Math.min(result.stage, parsed.length - 1)] || 1;
      result.stage++;
      result.due = now + delay * DAY;
    } else {
      result.mistakes++;
      result.stage = Math.max(0, result.stage - 1);
      result.due = now + DAY;
    }
    return result;
  }

  function reviewPriority(item) {
    const value = normalizeReviewItem(item);
    const overdue = Math.max(0, (Date.now() - value.due) / DAY);
    return value.mistakes * 10 + overdue * 2 - value.successes;
  }

  function bookletOrder(pageCount) {
    const count = Math.max(0, Math.trunc(Number(pageCount) || 0));
    const padded = Math.ceil(count / 4) * 4;
    const page = number => number >= 1 && number <= count ? number : null;
    const pairs = [];
    for (let sheet = 0; sheet < padded / 4; sheet++) {
      pairs.push({sheet: sheet + 1, side: 'front', pages: [page(padded - sheet * 2), page(1 + sheet * 2)]});
      pairs.push({sheet: sheet + 1, side: 'back', pages: [page(2 + sheet * 2), page(padded - 1 - sheet * 2)]});
    }
    return pairs;
  }

  function escapeRegExp(value) { return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function blankExample(sentence, word) {
    const source = String(sentence || '');
    const target = String(word || '').trim();
    if (!target) return source;
    return source.replace(new RegExp(escapeRegExp(target), 'giu'), '_'.repeat(Math.max(4, latinLength(target))));
  }

  function explicitField(word, names) {
    for (const name of names) {
      const value = String(word?.[name] || '').trim();
      if (value) return value;
    }
    return '';
  }

  function morphology(word) {
    const explicitRoot = explicitField(word, ['词根', 'root', '词根词缀']);
    const explicitAffix = explicitField(word, ['词缀', 'affix', '前后缀']);
    const family = explicitField(word, ['同族词', '派生词', 'family', 'wordFamily']);
    return {root: explicitRoot, affix: explicitAffix, family};
  }

  function renderTemplate(template, context = {}) {
    const allowed = ['book','page','pages','date','words','student','class','mode'];
    return String(template || '').replace(/\{([a-z]+)\}/gi, (match, name) => allowed.includes(name.toLowerCase()) ? String(context[name.toLowerCase()] ?? '') : match);
  }

  function renderSafeTemplate(template, context = {}) { return escapeHtml(renderTemplate(template, context)); }

  function mergeWordbooks(books, mode = 'union') {
    const sources = Array.isArray(books) ? books.filter(book => book && Array.isArray(book.words)) : [];
    const byWord = new Map();
    sources.forEach((book, bookIndex) => {
      const sourceName = String(book.name || `词书${bookIndex + 1}`).slice(0, 120);
      for (const raw of book.words) {
        const normalized = key(raw?.['单词']);
        if (!normalized) continue;
        const existing = byWord.get(normalized);
        const rawSources = Array.isArray(raw?._sources) && raw._sources.length ? raw._sources.map(String) : [sourceName];
        if (existing) {
          rawSources.forEach(source => { if (!existing._sources.includes(source)) existing._sources.push(source); });
          for (const [field, value] of Object.entries(raw)) if (!existing[field] && value) existing[field] = value;
        } else byWord.set(normalized, {...raw, _sources:Array.from(new Set(rawSources))});
      }
    });
    const sourceNames = new Set(Array.from(byWord.values()).flatMap(word => word._sources));
    const required = Math.max(sources.length, sourceNames.size);
    return Array.from(byWord.values()).map(word => ({...word, _sourceTotal:required})).filter(word => {
      if (mode === 'intersection') return required > 0 && word._sources.length === required;
      if (mode === 'shared') return word._sources.length > 1;
      if (mode === 'unique') return word._sources.length === 1;
      return true;
    });
  }

  function csvCell(value, delimiter = ',') {
    const text = String(value ?? '').replace(/\r?\n/g, ' ');
    return text.includes(delimiter) || /["\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function exportRows(words) {
    return (Array.isArray(words) ? words : []).map(word => ({
      word: word?.['单词'] || '', us: word?.['美音'] || '', uk: word?.['英音'] || '',
      zh: word?.['释义(中文)'] || '', en: word?.['释义(英文)'] || '',
      example: word?.['例句'] || word?.['英文例句'] || '', difficulty: classifyDifficulty(word),
      sources: Array.isArray(word?._sources) ? word._sources.join(' / ') : ''
    }));
  }

  function toDelimited(words, delimiter = ',') {
    const rows = exportRows(words);
    const headers = ['单词','美音','英音','中文释义','英文释义','例句','难度','来源'];
    const fields = ['word','us','uk','zh','en','example','difficulty','sources'];
    return '\ufeff' + [headers, ...rows.map(row => fields.map(field => row[field]))]
      .map(row => row.map(value => csvCell(value, delimiter)).join(delimiter)).join('\r\n');
  }

  function toCsv(words) { return toDelimited(words, ','); }
  function toTsv(words) { return toDelimited(words, '\t'); }
  function toAnki(words) {
    return '\ufeff#separator:tab\r\n#html:false\r\n#columns:Front\tBack\tTags\r\n' + exportRows(words).map(row => {
      const front = [row.word, row.us || row.uk].filter(Boolean).join(' ');
      const back = [row.zh, row.en, row.example].filter(Boolean).join(' | ');
      return [front, back, `difficulty_${row.difficulty}`].map(value => csvCell(value, '\t')).join('\t');
    }).join('\r\n');
  }

  function sanitizeHttpUrl(value) {
    try {
      const url = new URL(String(value || ''));
      return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch { return ''; }
  }

  function pronunciationUrl(word, provider = 'youdao') {
    const target = encodeURIComponent(String(word || '').trim());
    if (!target) return '';
    if (provider === 'cambridge') return `https://dictionary.cambridge.org/dictionary/english/${target}`;
    if (provider === 'bing') return `https://www.bing.com/dict/search?q=${target}`;
    return `https://dict.youdao.com/result?word=${target}&lang=en`;
  }

  function qrImageUrl(url, size = 96) {
    const safe = sanitizeHttpUrl(url);
    if (!safe) return '';
    return `https://api.qrserver.com/v1/create-qr-code/?size=${clamp(size, 48, 240)}x${clamp(size, 48, 240)}&margin=0&data=${encodeURIComponent(safe)}`;
  }

  const qrSvgCache = new Map();
  function qrSvg(url, label = '') {
    const safe = sanitizeHttpUrl(url);
    if (!safe) return '';
    const cacheKey = `${safe}\u001f${label}`;
    if (qrSvgCache.has(cacheKey)) return qrSvgCache.get(cacheKey);
    const bytes = Array.from(new TextEncoder().encode(safe));
    const versions = [
      null,
      {size:21, blocks:[[19,7]], align:[]},
      {size:25, blocks:[[34,10]], align:[6,18]},
      {size:29, blocks:[[55,15]], align:[6,22]},
      {size:33, blocks:[[80,20]], align:[6,26]},
      {size:37, blocks:[[108,26]], align:[6,30]},
      {size:41, blocks:[[68,18],[68,18]], align:[6,34]}
    ];
    let ver = 1;
    while (ver < versions.length && bytes.length + 2 > versions[ver].blocks.reduce((sum, b) => sum + b[0], 0)) ver++;
    if (ver >= versions.length) return '';
    const {size, blocks, align} = versions[ver];
    const totalData = blocks.reduce((sum, b) => sum + b[0], 0);
    const bits = [];
    const pushBits = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    pushBits(0b0100, 4);
    pushBits(bytes.length, 8);
    bytes.forEach(b => pushBits(b, 8));
    for (let i = 0; i < 4 && bits.length < totalData * 8; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    const dataBytes = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dataBytes.push(b);
    }
    for (let pad = 0; dataBytes.length < totalData; pad++) dataBytes.push(pad % 2 ? 0x11 : 0xec);

    const exp = new Uint8Array(512), log = new Uint8Array(256);
    for (let x = 1, i = 0; i < 255; i++) { exp[i] = exp[i + 255] = x; log[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
    const gfMul = (a, b) => (a && b) ? exp[log[a] + log[b]] : 0;
    const rsEncode = (msg, ecLen) => {
      let gen = [1];
      for (let i = 0; i < ecLen; i++) {
        const next = new Array(gen.length + 1).fill(0);
        for (let j = 0; j < gen.length; j++) { next[j] ^= gen[j]; next[j + 1] ^= gfMul(gen[j], exp[i]); }
        gen = next;
      }
      const rem = new Array(ecLen).fill(0);
      for (const byte of msg) {
        const factor = byte ^ rem.shift();
        rem.push(0);
        for (let j = 0; j < ecLen; j++) rem[j] ^= gfMul(gen[j + 1], factor);
      }
      return rem;
    };

    let offset = 0;
    const dataBlocks = [], ecBlocks = [];
    for (const [dLen, eLen] of blocks) {
      const chunk = dataBytes.slice(offset, offset + dLen);
      offset += dLen;
      dataBlocks.push(chunk);
      ecBlocks.push(rsEncode(chunk, eLen));
    }
    const codewords = [];
    const maxD = Math.max(...dataBlocks.map(b => b.length));
    for (let i = 0; i < maxD; i++) for (const b of dataBlocks) if (i < b.length) codewords.push(b[i]);
    const maxE = Math.max(...ecBlocks.map(b => b.length));
    for (let i = 0; i < maxE; i++) for (const b of ecBlocks) if (i < b.length) codewords.push(b[i]);

    const grid = Array.from({length:size}, () => new Int8Array(size));
    const reserved = Array.from({length:size}, () => new Uint8Array(size));
    const setMod = (r, c, dark) => { if (r >= 0 && r < size && c >= 0 && c < size) { grid[r][c] = dark ? 1 : 0; reserved[r][c] = 1; } };
    const finder = (tr, tc) => {
      for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark = inOuter && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setMod(tr + r, tc + c, dark);
      }
    };
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
    for (let i = 8; i < size - 8; i++) { setMod(6, i, i % 2 === 0); setMod(i, 6, i % 2 === 0); }
    for (const r of align) for (const c of align) {
      if (reserved[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        setMod(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
      }
    }
    for (let i = 0; i < 9; i++) { reserved[8][i] = 1; reserved[i][8] = 1; }
    for (let i = 0; i < 8; i++) { reserved[8][size - 1 - i] = 1; reserved[size - 1 - i][8] = 1; }
    setMod(size - 8, 8, true);

    let bitIdx = 0;
    const stream = [];
    codewords.forEach(cw => { for (let i = 7; i >= 0; i--) stream.push((cw >>> i) & 1); });
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      const upward = ((size - 1 - col) >> 1) % 2 === 0;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (reserved[r][c]) continue;
          const bit = bitIdx < stream.length ? stream[bitIdx++] : 0;
          grid[r][c] = bit ^ ((r + c) % 2 === 0 ? 1 : 0);
        }
      }
    }
    const fmt = 0x77c4;
    const fBits = Array.from({length:15}, (_, i) => (fmt >>> i) & 1);
    const fPos1 = [[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],[7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]];
    const fPos2 = [[size-1,8],[size-2,8],[size-3,8],[size-4,8],[size-5,8],[size-6,8],[size-7,8],[8,size-8],[8,size-7],[8,size-6],[8,size-5],[8,size-4],[8,size-3],[8,size-2],[8,size-1]];
    for (let i = 0; i < 15; i++) {
      grid[fPos1[i][0]][fPos1[i][1]] = fBits[14 - i];
      grid[fPos2[i][0]][fPos2[i][1]] = fBits[14 - i];
    }

    const paths = [];
    for (let r = 0; r < size; r++) {
      let c = 0;
      while (c < size) {
        if (!grid[r][c]) { c++; continue; }
        let run = 1;
        while (c + run < size && grid[r][c + run]) run++;
        paths.push(`M${c + 1} ${r + 1}h${run}v1h-${run}z`);
        c += run;
      }
    }
    const aria = label ? ` role="img" aria-label="${escapeHtml(label)}"` : ' aria-hidden="true"';
    const svg = `<svg class="vocab-qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 2} ${size + 2}" shape-rendering="crispEdges"${aria}><rect width="${size + 2}" height="${size + 2}" fill="#fff"/><path d="${paths.join('')}" fill="#111"/></svg>`;
    if (qrSvgCache.size > 600) qrSvgCache.clear();
    qrSvgCache.set(cacheKey, svg);
    return svg;
  }

  function splitDelimitedLine(line, delimiter) {
    const out = [];
    let cur = '', inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim()); cur = '';
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  function parseWordImportText(rawText, fileName = '') {
    const cleaned = String(rawText || '').replace(/^\ufeff/, '').trim();
    if (!cleaned) return [];
    const lowerName = String(fileName || '').toLowerCase();
    if (lowerName.endsWith('.json') || cleaned.startsWith('[') || cleaned.startsWith('{')) {
      const parsed = JSON.parse(cleaned);
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.words) ? parsed.words : null);
      if (!arr) throw new Error('JSON 必须是数组或包含 words 数组的对象');
      return arr.map(item => {
        if (typeof item === 'string') return {'单词': item.trim()};
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const w = String(item['单词'] || item.word || item.headword || item.Front || '').trim();
          if (!w) return null;
          return {
            ...item,
            '单词': w,
            '美音': String(item['美音'] || item.us || item.phonetic || ''),
            '英音': String(item['英音'] || item.uk || ''),
            '释义(中文)': String(item['释义(中文)'] || item['中文释义'] || item.zh || item.meaning || item.translation || ''),
            '释义(英文)': String(item['释义(英文)'] || item['英文释义'] || item.en || item.definition || ''),
            ...(item['例句'] || item.example ? {'例句': String(item['例句'] || item.example)} : {}),
            ...(item['词根'] || item.root ? {'词根': String(item['词根'] || item.root)} : {}),
            ...(item['词缀'] || item.affix ? {'词缀': String(item['词缀'] || item.affix)} : {}),
            ...(item['同族词'] || item.family ? {'同族词': String(item['同族词'] || item.family)} : {})
          };
        }
        return null;
      }).filter(Boolean);
    }

    const lines = cleaned.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
    if (!lines.length) return [];

    const hasTabs = lines.some(l => l.includes('\t'));
    const looksLikeMultiColCsv = !hasTabs && (lowerName.endsWith('.csv') || (lines.length > 1 && lines[0].includes(',') && /单词|word|释义|meaning|front|phonetic|音标|词根|例句/i.test(lines[0])));
    if (hasTabs || looksLikeMultiColCsv) {
      const delim = hasTabs ? '\t' : ',';
      const rows = lines.map(l => splitDelimitedLine(l, delim));
      const first = rows[0].map(c => c.toLowerCase());
      const headerMatch = first.some(c => ['单词','word','front','headword','中文释义','释义(中文)','meaning','back','词根','例句'].includes(c));
      let colMap = {word:0, zh:1, en:2, us:-1, uk:-1, ex:-1, root:-1, affix:-1, family:-1};
      let startRow = 0;
      if (headerMatch) {
        startRow = 1;
        colMap = {word:-1, zh:-1, en:-1, us:-1, uk:-1, ex:-1, root:-1, affix:-1, family:-1};
        first.forEach((h, idx) => {
          if (colMap.word < 0 && /^(单词|word|front|headword|词汇)$/.test(h)) colMap.word = idx;
          else if (colMap.zh < 0 && /^(释义\(中文\)|中文释义|释义|中文|zh|meaning|back|translation)$/.test(h)) colMap.zh = idx;
          else if (colMap.en < 0 && /^(释义\(英文\)|英文释义|英文|en|definition)$/.test(h)) colMap.en = idx;
          else if (colMap.us < 0 && /^(美音|音标|us|phonetic)$/.test(h)) colMap.us = idx;
          else if (colMap.uk < 0 && /^(英音|uk)$/.test(h)) colMap.uk = idx;
          else if (colMap.ex < 0 && /^(例句|英文例句|example|sentence)$/.test(h)) colMap.ex = idx;
          else if (colMap.root < 0 && /^(词根|root)$/.test(h)) colMap.root = idx;
          else if (colMap.affix < 0 && /^(词缀|affix)$/.test(h)) colMap.affix = idx;
          else if (colMap.family < 0 && /^(同族词|同根词|派生词|family)$/.test(h)) colMap.family = idx;
        });
        if (colMap.word < 0) colMap.word = 0;
      }
      return rows.slice(startRow).map(cols => {
        const w = String(cols[colMap.word] || '').trim();
        if (!w) return null;
        const entry = {'单词': w};
        if (colMap.us >= 0 && cols[colMap.us]) entry['美音'] = cols[colMap.us];
        if (colMap.uk >= 0 && cols[colMap.uk]) entry['英音'] = cols[colMap.uk];
        if (colMap.zh >= 0 && cols[colMap.zh]) entry['释义(中文)'] = cols[colMap.zh];
        if (colMap.en >= 0 && cols[colMap.en]) entry['释义(英文)'] = cols[colMap.en];
        if (colMap.ex >= 0 && cols[colMap.ex]) entry['例句'] = cols[colMap.ex];
        if (colMap.root >= 0 && cols[colMap.root]) entry['词根'] = cols[colMap.root];
        if (colMap.affix >= 0 && cols[colMap.affix]) entry['词缀'] = cols[colMap.affix];
        if (colMap.family >= 0 && cols[colMap.family]) entry['同族词'] = cols[colMap.family];
        return entry;
      }).filter(Boolean);
    }

    const out = [];
    for (const line of lines) {
      const stripped = line.replace(/^\d+[\.\、\)\s]+/, '').trim();
      if (!stripped) continue;
      // Plain comma/semicolon word list on a single line without Chinese characters
      if (!/[\u4e00-\u9fff]/.test(stripped) && /[,，;；]/.test(stripped)) {
        stripped.split(/[,，;；]+/).map(s => s.trim()).filter(Boolean).forEach(w => out.push({'单词': w}));
        continue;
      }
      // Line containing English word followed by Chinese meaning or POS tag, e.g. "abandon vt. 放弃" or "look up 查阅"
      const inlineMatch = stripped.match(/^([A-Za-z][A-Za-z0-9'’\-\s\.\/]*?)\s+((?:(?:n|v|vi|vt|adj|adv|prep|conj|pron|num|art|int)\.\s*)?[\u4e00-\u9fff（(].*)$/i);
      if (inlineMatch) {
        out.push({'单词': inlineMatch[1].trim(), '释义(中文)': inlineMatch[2].trim()});
      } else {
        out.push({'单词': stripped});
      }
    }
    return out;
  }

  function buildDailyPlan(words, options = {}) {
    const list = Array.from(words || []);
    const start = parseDate(options.startDate) || parseDate(isoDate(new Date()));
    const deadline = parseDate(options.deadline);
    const requested = clamp(options.perDay || 20, 1, 1000);
    const calendarDays = deadline && deadline >= start ? Math.floor((deadline - start) / DAY) + 1 : Math.ceil(list.length / requested);
    const perDay = deadline ? Math.max(1, Math.ceil(list.length / Math.max(1, calendarDays))) : requested;
    const days = [];
    for (let offset = 0, index = 0; index < list.length; offset++, index += perDay) {
      const chunk = list.slice(index, index + perDay);
      days.push({day: offset + 1, date: isoDate(start.valueOf() + offset * DAY), start:index + 1, end:index + chunk.length, words:chunk});
    }
    return {startDate:isoDate(start), deadline:deadline ? isoDate(deadline) : (days.at(-1)?.date || isoDate(start)), perDay, totalDays:days.length, days};
  }

  function estimateCost({pages = 0, duplex = false, paperPrice = 0, inkPrice = 0, inkSaver = false, copies = 1} = {}) {
    const pageCount = Math.max(0, Math.ceil(Number(pages) || 0));
    const copyCount = clamp(copies || 1, 1, 1000);
    const sheets = (duplex ? Math.ceil(pageCount / 2) : pageCount) * copyCount;
    const printedPages = pageCount * copyCount;
    const paper = sheets * Math.max(0, Number(paperPrice) || 0);
    const ink = printedPages * Math.max(0, Number(inkPrice) || 0) * (inkSaver ? 0.55 : 1);
    return {pages:printedPages, sheets, paperCost:paper, inkCost:ink, total:paper + ink};
  }

  function calibrationConfig(input = {}) {
    return {
      scale: clamp(input.scale || 100, 90, 110),
      offsetX: clamp(input.offsetX || 0, -15, 15),
      offsetY: clamp(input.offsetY || 0, -15, 15)
    };
  }

  function prepareBatchQueue(items, limit = 10) {
    const seen = new Set(), output = [];
    for (const item of Array.from(items || [])) {
      const id = String(item?.path || item?.id || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id); output.push(item);
      if (output.length >= clamp(limit, 1, 20)) break;
    }
    return output;
  }

  const COMMON_STOPWORDS = new Set([
    'a','an','the','and','or','but','if','so','as','at','by','for','in','of','on','to','up','out','off','into','onto','upon','from','with','without','within','about','above','across','after','against','along','among','around','before','behind','below','beneath','beside','between','beyond','during','except','inside','near','outside','over','past','since','through','throughout','toward','towards','under','until','via',
    'i','me','my','mine','myself','you','your','yours','yourself','he','him','his','himself','she','her','hers','herself','it','its','itself','we','us','our','ours','ourselves','they','them','their','theirs','themselves','who','whom','whose','which','what','that','this','these','those','such','each','every','either','neither','both','all','any','some','no','none','one','ones','other','others','another','many','much','more','most','few','fewer','fewest','little','less','least','own','same',
    'am','is','are','was','were','be','been','being','have','has','had','having','do','does','did','doing','done','will','would','shall','should','can','could','may','might','must','ought','need','dare','used',
    'not','no','nor','yes','very','too','also','just','only','even','still','already','yet','ever','never','always','often','sometimes','usually','again','here','there','where','when','why','how','then','than','thus','therefore','however','though','although','because','unless','while','whether',
    'get','got','getting','make','made','making','go','went','gone','going','come','came','coming','take','took','taken','taking','give','gave','given','giving','see','saw','seen','seeing','know','knew','known','knowing','think','thought','thinking','say','said','saying','tell','told','telling','put','putting','let','keep','kept','find','found','seem','seemed','look','looked','use','used','using','work','worked','day','days','time','times','year','years','way','ways','man','men','woman','women','people','thing','things','part','good','new','first','last','long','great','old','right','big','high','small','large'
  ]);

  const IRREGULAR_LEMMAS = {
    went:'go', gone:'go', came:'come', taken:'take', took:'take', gave:'give', given:'give',
    saw:'see', seen:'see', knew:'know', known:'know', thought:'think', bought:'buy', brought:'bring',
    caught:'catch', taught:'teach', sought:'seek', fought:'fight', wrote:'write', written:'write',
    drove:'drive', driven:'drive', rode:'ride', ridden:'ride', rose:'rise', risen:'rise',
    spoke:'speak', spoken:'speak', broke:'break', broken:'break', chose:'choose', chosen:'choose',
    froze:'freeze', frozen:'freeze', stole:'steal', stolen:'steal', wore:'wear', worn:'wear',
    tore:'tear', torn:'tear', bore:'bear', born:'bear',borne:'bear', swore:'swear', sworn:'swear',
    grew:'grow', grown:'grow', threw:'throw', thrown:'throw', blew:'blow', blown:'blow',
    flew:'fly', flown:'fly', drew:'draw', drawn:'draw', Begin:'begin', began:'begin', begun:'begin',
    sang:'sing', sung:'sing', rang:'ring', rung:'ring', sank:'sink', sunk:'sink', drank:'drink', drunk:'drink',
    swam:'swim', swum:'swim', ran:'run', sat:'sit', stood:'stand', understood:'understand',
    held:'hold', led:'lead', fed:'feed', met:'meet', bled:'bleed', sped:'speed',
    paid:'pay', laid:'lay', said:'say', sent:'send', spent:'spend', lent:'lend', built:'build',
    felt:'feel', slept:'sleep', kept:'keep', wept:'weep', swept:'sweep', crept:'creep',
    left:'leave', lost:'lose', meant:'mean', dealt:'deal', dreamt:'dream', learnt:'learn',
    heard:'hear', sold:'sell', told:'tell', Mimo:'mimo', children:'child', mice:'mouse',
    teeth:'tooth', feet:'foot', geese:'goose', phenomena:'phenomenon', criteria:'criterion',
    analyses:'analysis', crises:'crisis', theses:'thesis', hypotheses:'hypothesis', indices:'index', matrices:'matrix'
  };

  function lemmaCandidates(rawWord) {
    const lower = String(rawWord || '').toLowerCase().replace(/^['’\-]+|['’\-]+$/g, '');
    if (!lower) return [];
    const set = new Set();
    if (IRREGULAR_LEMMAS[lower]) set.add(IRREGULAR_LEMMAS[lower]);
    if (lower.length > 4 && lower.endsWith('ies') && !/[aeiou]ies$/.test(lower)) {
      set.add(lower.slice(0, -3) + 'y');
    }
    if (lower.length > 4 && lower.endsWith('ied') && !/[aeiou]ied$/.test(lower)) {
      set.add(lower.slice(0, -3) + 'y');
    }
    if (lower.length > 5 && lower.endsWith('ing')) {
      const stem = lower.slice(0, -3);
      if (stem.length >= 3 && stem.at(-1) === stem.at(-2) && !/[aeioulsz]/.test(stem.at(-1))) set.add(stem.slice(0, -1));
      set.add(stem);
      set.add(stem + 'e');
    }
    if (lower.length > 4 && lower.endsWith('ed') && !lower.endsWith('eed')) {
      const stem = lower.slice(0, -2);
      if (stem.length >= 3 && stem.at(-1) === stem.at(-2) && !/[aeioulsz]/.test(stem.at(-1))) set.add(stem.slice(0, -1));
      set.add(stem);
      set.add(stem + 'e');
      if (lower.endsWith('ed')) set.add(lower.slice(0, -1));
    }
    if (lower.length > 4 && /(ches|shes|xes|zes|sses)$/.test(lower)) {
      set.add(lower.slice(0, -2));
    } else if (lower.length > 3 && lower.endsWith('s') && !/(ss|us|is|os)$/.test(lower)) {
      set.add(lower.slice(0, -1));
    }
    set.add(lower);
    return Array.from(set).filter(w => w.length >= 2);
  }

  function extractWordsFromArticle(text, options = {}) {
    const minLength = clamp(options.minLength ?? 4, 2, 20);
    const excludeStopwords = options.excludeStopwords !== false;
    const raw = String(text || '');
    const tokens = raw.match(/[A-Za-z][A-Za-z'’\-]*[A-Za-z]|[A-Za-z]{2,}/g) || [];
    const seen = new Map();
    for (const tok of tokens) {
      const cleaned = tok.replace(/’/g, "'").replace(/'(s|d|m|re|ve|ll|t)$/i, '');
      if (!cleaned || cleaned.includes('--')) continue;
      const lower = cleaned.toLowerCase();
      if (excludeStopwords && COMMON_STOPWORDS.has(lower)) continue;
      const candidates = lemmaCandidates(lower);
      const primary = candidates[0] || lower;
      if (excludeStopwords && COMMON_STOPWORDS.has(primary)) continue;
      if (latinLength(primary) < minLength && latinLength(lower) < minLength) continue;
      if (!seen.has(primary)) {
        seen.set(primary, {word: primary, surface: cleaned, count: 1, candidates});
      } else {
        seen.get(primary).count++;
      }
    }
    return Array.from(seen.values());
  }

  function sampleImportText(mode = 'inline') {
    if (mode === 'plain') {
      return 'resilience\ninterdisciplinary\nmitigate\nlook up\nunprecedented\nscrutinize';
    }
    if (mode === 'csv') {
      return [
        '单词,美音,英音,中文释义,英文释义,例句,词根,词缀',
        'resilience,/rɪˈzɪliəns/,/rɪˈzɪliəns/,"n. 韧性；恢复力；弹性","ability to recover quickly from difficulties","She showed great resilience under pressure.",salire (跳),re- + -ence',
        'interdisciplinary,/ˌɪntərdɪsəˈplɪneri/,/ˌɪntədɪsəˈplɪnəri/,"adj. 跨学科的","involving two or more academic disciplines","Climate research requires an interdisciplinary approach.",disciplina,inter- + -ary',
        'mitigate,/ˈmɪtɪɡeɪt/,/ˈmɪtɪɡeɪt/,"vt. 减轻；缓和","make less severe, serious, or painful","Trees help mitigate urban heat.",mitis (温和),-ate'
      ].join('\n');
    }
    if (mode === 'json') {
      return JSON.stringify([
        {
          '单词': 'resilience',
          '美音': '/rɪˈzɪliəns/',
          '英音': '/rɪˈzɪliəns/',
          '释义(中文)': 'n. 韧性；恢复力；弹性',
          '释义(英文)': 'the capacity to recover quickly from difficulties',
          '例句': 'She showed remarkable resilience after the setback.',
          '词根': 'salire (跳跃)',
          '词缀': 're- (回) + -ence'
        },
        {
          '单词': 'scrutinize',
          '美音': '/ˈskruːtənaɪz/',
          '英音': '/ˈskruːtənaɪz/',
          '释义(中文)': 'vt. 仔细检查；细致审查',
          '释义(英文)': 'examine or inspect closely and thoroughly',
          '例句': 'Auditors scrutinized every transaction in the report.',
          '词根': 'scruta (搜寻)',
          '词缀': '-ize'
        }
      ], null, 2);
    }
    return [
      'resilience n. 韧性；恢复力',
      'interdisciplinary adj. 跨学科的',
      'mitigate vt. 减轻；缓和',
      'scrutinize vt. 仔细审查；细看',
      'look up 查阅；好转'
    ].join('\n');
  }

  function buildImportTemplate(kind = 'csv') {
    if (kind === 'json') {
      return {
        filename: '自定义词表标准模板.json',
        mime: 'application/json;charset=utf-8',
        content: sampleImportText('json')
      };
    }
    if (kind === 'txt') {
      return {
        filename: '自定义词表极简模板.txt',
        mime: 'text/plain;charset=utf-8',
        content: [
          '# 单词记忆本 · 极简自定义词表模板（以 # 开头的说明行会自动忽略）',
          '# 写法一：仅写英文单词或短语（导入时系统自动从 8.1 万内置词库配齐音标与中英释义）',
          'abandon',
          'unprecedented',
          'look up',
          '',
          '# 写法二：英文单词 + 空格 + 自定义中文释义（保留你自己的重点义项，自动补齐音标）',
          'resilience n. 韧性；恢复力',
          'address vt. 处理；应对（熟词僻义）'
        ].join('\r\n')
      };
    }
    return {
      filename: '自定义词表Excel模板.csv',
      mime: 'text/csv;charset=utf-8',
      content: '\ufeff' + sampleImportText('csv').replace(/\n/g, '\r\n')
    };
  }

  function buildAiWordlistPrompt(rawTopic = '') {
    const context = String(rawTopic || '').trim() || '【在此粘贴你的课文/真题段落/乱序生词笔记，或输入词表主题】';
    return [
      '请将下方提供的英语学习材料整理为“A4 单词记忆本系统”可直接导入的标准 JSON 数组格式。',
      '严格要求：',
      '1. 仅输出纯 JSON 数组（不要输出多余解释文字），每个元素包含以下字段：',
      '   - "单词": 英文原形单词或核心短语（必填）',
      '   - "美音": 国际音标，如 "/rɪˈzɪliəns/"',
      '   - "英音": 国际音标，如 "/rɪˈzɪliəns/"',
      '   - "释义(中文)": 含词性的精炼中文释义，多义项用分号隔开，如 "n. 韧性；恢复力"',
      '   - "释义(英文)": 简明地道的英文释义',
      '   - "例句": 1 句贴合考试语境的地道英文例句',
      '   - "词根": 核心词根及含义（无则留空字符串 ""）',
      '   - "词缀": 前后缀拆解（无则留空字符串 ""）',
      '2. 待整理内容如下：',
      context
    ].join('\n');
  }

  function flashcardSheets(words, perSheet = 8) {
    const list = Array.from(words || []);
    const cols = 2;
    const rows = Math.max(1, Math.floor(clamp(perSheet, 2, 16) / cols));
    const capacity = cols * rows;
    const sheets = [];
    for (let offset = 0; offset < list.length || (!list.length && offset === 0); offset += capacity) {
      const slice = list.slice(offset, offset + capacity);
      const frontRows = [], backRows = [];
      for (let r = 0; r < rows; r++) {
        const left = slice[r * 2] || null;
        const right = slice[r * 2 + 1] || null;
        frontRows.push([left, right]);
        // Mirrored horizontal order [right, left] so long-edge duplex printing aligns front & back!
        backRows.push([right, left]);
      }
      sheets.push({sheet: sheets.length + 1, frontRows, backRows, count: slice.length});
      if (!list.length) break;
    }
    return sheets;
  }

  function shortcutAction(event) {
    const tag = String(event?.target?.tagName || '').toLowerCase();
    if (['input','textarea','select'].includes(tag) || event?.target?.isContentEditable) return null;
    const keyName = String(event?.key || '').toLowerCase();
    if (keyName === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) return 'search';
    if ((event.ctrlKey || event.metaKey) && keyName === 'enter') return 'refresh';
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && keyName === 'd') return 'download';
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && keyName === 'l') return 'preflight';
    if (event.altKey && keyName === 'arrowright') return 'next';
    if (event.altKey && keyName === 'arrowleft') return 'previous';
    return null;
  }

  window.VocabAdvanced = Object.freeze({
    DAY, DEFAULT_INTERVALS, clamp, key, escapeHtml, hashSeed, seededShuffle, latinLength,
    difficultyScore, classifyDifficulty, englishDefinitions, wordWeight, smartPageGroups, overflowRecommendation,
    firstLetterMask, missingLetterMask, buildPracticeWord, resolveExerciseMode, parseIntervals, reviewSchedule,
    normalizeReviewItem, advanceReview, reviewPriority, bookletOrder, blankExample, morphology,
    renderTemplate, renderSafeTemplate, mergeWordbooks, exportRows, toCsv, toTsv, toAnki,
    sanitizeHttpUrl, pronunciationUrl, qrImageUrl, qrSvg, parseWordImportText,
    lemmaCandidates, extractWordsFromArticle, sampleImportText, buildImportTemplate, buildAiWordlistPrompt, flashcardSheets,
    buildDailyPlan, estimateCost, calibrationConfig, prepareBatchQueue, shortcutAction
  });
})();
