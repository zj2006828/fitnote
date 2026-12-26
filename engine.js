/* ============================================================
   engine.js — 穿搭方案生成引擎（纯函数，无 DOM）
   所有硬性规则在这里落地：身材优先 / 预算刚性 / 主色≤3 /
   最多 2 套 / 季节面料 / 避雷过滤 / 缺信息不编造。
   ============================================================ */
(function (root, factory) {
  'use strict';
  const W = (typeof module !== 'undefined' && module.exports)
    ? require('./data.js') : root.WARDROBE;
  const api = factory(W);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ENGINE = api;
})(typeof window !== 'undefined' ? window : globalThis, function (W) {
  'use strict';

  const {
    SYSTEM_PROMPT, STYLE_POOL, STYLE_MAP, COMPAT, BUDGETS, SEASONS,
    TIER_KEYS, TIERS, TIER_EXTRAS, tierItem,
    FIXES, AVOID_RULES, SCENES, COLOR_GROUP, DARK_COLORS, LIGHT_COLORS, UNIVERSAL,
    GENDER_POOLS
  } = W;

  /* ---------- 确定性哈希：同一输入永远得到同一方案 ---------- */
  function hash(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = (((h << 5) + h) + str.charCodeAt(i)) >>> 0;
    return h;
  }
  function uniq(arr) { return Array.from(new Set(arr)); }

  /* ---------- 合并体型修饰约束 ---------- */
  function collectConstraints(fixKeys) {
    const cons = {
      bottomHi: false, topSh: '', fitBan: [], prefer: [], neckBan: [],
      preferNeck: [], bottomDark: false, topLight: false
    };
    fixKeys.forEach(k => {
      const f = FIXES[k]; if (!f) return;
      if (f.bottomHi) cons.bottomHi = true;
      if (f.topSh) cons.topSh = f.topSh;
      if (f.bottomDark) cons.bottomDark = true;
      if (f.topLight) cons.topLight = true;
      if (f.fitBan) cons.fitBan = uniq(cons.fitBan.concat(f.fitBan));
      if (f.prefer) cons.prefer = uniq(cons.prefer.concat(f.prefer));
      if (f.neckBan) cons.neckBan = uniq(cons.neckBan.concat(f.neckBan));
      if (f.preferNeck) cons.preferNeck = uniq(cons.preferNeck.concat(f.preferNeck));
    });
    return cons;
  }

  /* ---------- 默认风格：按场景正式度兜底 ---------- */
  function defaultStyles(scenes) {
    const s = scenes || [];
    if (s.includes('面试正式') || s.includes('通勤上班')) return ['smart', 'jp'];
    if (s.includes('运动休闲')) return ['sport', 'us'];
    if (s.includes('约会聚会')) return ['kr', 'smart'];
    return ['jp', 'us'];
  }

  /* ---------- 候选筛选 + 打分 ---------- */
  function pick(list, cat, season, cons, avoidFns, scenePrefers, seedBase, variant, colorBias, bonusFn) {
    const scored = [];
    (list || []).forEach((raw, i) => {
      const x = Object.assign({}, raw, { cat });
      if (!x.s || !x.s.includes(season)) return;                       // 季节
      if (avoidFns.some(fn => !fn(x))) return;                         // 避雷
      if (cons.bottomHi && cat === 'bottom' && x.hi !== true) return;    // 腿短 → 高腰
      if (cons.topSh && cat === 'top' && x.sh !== cons.topSh) return;    // 溜肩 → 有肩线
      if (cons.fitBan.length && cons.fitBan.includes(x.fit)) return;    // 拒绝紧身
      if (cons.neckBan.length && x.nk && cons.neckBan.includes(x.nk)) return;

      let score = (list.length - i) * 0.3;
      cons.prefer.forEach(k => { if (x.fit === k || (x.t || []).includes(k) || x.nk === k) score += 8; });
      if (cons.preferNeck.includes(x.nk)) score += 5;
      if (cons.bottomDark && cat === 'bottom' && DARK_COLORS.includes(x.c)) score += 5;
      if (cons.topLight && cat === 'top' && LIGHT_COLORS.includes(x.c)) score += 5;
      (scenePrefers || []).forEach(k => { if ((x.t || []).includes(k) || (x.n || '').includes(k)) score += 4; });
      if (colorBias && COLOR_GROUP[x.c] === colorBias) score += 6;              // 性别替换后尽量保住原配色
      if (bonusFn) score += bonusFn(x);
      score += (hash(seedBase + '|' + cat + '|' + i + '|' + variant) % 100) / 25;
      scored.push({ x, score });
    });

    if (!scored.length) {
      const u = UNIVERSAL[season][cat === 'acc' ? 'acc' : cat];        // 兜底必满足全部硬约束
      return Object.assign({}, u, { cat });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored[0].x;
  }

  /* ---------- 价位：严格落在预算档单品区间内 ---------- */
  function priceRange(base, seed) {
    if (!base || base[1] <= 0) return '¥0';
    const [a, b] = base, span = b - a, h = hash(seed);
    const lo = a + Math.round(span * 0.12 * (h % 100) / 100);
    const hi = Math.min(b, lo + Math.round(span * 0.5) + (h % 17));
    return '¥' + lo + '–' + Math.max(lo + 6, hi);
  }

  /* ---------- 主色归一与硬校验（≤3） ---------- */
  function colorGroups(triple) {
    return triple.map(x => COLOR_GROUP[x.c] || x.c);
  }
  function ensureThreeColors(triple, shoeList, season, avoidFns) {
    let g = colorGroups(triple);
    if (uniq(g).length <= 3) return { triple, groups: uniq(g) };
    const neutral = ['白', '米白', '黑', '炭灰', '灰'];
    const candidates = (shoeList || []).filter(x =>
      neutral.includes(x.c) && (x.s || []).includes(season) &&
      avoidFns.every(fn => fn(Object.assign({}, x, { cat: 'shoes' })))
    );
    const shoes = candidates.length
      ? Object.assign({}, candidates[0], { cat: 'shoes' })
      : Object.assign({}, UNIVERSAL[season].shoes, { cat: 'shoes' });
    triple = [triple[0], triple[1], shoes];
    g = colorGroups(triple);
    return { triple, groups: uniq(g) };
  }

  /* ---------- 三条雷区 ---------- */
  function buildTaboo(fixKeys, avoid) {
    const out = [];
    fixKeys.forEach(k => { if (FIXES[k].taboo && !out.includes(FIXES[k].taboo)) out.push(FIXES[k].taboo); });
    const common = [];
    if (avoid.length) common.push('你已明确不穿' + avoid.slice(0, 2).join('、') + '，本次不安排，别被「基础款」话术带偏');
    common.push('全身超过 3 个主色、上下都上高饱和亮色，最显乱');
    common.push('大 logo 印花、夸张潮牌、奇装异服与夸张发色');
    common.push('软塌落肩上衣配紧身下装，肩和腿一起被压短');
    common.push('为显高穿厚底老爹鞋或夸张增高垫，比例反而更假');
    for (const c of common) { if (out.length >= 3) break; if (!out.includes(c)) out.push(c); }
    return out.slice(0, 3).join('；');
  }

  /* ---------- 缺信息提示（不编造任何数字） ---------- */
  function missingHint(p, hasBodyInfo) {
    const m = [];
    if (!p.height) m.push('身高');
    if (!p.weight) m.push('体重');
    if (!p.age) m.push('年龄');
    if (!hasBodyInfo) m.push('体型特点');
    if (!(p.scene || []).length) m.push('使用场景');
    if (!(p.style || []).length) m.push('偏好风格');
    return m.length ? '（' + m.join('、') + '还没填，这里只按已给信息给通用建议，补上后版型松量会更准）' : '';
  }

  /* ---------- 主函数 ---------- */
  function buildPlan(p, variant) {
    variant = variant || 0;
    const season = SEASONS[p.season] ? p.season : '夏';
    const budgetKey = BUDGETS[p.budget] ? p.budget : '300-600';
    const budget = BUDGETS[budgetKey];
    const tierKey = TIER_KEYS[budgetKey] || 'base';
    const tierInfo = TIERS[tierKey];
    const seasonInfo = SEASONS[season];
    /* 性别：兼容旧调用（不传则按男生），女 / 不限 走独立下装与鞋款池 */
    const gender = p.gender || '男';
    const genderPool = GENDER_POOLS[gender] || null;
    const who = gender === '女' ? '女生' : gender === '不限' ? '中性' : '男生';

    const bodyRaw = (p.body || []).filter(x => FIXES[x]);
    const hasBodyInfo = bodyRaw.length > 0;
    const fixKeys = bodyRaw.filter(x => x !== '无明显短板');
    const primaryKey = fixKeys.slice().sort((a, b) => FIXES[b].prio - FIXES[a].prio)[0] || '无明显短板';
    const primary = FIXES[primaryKey];
    const cons = collectConstraints(fixKeys.length ? fixKeys : ['无明显短板']);

    const avoid = (p.avoid || []).filter(x => AVOID_RULES[x]);
    const avoidFns = avoid.map(x => AVOID_RULES[x]);
    const scenes = (p.scene || []).filter(x => SCENES[x]);
    const scenePrefers = uniq(scenes.reduce((acc, s) => acc.concat(SCENES[s].prefer), []));

    let styleKeys = (p.style || []).map(x => STYLE_MAP[x]).filter(Boolean);
    if (!styleKeys.length) styleKeys = defaultStyles(scenes);
    if (styleKeys.length === 1) styleKeys.push(COMPAT[styleKeys[0]]);
    styleKeys = styleKeys.slice(0, 2);                                    // 最多 2 套

    const seedBase = JSON.stringify({
      h: p.height, w: p.weight, a: p.age, b: bodyRaw, bg: budgetKey,
      s: season, sc: scenes, st: styleKeys, av: avoid, n: p.note || ''
    });

    /* 逐套生成 */
    const collocation_list = styleKeys.map((key, idx) => {
      const pool = STYLE_POOL[key];
      const extra = (TIER_EXTRAS[tierKey] && TIER_EXTRAS[tierKey][key]) || {};
      /* 本价位专属加款排在同品类前面，保证不同预算真的能选到不同衣服 */
      const pools = {
        top: (extra.tops || []).concat(pool.tops),
        bottom: (extra.bottoms || []).concat(pool.bottoms),
        shoes: (extra.shoes || []).concat(pool.shoes),
        acc: (extra.accs || []).concat(pool.accs)
      };
      const setSeed = seedBase + '|set' + idx + '|v' + variant;

      let top = pick(pools.top, 'top', season, cons, avoidFns, scenePrefers, setSeed, variant);
      let bottom = pick(pools.bottom, 'bottom', season, cons, avoidFns, scenePrefers, setSeed, variant);
      let shoes = pick(pools.shoes, 'shoes', season, cons, avoidFns, scenePrefers, setSeed, variant);
      let acc = pick(pools.acc, 'acc', season, cons, avoidFns, scenePrefers, setSeed, variant);

      /* 性别适配：只换下装与鞋，上衣保持男女通用基础款；
         沿用同一套避雷 / 高腰 / 季节 / 非紧身筛选，并用色组偏好保住配色。 */
      let shoeList = pool.shoes;
      if (genderPool) {
        // 女生两套里安排一套裙装、一套裤装，避免两套完全同款
        const skirtBoost = (gender === '女' && (variant + idx) % 2 === 0) ? 22 : 0;
        bottom = pick(genderPool.bottom, 'bottom', season, cons, avoidFns, scenePrefers,
          setSeed + '|g', variant, COLOR_GROUP[bottom.c],
          x => (skirtBoost && (x.t || []).includes('半身裙') ? skirtBoost : 0));
        shoes = pick(genderPool.shoes, 'shoes', season, cons, avoidFns, scenePrefers,
          setSeed + '|g', variant, COLOR_GROUP[shoes.c]);
        shoeList = genderPool.shoes;
      }

      const fixed = ensureThreeColors([top, bottom, shoes], shoeList, season, avoidFns);
      top = fixed.triple[0]; bottom = fixed.triple[1]; shoes = fixed.triple[2];
      const groups = fixed.groups;

      /* 按预算线落地面料 / 剪裁 / 细节，四档不再共用同一句单品描述 */
      top = tierItem(top, 'top', budgetKey);
      bottom = tierItem(bottom, 'bottom', budgetKey);
      shoes = tierItem(shoes, 'shoes', budgetKey);

      const isNone = !acc || acc.n === '无';
      const accUp = isNone ? acc : tierItem(acc, 'acc', budgetKey);
      const accBase = isNone ? [0, 0] : budget.acc;
      const item = [
        { name: '上衣', suggest: top.n, price_range: priceRange(budget.top, setSeed + '|top'), tips: top.tip },
        { name: '下装', suggest: bottom.n, price_range: priceRange(budget.bottom, setSeed + '|bottom'), tips: bottom.tip },
        { name: '鞋子', suggest: shoes.n, price_range: priceRange(budget.shoes, setSeed + '|shoes'), tips: shoes.tip },
        { name: '配饰（可选）', suggest: isNone ? '无' : accUp.n, price_range: priceRange(accBase, setSeed + '|acc'), tips: isNone ? '不额外增加预算，保持干净' : accUp.tip }
      ];

      const sceneShort = scenes[0] || '日常';
      const secondKey = fixKeys.filter(k => k !== primaryKey)[0];
      const genderNote = gender === '女'
        ? '下装按女生版型换成高腰 A 字中长裙 / 阔腿直筒裤，鞋避开男式德比鞋。'
        : gender === '不限'
          ? '下装与鞋都取男女通穿的中性直筒基础款，不安排裙装。'
          : '下装按男生版型取高腰直筒长裤，肩宽按男装尺码留松量。';
      const suitable_reason = primary.reason +
        '这套用「' + pool.label + '」的' + (top.t.includes('叠穿') ? '短款叠穿' : '基础款') + '去' + primary.goal +
        '；' + (secondKey ? FIXES[secondKey].reason : '整套不贴身也不过度宽大，日常实穿耐看。') + genderNote;

      const upperLight = LIGHT_COLORS.includes(top.c);
      const lowerDark = DARK_COLORS.includes(bottom.c);
      const colorWay = (upperLight && lowerDark) ? '上浅下深稳住重心'
        : (COLOR_GROUP[top.c] === COLOR_GROUP[bottom.c] ? '同色系靠明度差做层次' : '上下靠明度差做层次');
      const color_logic = '以 ' + groups.join('、') + ' 为主（共 ' + groups.length +
        ' 色，未超过 3 色），' + pool.tone + '；' + colorWay +
        '，鞋与下装 / 配饰呼应，不加第四个颜色。';

      const wear_step = seasonInfo.fabric + '。' + (fixKeys.length ? primary.step : seasonInfo.step);

      return {
        set_name: pool.label + ' · ' + tierInfo.name + '｜' + who + ' · ' + season + '季' + sceneShort + '套装',
        suitable_reason,
        item,
        color_logic,
        wear_step
      };
    });

    /* 顶层：严格 5 个键，顺序与模板一致 */
    const bodyText = fixKeys.length ? '「' + fixKeys.join('、') + '」' : (hasBodyInfo ? '「无明显短板」' : '基础身形');
    const styleLabels = styleKeys.map(k => STYLE_POOL[k].label);
    const sceneText = scenes.slice(0, 2).join(' / ');

    const budgetShort = budget.label.replace(' / 整套', '');
    const summary = '按' + who + '版型，围绕' + bodyText + '，优先' + primary.goal +
      '，用 ' + styleLabels.join(' / ') + ' 落地，本档按「' + tierInfo.name + '」（' + tierInfo.focus + '）挑款，只上国内容易买到的常规款，整套压在 ' + budgetShort + ' 以内。' +
      missingHint(p, hasBodyInfo);

    const total_style = styleLabels[0] + ' 为主 / ' + styleLabels[1] + ' 为辅' +
      (sceneText ? ' · ' + sceneText : '') + ' · ' + who + '向';

    const genderBuy = gender === '女'
      ? '女生可在优衣库女装、UR、太平鸟女装、热风的基础款区按同价位找同版型，裙装认准「高腰 A 字中长」。'
      : gender === '不限'
        ? '不限性别时直接按版型挑：高腰、直筒、微宽松、有肩线这四个词比「男款 / 女款」更管用。'
        : '男生在男装基础款区按肩宽选码，别拿女装尺码硬套。';
    const buy_suggest = budget.buy + genderBuy + '另外：' + seasonInfo.fabric + '。先买齐一套穿顺了再补第二套，别一次囤太多。';

    return {
      summary,
      total_style,
      collocation_list,
      buy_suggest,
      taboo: buildTaboo(fixKeys, avoid)
    };
  }

  /* ---------- 给大模型用的用户信息文本 ---------- */
  function buildUserMessage(p) {
    const line = (label, val) => label + '：' + (val === undefined || val === null || val === '' || (Array.isArray(val) && !val.length) ? '未提供' : (Array.isArray(val) ? val.join('、') : String(val)));
    return [
      line('性别', p.gender || '未提供'),
      line('身高', p.height ? p.height + ' cm' : ''),
      line('体重', p.weight ? p.weight + ' kg' : ''),
      line('年龄', p.age ? p.age + ' 岁' : ''),
      line('体型特点', p.body),
      line('预算区间', BUDGETS[p.budget] ? BUDGETS[p.budget].label : ''),
      line('使用场景', p.scene),
      line('偏好风格', p.style),
      line('避雷（不穿的单品）', p.avoid),
      line('季节', p.season),
      line('补充备注', p.note)
    ].join('\n') + '\n\n请严格按系统指令输出 JSON，只输出 JSON。';
  }

  return { buildPlan, buildUserMessage, SYSTEM_PROMPT };
});
