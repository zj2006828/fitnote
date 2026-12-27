/* ============================================================
   app.js — 交互与渲染（NO.002 男女通用版）
   表单 → 规则引擎 / 大模型 → 严格 JSON → 卡片 / JSON 双视图
   新增：性别适配、体型模特实时匹配、单品实物图、整套预算合计、
        购物清单复制、规则校验条、图片加载失败兜底、aria-pressed。
   ============================================================ */
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));
  const ENGINE = window.ENGINE;
  const W = window.WARDROBE;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  const CAPS = { '150-300': 300, '300-600': 600, '600-1000': 1000, '1000-2000': 2000 };
  const state = { plan: null, profile: null, variant: 0, source: 'local' };

  /* 图片加载失败兜底：内置 SVG 占位，离线也不会出现破图图标 */
  const PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160">' +
    '<rect width="120" height="160" fill="#eeeae0"/>' +
    '<path d="M60 52c-13 0-21 8-21 18 0 7 4 12 9 15v44h24V85c5-3 9-8 9-15 0-10-8-18-21-18z" fill="#d8d2c4"/>' +
    '<text x="60" y="146" text-anchor="middle" font-family="monospace" font-size="9" fill="#6d685d">参考图</text></svg>'
  );
  document.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t.tagName === 'IMG' && !t.dataset.fallback) {
      t.dataset.fallback = '1';
      t.src = PLACEHOLDER;
    }
  }, true);

  /* ---------- Toast ---------- */
  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-on'), 2800);
  }

  /* ---------- 复制（含 file:// 降级） ---------- */
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (_) { /* 忽略 */ }
      document.body.removeChild(ta);
      return ok;
    }
  }

  /* ---------- Chip：视觉态 + 无障碍态保持同步 ---------- */
  function syncChip(btn, on) {
    btn.classList.toggle('is-on', !!on);
    btn.setAttribute('aria-pressed', String(!!on));
  }
  $$('.chips').forEach(group => {
    group.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      const single = group.dataset.mode === 'single';
      if (single) {
        $$('.chip', group).forEach(c => syncChip(c, false));
        syncChip(btn, true);
      } else {
        syncChip(btn, !btn.classList.contains('is-on'));
      }
      group.style.outline = '';
      if (group.dataset.group === 'body' || group.dataset.group === 'gender') updateModelPreview();
    });
  });

  function readProfile() {
    const on = (g) => $$('.chips[data-group="' + g + '"] .chip.is-on').map(b => b.dataset.value);
    const one = (g) => on(g)[0] || '';
    return {
      gender: one('gender') || '不限',
      height: $('#height').value.trim(),
      weight: $('#weight').value.trim(),
      age: $('#age').value.trim(),
      body: on('body'),
      budget: one('budget'),
      season: one('season'),
      scene: on('scene'),
      style: on('style'),
      avoid: on('avoid'),
      note: $('#note').value.trim()
    };
  }

  /* ---------- 体型 → 模特 ---------- */
  function matchedModel(profile) {
    const keys = (profile.body || []).filter(k => W.MODEL_KEYS[k]);
    return W.modelAssets(keys.length ? keys : ['无明显短板'], profile.gender || '不限');
  }

  function updateModelPreview() {
    const p = readProfile();
    const picked = (p.body || []).filter(k => W.MODEL_KEYS[k]);
    const fig = $('#modelFigures');
    const hint = $('#modelHint');
    const tag = $('#modelTag');
    if (!picked.length) {
      fig.innerHTML = '';
      hint.hidden = false;
      tag.textContent = '未选体型';
      syncResultModel();
      return;
    }
    const m = W.modelAssets(picked, p.gender || '不限');
    fig.innerHTML = m.list.map(f =>
      '<figure class="model-fig">' +
        '<img src="' + esc(f.src) + '" alt="' + esc(f.label) + ' AI 生成体型参考示意图" loading="lazy">' +
        '<figcaption>AI 生成 · ' + esc(f.label) + '</figcaption>' +
      '</figure>').join('');
    hint.hidden = true;
    tag.textContent = m.label;
    syncResultModel();
  }

  function briefModelsHTML(profile) {
    const m = matchedModel(profile);
    return '<span class="brief__models-label">体型参考 / ' + esc(m.label) + '</span>' +
      m.list.map(f =>
        '<div class="brief__model"><img src="' + esc(f.src) + '" alt="AI 生成体型参考示意图" loading="lazy">' +
        '<span>AI 生成 · ' + esc(f.label) + '</span></div>').join('');
  }

  /* 体型 / 性别变化时同步结果卡与摘要里的模特缩略图，无需重新生成方案 */
  function syncResultModel() {
    if (!state.plan) return;
    const p = readProfile();
    const m = matchedModel(p);
    const brief = $('#briefModels');
    if (brief) brief.innerHTML = briefModelsHTML(p);
    const badges = $$('.set__model');
    if (!badges.length) return;
    badges.forEach(badge => {
      if (!m.list.length) { badge.hidden = true; return; }
      badge.hidden = false;
      badge.dataset.lookModel = m.list[0].src;
      badge.dataset.lookGender = p.gender || '';
      badge.dataset.lookTier = (W.TIER_KEYS && W.TIER_KEYS[p.budget]) || 'base';
      const img = badge.querySelector('img');
      if (img) img.src = m.list[0].src;
    });
    TryOn.refresh();
  }

  /* ---------- 单品实物参考图 ---------- */
  function itemThumb(it, name) {
    const s = String((it && it.suggest) || '').trim();
    if (!s || s === '无' || s === '—') {
      return '<div class="item__thumb item__thumb--none">不加配饰<br>省下预算</div>';
    }
    const key = W.itemImageKey(s, name);
    const src = W.ITEM_IMAGES[key] || W.ITEM_IMAGES.tee;
    return '<div class="item__thumb"><img src="' + esc(src) +
      '" alt="' + esc(name) + ' AI 生成实物参考示意图：' + esc(s.slice(0, 42)) + '"></div>';
  }

  /* ---------- 整套预算合计 ---------- */
  function budgetInfo(s, profile) {
    const cap = CAPS[profile.budget] || 600;
    let lo = 0, hi = 0;
    (s.item || []).forEach(it => {
      const m = String((it && it.price_range) || '').match(/¥(\d+)–(\d+)/);
      if (m) { lo += +m[1]; hi += +m[2]; }
    });
    return { lo, hi, cap, ok: hi <= cap };
  }

  /* ---------- 大模型结果规范化：强制回到严格 JSON 结构 ---------- */
  function normalizePlan(raw) {
    const p = (raw && typeof raw === 'object') ? raw : {};
    const names = ['上衣', '下装', '鞋子', '配饰（可选）'];
    return {
      summary: String(p.summary || ''),
      total_style: String(p.total_style || ''),
      collocation_list: (Array.isArray(p.collocation_list) ? p.collocation_list : []).slice(0, 2).map(s => {
        const items = Array.isArray(s.item) ? s.item : [];
        return {
          set_name: String(s.set_name || ''),
          suitable_reason: String(s.suitable_reason || ''),
          item: names.map((name, i) => {
            const it = items[i] || {};
            return {
              name,
              suggest: String(it.suggest || '无'),
              price_range: String(it.price_range || '—'),
              tips: String(it.tips || '')
            };
          }),
          color_logic: String(s.color_logic || ''),
          wear_step: String(s.wear_step || '')
        };
      }),
      buy_suggest: String(p.buy_suggest || ''),
      taboo: String(p.taboo || '')
    };
  }

  /* ---------- 规则校验：本地结果与大模型结果都过一遍 ---------- */
  function auditPlan(plan, profile, source) {
    const warns = [];
    const cap = CAPS[profile.budget] || 600;
    const sets = plan.collocation_list || [];
    if (!sets.length || sets.length > 2) warns.push('套数不是 1–2 套');
    sets.forEach((s, i) => {
      if (!Array.isArray(s.item) || s.item.length !== 4) warns.push('第 ' + (i + 1) + ' 套单品不是 4 件');
      let sum = 0;
      (s.item || []).forEach(it => {
        const pr = String((it && it.price_range) || '');
        const m = pr.match(/¥(\d+)–(\d+)/);
        if (m) {
          sum += +m[2];
          if (+m[2] > cap) warns.push('第 ' + (i + 1) + ' 套有单品超预算');
        } else if (pr !== '¥0' && pr !== '—' && source === 'ai') {
          warns.push('第 ' + (i + 1) + ' 套价位格式不规范');
        }
      });
      if (sum > cap) warns.push('第 ' + (i + 1) + ' 套合计超 ¥' + cap);
      const cm = String(s.color_logic || '').match(/共\s*(\d+)\s*色/);
      if (cm && +cm[1] > 3) warns.push('第 ' + (i + 1) + ' 套主色超过 3');
      if (!cm && source === 'ai') warns.push('第 ' + (i + 1) + ' 套未声明主色数量');
    });
    const n = String(plan.taboo || '').split('；').filter(Boolean).length;
    if (n !== 3) warns.push('雷区不是 3 条');

    /* AI 方案追加内容检查：避雷清单、性别版型（本地规则引擎天然满足，不重复检查） */
    if (source === 'ai') {
      const avoid = profile.avoid || [];
      const neg = /紧身裤|短裤|高领|白裤|西装|卫衣|皮鞋|破洞|亮色|帽子/;
      sets.forEach((s, i) => {
        const sug = (s.item || []).map(it => String((it && it.suggest) || '')).join(' ');
        const bottom = String((((s.item || [])[1] || {}).suggest) || '');
        avoid.forEach(a => {
          if (a === '亮色') {
            if (/亮色|荧光|大红色?|亮黄|亮红|宝蓝/.test(sug)) warns.push('第 ' + (i + 1) + ' 套出现避雷元素：亮色');
          } else if (a === '白裤') {
            if (/白(?:色)?(?:的)?(?:高腰|直筒|阔腿|牛仔|休闲|西装|九分)?裤/.test(bottom)) warns.push('第 ' + (i + 1) + ' 套出现避雷单品：白裤');
          } else if (neg.test(a) && sug.indexOf(a) >= 0) {
            warns.push('第 ' + (i + 1) + ' 套出现避雷单品：' + a);
          }
        });
        if (profile.gender && profile.gender !== '女' && /裙/.test(bottom)) {
          warns.push('第 ' + (i + 1) + ' 套' + (profile.gender === '男' ? '男装' : '中性') + '出现裙装');
        }
      });
    }
    return warns;
  }

  /* ---------- 主色 ≤ 3 的色块可视化（NO.004 外观增强，不参与规则判定） ---------- */
  const SWATCH_COLORS = {
    '浅中性': '#E9E2D3', '灰': '#8C8C88', '蓝': '#41597A', '黑': '#232320',
    '大地色': '#A98862', '绿': '#5C6B52', '亮色': '#C8805A',
    '白': '#F6F4EE', '米白': '#EDE6D6', '燕麦': '#D9CDB6', '浅灰': '#C9CBC8',
    '炭灰': '#4A4C4B', '藏蓝': '#2B3C5B', '靛蓝': '#3B4F79', '浅蓝': '#A9C6DC',
    '卡其': '#B39B72', '棕': '#7C6046', '军绿': '#586045'
  };
  function colorSwatchesHTML(s) {
    const logic = String((s && s.color_logic) || '');
    const m = logic.match(/以\s*([^（(]+?)\s*为主/);
    let names = (m ? m[1] : '').split(/[、,，\/]/).map(x => x.trim()).filter(Boolean).slice(0, 3);
    if (!names.length) return '';
    return '<div class="swatches"><span class="swatches__label">主色 / COLOR PALETTE</span>' +
      names.map(n => '<span class="swatches__chip"><i class="swatches__dot" style="background:' +
        (SWATCH_COLORS[n] || '#B9B1A0') + '"></i>' + esc(n) + '</span>').join('') +
      '<span class="swatches__cap">共 ' + names.length + ' 色 · ≤ 3 ✓</span></div>';
  }

  /* ---------- 示例成品角标：只在首屏预渲染时显示 ---------- */
  function showDemoBadge(on) {
    const el = $('#demoBadge');
    if (el) el.hidden = !on;
  }

  /* ---------- NO.007 真实试穿图库：模特身穿搭配方案同款衣服 ---------- */
  const TryOn = (() => {
    /* 每条记录是一张完整的「模特身穿同款」实拍/生成整图，按单品组合键精确匹配 */
    /* 规则引擎全部输出只有 4 种上衣 × 2 种下装 × 2 种鞋 = 16 种组合，这里逐一配齐 */
    const LOOKS = [
      { key: 'knit|skirt|sneaker', src: 'assets/look-set1.jpg', gender: '女' },
      { key: 'shirt|pants|sneaker', src: 'assets/look-set2.jpg', gender: '女' },
      { key: 'knit|pants|leather', src: 'assets/look-set3.jpg', gender: '女' },
      { key: 'shirt|skirt|leather', src: 'assets/look-set4.jpg', gender: '女' },
      { key: 'knit|skirt|leather', src: 'assets/look-set5.jpg', gender: '女' },
      { key: 'knit|pants|sneaker', src: 'assets/look-set6.jpg', gender: '女' },
      { key: 'shirt|skirt|sneaker', src: 'assets/look-set7.jpg', gender: '女' },
      { key: 'jacket|pants|sneaker', src: 'assets/look-set8.jpg', gender: '女' },
      { key: 'jacket|pants|leather', src: 'assets/look-set9.jpg', gender: '女' },
      { key: 'jacket|skirt|sneaker', src: 'assets/look-set10.jpg', gender: '女' },
      { key: 'jacket|skirt|leather', src: 'assets/look-set11.jpg', gender: '女' },
      { key: 'tee|pants|sneaker', src: 'assets/look-set12.jpg', gender: '女' },
      { key: 'tee|pants|leather', src: 'assets/look-set13.jpg', gender: '女' },
      { key: 'tee|skirt|sneaker', src: 'assets/look-set14.jpg', gender: '女' },
      { key: 'tee|skirt|leather', src: 'assets/look-set15.jpg', gender: '女' },
      { key: 'shirt|pants|leather', src: 'assets/look-set16.jpg', gender: '女' },
      /* 男装方案只会出现 8 种组合（不含半身裙），同样逐一套齐 */
      { key: 'knit|pants|sneaker', src: 'assets/look-m1.jpg', gender: '男' },
      { key: 'tee|pants|sneaker', src: 'assets/look-m2.jpg', gender: '男' },
      { key: 'shirt|pants|sneaker', src: 'assets/look-m3.jpg', gender: '男' },
      { key: 'jacket|pants|sneaker', src: 'assets/look-m4.jpg', gender: '男' },
      { key: 'jacket|pants|leather', src: 'assets/look-m5.jpg', gender: '男' },
      { key: 'shirt|pants|leather', src: 'assets/look-m6.jpg', gender: '男' },
      { key: 'knit|pants|leather', src: 'assets/look-m7.jpg', gender: '男' },
      { key: 'tee|pants|leather', src: 'assets/look-m8.jpg', gender: '男' }
    ];

    /* NO.008 四档预算专属同款试穿图：plus / pro / lux 各 16 张女装 + 8 张男装，按生成顺序一一对应 */
    const TIER_LOOK_KEYS = {
      女: [
        'knit|skirt|sneaker', 'shirt|pants|sneaker', 'knit|pants|leather', 'shirt|skirt|leather',
        'knit|skirt|leather', 'knit|pants|sneaker', 'shirt|skirt|sneaker', 'jacket|pants|sneaker',
        'jacket|pants|leather', 'jacket|skirt|sneaker', 'jacket|skirt|leather', 'tee|pants|sneaker',
        'tee|pants|leather', 'tee|skirt|sneaker', 'tee|skirt|leather', 'shirt|pants|leather'
      ],
      男: [
        'knit|pants|sneaker', 'tee|pants|sneaker', 'shirt|pants|sneaker', 'jacket|pants|sneaker',
        'jacket|pants|leather', 'shirt|pants|leather', 'knit|pants|leather', 'tee|pants|leather'
      ]
    };
    ['plus', 'pro', 'lux'].forEach(tier => {
      ['女', '男'].forEach(g => {
        TIER_LOOK_KEYS[g].forEach((key, idx) => {
          LOOKS.push({
            key: key,
            src: 'assets/look-' + tier + '-' + (g === '女' ? 'f' : 'm') + (idx + 1) + '.jpg',
            gender: g,
            tier: tier
          });
        });
      });
    });

    function find(keys, gender, tier) {
      if (!keys || keys.length < 3) return null;
      const sig = keys.slice(0, 3).join('|');
      const wantTier = tier || 'base';
      const list = LOOKS.filter(l => (l.tier || 'base') === wantTier && l.key === sig);
      if (!list.length) return null;
      if (gender && gender !== '不限') return list.find(l => l.gender === gender) || null;
      /* 「不限 / 中性」的服装池与女生共用，直接匹配已备好的同款图 */
      return list.find(l => l.gender === '女') || list[0] || null;
    }

    function refresh() {
      $$('.set__model').forEach(node => {
        const keys = (node.dataset.lookItems || '').split(',').filter(Boolean);
        const gender = node.dataset.lookGender || '';
        const tier = node.dataset.lookTier || 'base';
        const img = node.querySelector('img');
        const em = node.querySelector('em');
        if (!img) return;
        const hit = find(keys, gender, tier);
        if (hit) {
          if (img.getAttribute('src') !== hit.src) img.src = hit.src;
          node.dataset.lookReal = '1';
          node.title = 'AI 生成示意图：点击放大查看模特身穿本套同款搭配';
          if (em) em.textContent = 'AI 生成 · 同款试穿 · 点击放大';
        } else {
          node.dataset.lookReal = '0';
          node.title = 'AI 生成示意图：点击放大查看体型参考模特';
          if (em) em.textContent = 'AI 生成 · 体型参考 · 点击放大';
        }
      });
    }

    return { refresh, find };
  })();

  /* ---------- 渲染 ---------- */
  function renderSet(s, i, profile) {
    const budgetLabel = W.BUDGETS[profile.budget] ? W.BUDGETS[profile.budget].label : '';
    const tag = (profile.season || '') + ' · ' + budgetLabel;
    const b = budgetInfo(s, profile);
    const mm = matchedModel(profile);
    const lookTier = (W.TIER_KEYS && W.TIER_KEYS[profile.budget]) || 'base';
    const lookKeys = (s.item || []).slice(0, 3)
      .map(it => W.itemImageKey(it.suggest, it.name));
    const hitLook = TryOn.find(lookKeys, profile.gender, lookTier);
    const modelBadge = mm.list.length
      ? '<button type="button" class="set__model" data-look="' + i +
        '" data-look-model="' + esc(mm.list[0].src) + '" data-look-items="' + esc(lookKeys.join(',')) +
        '" data-look-gender="' + esc(profile.gender || '') + '" data-look-tier="' + esc(lookTier) + '" data-look-real="' + (hitLook ? '1' : '0') +
        '" title="' + (hitLook ? 'AI 生成示意图：点击放大查看模特身穿本套同款搭配' : 'AI 生成示意图：点击放大查看体型参考模特') +
        '" aria-label="查看 SET 0' + (i + 1) + (hitLook ? ' AI 生成模特同款试穿大图' : ' AI 生成体型参考大图') + '">' +
        '<img src="' + esc(hitLook ? hitLook.src : mm.list[0].src) +
        '" alt="SET 0' + (i + 1) + (hitLook ? ' AI 生成模特身穿同款搭配示意图' : ' AI 生成体型参考模特示意图') + '">' +
        '<em>' + (hitLook ? 'AI 生成 · 同款试穿 · 点击放大' : 'AI 生成 · 体型参考 · 点击放大') + '</em></button>'
      : '';
    const items = (s.item || []).map(it => `
      <div class="item">
        ${itemThumb(it, it.name)}
        <div class="item__body">
          <div class="item__head">
            <span class="item__name">${esc(it.name)}</span>
            <span class="item__price">${esc(it.price_range)}</span>
          </div>
          <div class="item__suggest">${esc(it.suggest)}</div>
          <div class="item__tips"><b>避坑</b>${esc(it.tips)}</div>
        </div>
      </div>`).join('');
    return `
      <article class="set ${i === 0 ? 'set--best' : 'set--alt'}">
        <div class="set__ghost" aria-hidden="true">0${i + 1}</div>
        <div class="set__head">
          <span class="set__index">SET 0${i + 1}</span>
          ${i === 0 ? '<span class="set__best">主推 / BEST MATCH</span>' : ''}
          <h3 class="set__name">${esc(s.set_name)}</h3>
          ${modelBadge}
          <span class="set__tag">${esc(tag)}</span>
        </div>
        <div class="set__meta-row">
          <div class="set__budget">
            整套合计 <b>¥${b.lo}–${b.hi}</b>
            <span class="${b.ok ? 'ok' : ''}">${b.ok ? '✓ 在 ¥' + b.cap + ' 档内' : '⚠ 超出 ¥' + b.cap + ' 档'}</span>
          </div>
          ${colorSwatchesHTML(s)}
        </div>
        <div class="items">${items}</div>
        <p class="ai-gen-note">AI 生成示意图 · 本套模特试穿图与单品参考图均由 AI 生成，非实拍照片</p>
        <div class="set__reason">${esc(s.suitable_reason)}</div>
        <div class="set__foot">
          <div class="note-box">
            <div class="note-box__label">COLOR LOGIC / 配色逻辑</div>
            <div class="note-box__body">${esc(s.color_logic)}</div>
          </div>
          <div class="note-box">
            <div class="note-box__label">WEAR STEP / 穿搭技巧</div>
            <div class="note-box__body">${esc(s.wear_step)}</div>
          </div>
        </div>
      </article>`;
  }

  function render(plan, profile, source) {
    state.plan = plan; state.profile = profile; state.source = source || 'local';
    $('#summaryText').textContent = plan.summary;
    $('#totalStyle').textContent = plan.total_style;
    $('#briefModels').innerHTML = briefModelsHTML(profile);
    $('#viewCards').innerHTML = (plan.collocation_list || []).map((s, i) => renderSet(s, i, profile)).join('');
    $('#jsonBlock').textContent = JSON.stringify(plan, null, 2);
    $('#buyText').textContent = plan.buy_suggest;
    $('#tabooList').innerHTML = String(plan.taboo || '').split('；').filter(Boolean)
      .map(t => '<li>' + esc(t.trim()) + '</li>').join('');

    const aiBadge = $('#aiBadge');
    if (aiBadge) aiBadge.hidden = state.source !== 'ai';
    const warns = auditPlan(plan, profile, state.source);
    const bar = $('#auditBar');
    bar.className = 'audit ' + (warns.length ? 'audit--warn' : 'audit--ok');
    bar.innerHTML = '<b>' + (warns.length ? '规则校验 · 需注意' : '规则校验通过') + '</b>' +
      '<span>' + esc(warns.length
        ? warns.slice(0, 3).join('；') + (warns.length > 3 ? ' 等 ' + warns.length + ' 项' : '') +
          (state.source === 'ai' ? '。可点「换一组」重新生成，或稍后重试。' : '')
        : '套数 1–2 · 单品与整套不超预算 · 主色 ≤ 3 · 避雷已过滤 · 雷区 3 条') + '</span>';

    $('#emptyState').hidden = true;
    $('#resultBox').hidden = false;
    $('#resultTools').hidden = false;
    switchView('cards');
    TryOn.refresh();
    if (!state.booting && window.innerWidth < 1080) $('.col-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return warns;
  }

  function switchView(which) {
    const cards = which === 'cards';
    $('#viewCards').hidden = !cards;
    $('#viewJson').hidden = cards;
    $('#tabCards').classList.toggle('is-active', cards);
    $('#tabJson').classList.toggle('is-active', !cards);
    $('#tabCards').setAttribute('aria-selected', String(cards));
    $('#tabJson').setAttribute('aria-selected', String(!cards));
  }

  /* ---------- 本地生成 ---------- */
  function generate(silent) {
    showDemoBadge(false);
    const p = readProfile();
    if (!p.budget) { flagMissing('budget', '先选一下整套预算'); return []; }
    if (!p.season) { flagMissing('season', '先选一下季节，面料要跟着季节走'); return []; }
    const plan = ENGINE.buildPlan(p, state.variant);
    const warns = render(plan, p, 'local');
    if (!silent) toast('已生成 ' + plan.collocation_list.length + ' 套搭配 · 预算 / 主色 / 体型规则已校验');
    return warns;
  }

  function flagMissing(group, msg) {
    const el = $('.chips[data-group="' + group + '"]');
    if (el) {
      el.style.outline = '2px solid var(--color-accent)';
      el.style.outlineOffset = '4px';
      setTimeout(() => { el.style.outline = ''; el.style.outlineOffset = ''; }, 2200);
    }
    toast(msg);
  }

  /* ---------- 示例 / 清空 ---------- */
  const DEMO = {
    gender: '女', height: '162', weight: '55', age: '24',
    body: ['梨形', '腿短'], budget: '150-300', season: '秋',
    scene: ['通勤上班', '周末出游'], style: ['干净日系', '韩系简约'],
    avoid: ['紧身裤', '亮色'], note: '公司不能穿短裤，肤色偏黄'
  };
  function fillDemo(quiet) {
    $('#height').value = DEMO.height; $('#weight').value = DEMO.weight; $('#age').value = DEMO.age;
    $('#note').value = DEMO.note;
    $$('.chips').forEach(g => {
      const key = g.dataset.group;
      const vals = DEMO[key] || [];
      $$('.chip', g).forEach(c => syncChip(c, vals.includes(c.dataset.value)));
    });
    updateModelPreview();
    if (!quiet) toast('已填入示例（女生 · 梨形 / 腿短），可直接点生成');
  }
  /* 清空后不回到空状态：立刻恢复示例成品，首屏永远有东西可看 */
  function resetAll() {
    state.variant = 0;
    $$('.chips').forEach(g => { g.style.outline = ''; });
    fillDemo(true);
    generate(true);
    showDemoBadge(true);
    toast('已恢复示例方案');
  }

  /* ---------- 购物清单 ---------- */
  function shoppingList(plan) {
    const lines = ['型录 FIT NOTE · 购物清单', '整体风格：' + (plan.total_style || ''), ''];
    (plan.collocation_list || []).forEach((s, i) => {
      lines.push('【SET 0' + (i + 1) + '】' + (s.set_name || ''));
      (s.item || []).forEach(it => {
        lines.push('  · ' + it.name + '：' + it.suggest + '  ' + it.price_range);
      });
      const b = budgetInfo(s, state.profile || {});
      lines.push('  整套合计 ¥' + b.lo + '–' + b.hi);
      lines.push('');
    });
    lines.push('购买渠道：' + (plan.buy_suggest || ''));
    lines.push('避雷：' + (plan.taboo || ''));
    return lines.join('\n');
  }

  /* ============================================================
     NO.010 AI 能力：云端大模型（免 Key、免登录）
     - AI 方案生成：大模型按同一套指令输出严格 JSON → 规则校验 → 不合格自动回退本地规则引擎
     - AI 穿搭顾问：流式问答，可连续追问
     ============================================================ */
  const CLOUD_PUBLIC = {
    endpoint: 'https://mens-outfit-guide-02720.app.workbuddy.host',
    oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
    publishableKey: 'wbpk_rNF8MO3qq7RN03RLCBvuWc_Occti0VMukjQ9l5yrD9IRVS0fIy0w8zp'
  };

  const AI = (() => {
    let client = null;
    let modelId = null;
    let lastAt = 0;
    let lastErrorText = '';

    const HOST_ORIGIN = (() => {
      try { return new URL(CLOUD_PUBLIC.endpoint).origin; } catch (e) { return CLOUD_PUBLIC.endpoint; }
    })();
    const RELAY_SHARE = 'V6MIZNQO6V';

    /* 中转通道：页面不在云服务 Origin 白名单里时（自有域名 aihub-hobby.cc.cd / 本地预览），
       浏览器直接调模型会被 CORS 拦截。改为在页面里挂一个隐藏 iframe，
       加载托管域名下的 ai-relay.html（Origin 合法）代调模型，流式结果用 postMessage 回传。 */
    const Relay = (() => {
      let frame = null;
      let ready = null;
      let readyResolve = null;
      let readyReject = null;
      let seq = 0;
      const jobs = new Map();

      function post(msg) {
        if (frame && frame.contentWindow) frame.contentWindow.postMessage(msg, HOST_ORIGIN);
      }
      function onMessage(e) {
        if (e.origin !== HOST_ORIGIN) return;
        const d = e.data;
        if (!d || d.source !== 'fitnote-ai-relay') return;
        if (d.type === 'ready') { if (readyResolve) readyResolve(); return; }
        const job = jobs.get(d.id);
        if (!job) return;
        if (d.type === 'delta') { job.last = Date.now(); if (job.onDelta) job.onDelta(d.delta || '', d.all || ''); return; }
        if (d.type === 'done') { job.finish(null, d.text || ''); return; }
        if (d.type === 'error') {
          const raw = d.error || {};
          const err = new Error(raw.message || 'AI_RELAY_ERROR');
          if (raw.name) err.name = raw.name;
          if (raw.status) err.status = raw.status;
          err.error = { code: raw.code || '' };
          job.finish(err);
        }
      }
      function ensure() {
        if (ready) return ready;
        if (typeof document === 'undefined' || !document.body) return Promise.reject(new Error('AI_SDK_MISSING'));
        ready = new Promise((resolve, reject) => {
          let settled = false;
          const timer = setTimeout(() => {
            if (settled) return;
            settled = true; readyResolve = null; readyReject = null;
            reject(new Error('AI_SDK_MISSING'));
          }, 9000);
          readyResolve = () => {
            if (settled) return;
            settled = true; clearTimeout(timer);
            resolve(true);
          };
          readyReject = () => {
            if (settled) return;
            settled = true; clearTimeout(timer);
            reject(new Error('AI_SDK_MISSING'));
          };
          window.addEventListener('message', onMessage);
          const f = document.createElement('iframe');
          f.setAttribute('aria-hidden', 'true');
          f.setAttribute('tabindex', '-1');
          f.title = 'AI relay';
          f.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden;pointer-events:none';
          f.src = CLOUD_PUBLIC.endpoint + '/ai-relay.html?sharecode=' + encodeURIComponent(RELAY_SHARE);
          frame = f;
          document.body.appendChild(f);
        });
        ready.catch(() => {
          ready = null;
          try { if (frame && frame.parentNode) frame.parentNode.removeChild(frame); } catch (e) {}
          frame = null;
        });
        return ready;
      }
      function run(messages, o) {
        return ensure().then(() => new Promise((resolve, reject) => {
          const id = ++seq;
          const maxTotal = o.maxTotal || 90000;
          const job = { last: Date.now(), onDelta: o.onDelta, done: false, finish: null };
          let idleTimer = 0, totalTimer = 0;
          const onAbort = () => {
            post({ source: 'fitnote-ai-host', type: 'abort', id });
            const ae = new Error('aborted'); ae.name = 'AbortError';
            job.finish(ae);
          };
          job.finish = (err, text) => {
            if (job.done) return;
            job.done = true;
            jobs.delete(id);
            clearInterval(idleTimer); clearTimeout(totalTimer);
            if (o.signal) o.signal.removeEventListener('abort', onAbort);
            if (err) reject(err); else resolve(text);
          };
          jobs.set(id, job);
          if (o.signal) {
            if (o.signal.aborted) { onAbort(); return; }
            o.signal.addEventListener('abort', onAbort, { once: true });
          }
          const tooSlow = () => {
            post({ source: 'fitnote-ai-host', type: 'abort', id });
            const te = new Error('AI_TIMEOUT'); te.name = 'TimeoutError';
            job.finish(te);
          };
          idleTimer = setInterval(() => { if (!job.done && Date.now() - job.last > 16000) tooSlow(); }, 1000);
          totalTimer = setTimeout(() => { if (!job.done) tooSlow(); }, maxTotal);
          post({
            source: 'fitnote-ai-host', type: 'run', id, messages,
            opts: { temperature: o.temperature, retryModel: !!o.retryModel }
          });
        }));
      }
      return { run };
    })();

    function getClient() {
      if (client) return client;
      const WB = window.WorkBuddyCloud;
      if (!WB || typeof WB.createWorkBuddyCloud !== 'function') return null;
      try {
        client = WB.createWorkBuddyCloud({
          endpoint: CLOUD_PUBLIC.endpoint,
          oauthRelayBaseUrl: CLOUD_PUBLIC.oauthRelayBaseUrl,
          publishableKey: CLOUD_PUBLIC.publishableKey
        });
      } catch (e) { client = null; }
      return client;
    }

    function available() {
      const c = getClient();
      return !!(c && c.llm && c.llm.chat && c.llm.chat.completions && c.llm.models);
    }

    /* 模型列表只来自云端目录：优先响应快的对话模型，禁用项跳过 */
    async function pickModel(force) {
      if (modelId && !force) return modelId;
      const c = getClient();
      if (!c || !c.llm || !c.llm.models) return null;
      try {
        const list = (await Promise.race([
          c.llm.models.list(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('AI_TIMEOUT')), 8000))
        ])) || [];
        const ok = list.filter(m => m && m.disabled !== true && m.enabled !== false && m.id);
        if (!ok.length) { modelId = null; return null; }
        const prefer = ['fast-model', 'deepseek-v4-flash', 'glm-5.3-flash', 'balanced-model', 'hy4flash-free', 'auto'];
        let hit = null;
        for (let i = 0; i < prefer.length && !hit; i++) hit = ok.find(m => m.id === prefer[i]) || null;
        modelId = (hit || ok[0]).id;
      } catch (e) {
        modelId = null;
      }
      return modelId;
    }

    function friendly(err) {
      const code = (err && err.error && err.error.code) || '';
      const status = err && err.status;
      if (err && err.message === 'AI_SDK_MISSING') return 'AI 服务脚本没有加载成功（网络受限）';
      if (err && err.message === 'AI_NO_MODEL') return 'AI 模型目录暂时为空';
      if (err && err.name === 'TimeoutError') return 'AI 响应超时（网络或服务较慢）';
      if (code === 'quota_rate_limited' || status === 429) return 'AI 调用有点频繁，请等几秒再试';
      if (code.indexOf('quota_') === 0) return 'AI 额度暂时用完了，请稍后再试';
      if (code === 'login_required') return 'AI 服务需要登录后才能使用';
      if (code.indexOf('auth_') === 0) return '当前访问地址无法直连 AI 服务，请通过官方链接访问';
      if (code === 'capability_disabled') return 'AI 服务当前未开启';
      if (code.indexOf('gateway_') === 0 || code.indexOf('model_') === 0) return 'AI 模型服务暂时不可用，请稍后重试';
      if (code.indexOf('internal_') === 0) return 'AI 服务开小差了，请稍后重试';
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return '网络似乎断开了，请检查网络';
      return 'AI 服务暂时不可用' + (code ? '（' + code + '）' : '');
    }

    /* 单次流式调用（托管域名直连）：把 SSE 增量拼成完整文本；失败时换一个模型重试一次 */
    async function runDirect(messages, opts) {
      const c = getClient();
      if (!c) throw new Error('AI_SDK_MISSING');
      const o = opts || {};
      for (let attempt = 0; attempt < 2; attempt++) {
        const mid = await pickModel(attempt > 0);
        if (!mid) throw new Error('AI_NO_MODEL');
        const gap = 900 - (Date.now() - lastAt);
        if (gap > 0) await new Promise(r => setTimeout(r, gap));
        lastAt = Date.now();
        const localCtl = new AbortController();
        const timer = setTimeout(() => localCtl.abort(), (o.maxTotal || 90000));
        let text = '';
        try {
          const req = {
            model: mid,
            messages,
            stream: true,
            temperature: o.temperature == null ? 0.7 : o.temperature,
            signal: localCtl.signal
          };
          const onOuterAbort = () => localCtl.abort();
          if (o.signal) {
            if (o.signal.aborted) localCtl.abort();
            else o.signal.addEventListener('abort', onOuterAbort, { once: true });
          }
          const stream = c.llm.chat.completions.create(req);
          const it = stream[Symbol.asyncIterator]();
          const started = Date.now();
          let lastChunk = Date.now();
          while (true) {
            const next = await Promise.race([
              it.next(),
              new Promise((_, rej) => setTimeout(() => {
                const e = new Error('AI_TIMEOUT'); e.name = 'TimeoutError'; rej(e);
              }, Math.max(1000, 16000 - (Date.now() - lastChunk))))
            ]);
            if (next.done) break;
            lastChunk = Date.now();
            const chunk = next.value;
            const choice = chunk && chunk.choices && chunk.choices[0];
            const d = choice && choice.delta;
            if (d && d.content) {
              text += d.content;
              if (o.onDelta) o.onDelta(d.content, text);
            }
            if (Date.now() - started > (o.maxTotal || 90000)) {
              const e = new Error('AI_TIMEOUT'); e.name = 'TimeoutError'; throw e;
            }
          }
          return text;
        } catch (e) {
          localCtl.abort();
          const abortedByUser = o.signal && o.signal.aborted;
          if (abortedByUser) { const ae = new Error('aborted'); ae.name = 'AbortError'; throw ae; }
          if (e && e.name === 'TimeoutError') throw e;
          const code = (e && e.error && e.error.code) || '';
          const retriable = code === 'model_not_granted' || code.indexOf('request_') === 0 || code.indexOf('model_') === 0;
          if (attempt === 0 && retriable) { modelId = null; continue; }
          throw e;
        } finally {
          clearTimeout(timer);
        }
      }
      throw new Error('AI_NO_MODEL');
    }

    /* 单次流式调用（中转通道）：经由托管域名下的 ai-relay.html 代为调用，协议与直连一致 */
    async function runViaRelay(messages, opts) {
      const o = opts || {};
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          return await Relay.run(messages, Object.assign({}, o, { retryModel: attempt > 0 }));
        } catch (e) {
          if (o.signal && o.signal.aborted) { const ae = new Error('aborted'); ae.name = 'AbortError'; throw ae; }
          if (e && e.name === 'TimeoutError') throw e;
          const code = (e && e.error && e.error.code) || '';
          const retriable = code === 'model_not_granted' || code.indexOf('request_') === 0 || code.indexOf('model_') === 0;
          if (attempt === 0 && retriable) continue;
          throw e;
        }
      }
      throw new Error('AI_NO_MODEL');
    }

    /* 对外的统一入口：托管域名内直接调模型，其它来源（自有域名等）走中转通道 */
    async function run(messages, opts) {
      let hosted = false;
      try { hosted = location.origin === HOST_ORIGIN; } catch (e) { hosted = false; }
      return hosted ? runDirect(messages, opts) : runViaRelay(messages, opts);
    }

    return { available, run, friendly };
  })();

  const QA_SYS = [
    '你是「型录 FIT NOTE」的 AI 穿搭顾问，面向预算有限的学生和上班族，像懂行的编辑朋友：先给结论再讲理由，具体、务实、不端着、不推销。',
    '回答要求：',
    '1. 涉及搭配时按「上装 / 下装 / 鞋子 / 可选配饰」列清楚，写清颜色、版型与面料；单品尽量是国内常见基础款；价格按「¥数字–数字」写区间，所有单品合计不得超过用户预算。',
    '2. 一套搭配主色不超过 3 个，优先黑、白、灰、藏蓝、卡其、燕麦等基础色。',
    '3. 修饰身材：腿短→高腰、裤鞋同色；梨形→下装 A 字或直筒、深色下装；苹果形→V 领或开衫纵向线条、高腰直筒；溜肩→有肩线或挺括领口；头大→少用高领与膨胀帽型；偏胖→H 版型、哑光挺括面料、拒绝紧身；偏瘦→微宽松叠穿增加量感。',
    '4. 严格遵守用户的避雷清单；男性不推荐裙装；性别为「不限」时用中性直筒基础款。',
    '5. 按用户所在季节给面料与厚度建议。',
    '6. 只回答穿搭、形象与购物相关问题，无关问题用一句话礼貌拉回穿搭；不编造具体店铺链接和库存。',
    '7. 回答控制在 250 字以内，短句分行，不用表格、不用代码块、不用 Markdown 标题。',
    '8. 若用户条件齐全，可以提醒他填好页面左侧信息，点「AI 生成搭配方案」获取带模特同款图与实物参考图的两套完整方案。'
  ].join('\n');

  const QA = (() => {
    const MAX_TURNS = 10;
    const history = [];
    let convId = '';
    let controller = null;
    let busy = false;
    let lastSend = 0;

    function newConvId() {
      return 'fitnote-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    }
    function profileBlock() {
      const p = readProfile();
      const bits = [];
      if (p.gender) bits.push('性别：' + p.gender);
      if (p.height) bits.push('身高：' + p.height + 'cm');
      if (p.weight) bits.push('体重：' + p.weight + 'kg');
      if (p.age) bits.push('年龄：' + p.age + '岁');
      if (p.body && p.body.length) bits.push('体型：' + p.body.join('、'));
      if (p.budget) bits.push('整套预算：' + ((W.BUDGETS[p.budget] && W.BUDGETS[p.budget].label) || p.budget) + '（合计上限 ¥' + (CAPS[p.budget] || 600) + '）');
      if (p.season) bits.push('季节：' + p.season);
      if (p.scene && p.scene.length) bits.push('场景：' + p.scene.join('、'));
      if (p.style && p.style.length) bits.push('偏好风格：' + p.style.join('、'));
      if (p.avoid && p.avoid.length) bits.push('避雷：' + p.avoid.join('、'));
      if (p.note) bits.push('备注：' + p.note);
      if (!bits.length) return '';
      return '【我在页面填写的条件】' + bits.join('；') + '\n';
    }
    /* 只做轻量加粗（**文字**），全部走文本节点，不解析 HTML，避免模型输出被当成代码执行 */
    function renderRich(el, text) {
      el.textContent = '';
      String(text || '').split(/(\*\*[^*]+\*\*)/g).forEach(part => {
        if (!part) return;
        const m = part.match(/^\*\*([^*]+)\*\*$/);
        if (m) {
          const b = document.createElement('strong');
          b.textContent = m[1];
          el.appendChild(b);
        } else {
          el.appendChild(document.createTextNode(part));
        }
      });
    }
    function bubble(role, text) {
      const log = $('#qaLog');
      const wrap = document.createElement('div');
      wrap.className = 'qa-msg ' + (role === 'me' ? 'qa-msg--me' : 'qa-msg--bot');
      const who = document.createElement('span');
      who.className = 'qa-msg__who';
      who.textContent = role === 'me' ? '我' : 'AI 顾问';
      const body = document.createElement('div');
      body.className = 'qa-msg__body';
      body.textContent = text || '';
      wrap.appendChild(who);
      wrap.appendChild(body);
      log.appendChild(wrap);
      log.scrollTop = log.scrollHeight;
      return body;
    }
    function setBusy(on) {
      busy = on;
      const send = $('#qaSend'), stop = $('#qaStop'), input = $('#qaInput');
      if (send) { send.disabled = on; send.textContent = on ? '回答中…' : '提问'; }
      if (stop) stop.hidden = !on;
      if (input) input.disabled = false;
    }

    async function ask(text) {
      const raw = String(text || '').trim();
      if (!raw) { toast('先输入一个穿搭问题'); return; }
      if (raw.length > 300) { toast('问题太长啦，控制在 300 字以内'); return; }
      if (busy) return;
      const wait = 1500 - (Date.now() - lastSend);
      if (wait > 0) { toast('提问太快了，稍等一下再问'); return; }
      if (!AI.available()) {
        bubble('bot', 'AI 服务脚本没有加载成功（可能是网络受限），暂时无法问答。你仍然可以使用左侧的「AI 生成搭配方案」；若 AI 也不可用，会自动用本地规则引擎生成方案。');
        return;
      }
      lastSend = Date.now();
      if (!convId) convId = newConvId();
      bubble('me', raw);
      const body = bubble('bot', '正在思考…');
      body.parentNode.classList.add('is-pending');
      const msgs = [{ role: 'system', content: QA_SYS }]
        .concat(history.slice(-MAX_TURNS))
        .concat([{ role: 'user', content: profileBlock() + raw }]);
      history.push({ role: 'user', content: raw });
      controller = new AbortController();
      setBusy(true);
      let reply = '';
      try {
        reply = await AI.run(msgs, {
          temperature: 0.75,
          signal: controller.signal,
          onDelta: (_d, all) => {
            if (body.parentNode.classList.contains('is-pending')) body.parentNode.classList.remove('is-pending');
            body.textContent = all;
            const log = $('#qaLog');
            log.scrollTop = log.scrollHeight;
          }
        });
        reply = String(reply || '').trim();
        if (!reply) {
          body.parentNode.classList.add('is-error');
          body.textContent = 'AI 这次没有返回内容，请再问一次试试。';
          history.pop();
        } else {
          renderRich(body, reply);
          history.push({ role: 'assistant', content: reply });
          while (history.length > MAX_TURNS * 2) history.shift();
        }
      } catch (e) {
        body.parentNode.classList.remove('is-pending');
        if (e && e.name === 'AbortError') {
          if (!reply) { body.parentNode.classList.add('is-error'); body.textContent = '已停止回答。可以重新提问。'; history.pop(); }
          else { history.push({ role: 'assistant', content: reply }); }
        } else {
          body.parentNode.classList.add('is-error');
          body.textContent = (reply ? reply + '\n\n' : '') + AI.friendly(e) + '。可以稍后点「提问」重试，或直接填好左侧信息用「AI 生成搭配方案」。';
          if (!reply) history.pop(); else history.push({ role: 'assistant', content: reply });
        }
      } finally {
        controller = null;
        setBusy(false);
      }
    }

    function init() {
      const form = $('#qaForm'), input = $('#qaInput'), stop = $('#qaStop');
      if (!form) return;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = input.value.trim();
        if (!v) { toast('先输入一个穿搭问题'); return; }
        input.value = '';
        ask(v);
      });
      if (stop) stop.addEventListener('click', () => { if (controller) controller.abort(); });
      $$('#qaChips .qa-chip').forEach(chip => chip.addEventListener('click', () => ask(chip.textContent)));
    }
    return { init, ask };
  })();

  /* ---------- AI 方案生成（默认主流程，失败自动回退本地规则引擎） ---------- */
  const AI_PLAN_RULES = [
    '',
    '补充输出要求（务必遵守）：',
    '- 每个 price_range 一律写成「¥数字–数字」形式（例如 ¥89–129），配饰若无写「¥0」，不得出现其他格式。',
    '- 每套的 color_logic 必须包含「共 N 色」（N 为 1–3 的整数），例如「共 3 色：…」。',
    '- taboo 必须正好 3 条，用中文分号「；」分隔。',
    '- 整套预算上限见用户信息：三件主要单品（上衣 + 下装 + 鞋）合计不得超过上限，单品价格也不得超过上限。',
    '- 只输出一个 JSON 对象本身，不要 markdown 代码块、不要任何解释文字。'
  ].join('\n');

  function extendPlanPrompt() {
    return String(ENGINE.SYSTEM_PROMPT || '').replace(/按照这些要求给我开发一个网站\s*$/, '').trim() + AI_PLAN_RULES;
  }

  /* 给大模型的价格区间（来自站点预算档），让它有明确数字可依，避免整套超预算 */
  function budgetGuide(budgetKey) {
    const b = W.BUDGETS[budgetKey];
    const cap = CAPS[budgetKey] || 600;
    if (!b) return '整套预算上限 ¥' + cap + '，四件合计不得超过该上限。';
    const r = (a) => '¥' + ((a && a[0]) || 0) + '–' + ((a && a[1]) || 0);
    return '价格区间（必须遵守）：上装 ' + r(b.top) + '，下装 ' + r(b.bottom) + '，鞋子 ' + r(b.shoes) +
      '，配饰 ' + r(b.acc) + '；四件合计不得超过整套上限 ¥' + cap + '。';
  }

  function parsePlanText(text) {
    let t = String(text || '').trim();
    t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) t = t.slice(a, b + 1);
    const raw = JSON.parse(t);
    if (!raw || !Array.isArray(raw.collocation_list) || !raw.collocation_list.length) throw new Error('结构不符');
    return normalizePlan(raw);
  }

  let aiPlanBusy = false;
  async function generateByAI(opts) {
    const o = opts || {};
    const btn = o.btn || null;
    const p = readProfile();
    if (!p.budget) { flagMissing('budget', '先选一下整套预算'); return; }
    if (!p.season) { flagMissing('season', '先选一下季节，面料要跟着季节走'); return; }
    if (aiPlanBusy) { toast('AI 正在生成上一套，请稍候'); return; }
    showDemoBadge(false);
    const oldHtml = btn ? btn.innerHTML : '';
    if (!AI.available()) {
      toast('AI 服务脚本没加载成功（可能网络受限），已改用本地规则引擎生成');
      generate(true);
      return;
    }
    aiPlanBusy = true;
    if (btn) { btn.disabled = true; btn.innerHTML = 'AI 正在搭配…'; }
    let shown = 0;
    try {
      const sys = extendPlanPrompt();
      const guide = budgetGuide(p.budget);
      const usr = ENGINE.buildUserMessage(p) +
        '\n整套预算上限：¥' + (CAPS[p.budget] || 600) + '（三件主要单品合计必须 ≤ 该上限，每个单品也不得超过该上限）' +
        '\n' + guide +
        (o.again ? '\n这次请换一组与常规思路不同的搭配组合（不同品类或不同配色），仍是 2 套以内。' : '');
      const text = await AI.run([
        { role: 'system', content: sys },
        { role: 'user', content: usr }
      ], {
        temperature: o.again ? 0.9 : 0.6,
        onDelta: (_d, all) => {
          if (btn && all.length - shown >= 180) {
            shown = all.length;
            btn.innerHTML = 'AI 正在搭配… 已生成 ' + shown + ' 字';
          }
        }
      });
      let plan = parsePlanText(text);
      let warns = auditPlan(plan, p, 'ai');
      /* 没过硬规则：带着具体问题让 AI 自纠一次（温度调低），仍不过则换本地规则引擎 */
      if (warns.length) {
        try {
          const fixedText = await AI.run([
            { role: 'system', content: sys },
            { role: 'user', content: usr },
            { role: 'assistant', content: JSON.stringify(plan) },
            { role: 'user', content: '上面这版没有通过硬规则校验：' + warns.slice(0, 4).join('；') +
              '。请严格按系统要求与价格区间重写一版完整 JSON：' + guide +
              ' 只输出 JSON 本体，不要解释。' }
          ], { temperature: 0.25 });
          const plan2 = parsePlanText(fixedText);
          const w2 = auditPlan(plan2, p, 'ai');
          if (w2.length <= warns.length) { plan = plan2; warns = w2; }
        } catch (_) { /* 自纠失败则保留第一版，交给下面的兜底判断 */ }
      }
      if (warns.length) {
        toast('AI 方案未通过硬规则校验（' + warns[0] + ' 等），已改用本地规则引擎生成');
        generate(true);
        return;
      }
      render(plan, p, 'ai');
      toast('AI 方案已生成 · 预算 / 主色 / 体型硬规则校验通过');
    } catch (e) {
      if (e && e.name === 'AbortError') { toast('已停止 AI 生成'); return; }
      const why = (e && (e.message === '结构不符' || e instanceof SyntaxError))
        ? 'AI 返回格式不完整，已用本地规则引擎生成'
        : AI.friendly(e) + '，已用本地规则引擎生成';
      toast(why);
      generate(true);
    } finally {
      aiPlanBusy = false;
      if (btn) { btn.disabled = false; btn.innerHTML = oldHtml; }
    }
  }

  /* ---------- 事件绑定 ---------- */
  /* 移动端吸顶切换条：先看成品 / 改我的条件 */
  const qsBtns = $$('.quick-switch__btn');
  function setQuickActive(which) {
    qsBtns.forEach(b => b.classList.toggle('is-active', b.dataset.target === which));
  }
  qsBtns.forEach(btn => btn.addEventListener('click', () => {
    const target = btn.dataset.target === 'form' ? $('.col-form') : $('.col-result');
    setQuickActive(btn.dataset.target);
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  if ('IntersectionObserver' in window && qsBtns.length) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) setQuickActive(e.target.classList.contains('col-form') ? 'form' : 'result');
      });
    }, { rootMargin: '-64px 0px -55% 0px', threshold: 0 });
    io.observe($('.col-form'));
    io.observe($('.col-result'));
  }

  $('#btnGenerate').addEventListener('click', () => {
    generateByAI({ btn: $('#btnGenerate') });
  });
  $('#btnDemo').addEventListener('click', () => fillDemo());
  $('#btnReset').addEventListener('click', resetAll);
  /* 立即体验：预填示例并让 AI 直接给方案，先看结果再改自己的数据 */
  $('#btnTry').addEventListener('click', () => {
    fillDemo(true);
    const btn = $('#btnTry');
    generateByAI({ btn }).then(() => {
      const col = $('.col-result');
      if (col) col.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
  /* 分享：优先系统分享，降级为复制链接 */
  $('#btnShare').addEventListener('click', async () => {
    const url = location.href.split('#')[0];
    if (navigator.share) {
      try {
        await navigator.share({ title: '型录 FIT NOTE · 平价穿搭手册', text: '按预算、身材与季节排好的平价穿搭方案', url });
        return;
      } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    toast(await copyText(url) ? '页面链接已复制，可直接分享' : '复制失败');
  });
  $('#tabCards').addEventListener('click', () => switchView('cards'));
  $('#tabJson').addEventListener('click', () => switchView('json'));
  $('#btnRegenerate').addEventListener('click', () => {
    const btn = $('#btnRegenerate');
    if (AI.available()) {
      generateByAI({ btn, again: true });
    } else {
      state.variant += 1; generate(true); toast('换了一组单品组合');
    }
  });

  $('#btnCopyList').addEventListener('click', async () => {
    if (!state.plan) return;
    toast(await copyText(shoppingList(state.plan)) ? '购物清单已复制' : '复制失败');
  });
  $('#btnCopyJson').addEventListener('click', async () => {
    if (!state.plan) return;
    toast(await copyText(JSON.stringify(state.plan, null, 2)) ? 'JSON 已复制' : '复制失败，请切到 JSON 视图手动复制');
  });
  $('#btnCopyPrompt').addEventListener('click', async () => {
    toast(await copyText(ENGINE.SYSTEM_PROMPT) ? '搭配师指令已复制' : '复制失败');
  });
  $('#btnDownload').addEventListener('click', () => {
    if (!state.plan) return;
    const blob = new Blob([JSON.stringify(state.plan, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'fit-note-output.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('已下载 fit-note-output.json');
  });

  /* ---------- 试穿大图灯箱 ---------- */
  let lastLookTrigger = null;
  function openLook(btn) {
    const box = $('#lookLightbox');
    const set = btn.closest('.set');
    const img = btn.querySelector('img');
    if (!box || !img) return;
    lastLookTrigger = btn;
    const title = set ? ($$('.set__name', set)[0] || {}).textContent || '搭配方案' : '搭配方案';
    $('#lookImg').src = img.src;
    $('#lookImg').alt = title + ' 模特试穿效果图';
    $('#lookTitle').textContent = title;
    const budgetEl = set ? $$('.set__budget', set)[0] : null;
    $('#lookMeta').textContent = budgetEl ? budgetEl.textContent.replace(/\s+/g, ' ').trim() : '';
    const note = $('#lookNote');
    if (note) note.textContent = btn.dataset.lookReal === '1'
      ? '模特身穿本套同款搭配 · 具体版型与颜色以商品页为准'
      : '该组合暂无同款试穿图 · 当前显示体型比例参考';
    $('#lookItems').innerHTML = set ? $$('.item', set).map(it => {
      const n = $$('.item__name', it)[0], s = $$('.item__suggest', it)[0], p = $$('.item__price', it)[0];
      return '<li><b>' + esc(n ? n.textContent : '') + '</b>' +
        '<span>' + esc(s ? s.textContent : '') + '</span>' +
        '<em>' + esc(p ? p.textContent : '') + '</em></li>';
    }).join('') : '';
    box.hidden = false;
    document.body.style.overflow = 'hidden';
    const closeBtn = $$('.lightbox__close', box)[0];
    if (closeBtn) closeBtn.focus();
  }
  function closeLook() {
    const box = $('#lookLightbox');
    if (!box || box.hidden) return;
    box.hidden = true;
    document.body.style.overflow = '';
    if (lastLookTrigger) lastLookTrigger.focus();
  }
  $('#viewCards').addEventListener('click', e => {
    const btn = e.target.closest('.set__model');
    if (btn) openLook(btn);
  });
  $$('[data-close-look]').forEach(el => el.addEventListener('click', closeLook));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeLook(); });

  /* 表单回车触发生成 */
  $('#form').addEventListener('submit', (e) => { e.preventDefault(); $('#btnGenerate').click(); });
  $$('input').forEach(el => el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('#btnGenerate').click(); }
  }));

  /* 初始：补齐 aria-pressed、体型模特预览与 AI 问答 */
  $$('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.classList.contains('is-on'))));
  updateModelPreview();
  QA.init();

  /* 首屏成品：静默预填示例 + 走本地规则引擎渲染一套真实方案。
     不调用大模型、不弹提示、不自动滚动；空状态从此不再出现。 */
  state.booting = true;
  fillDemo(true);
  generate(true);
  state.booting = false;
  showDemoBadge(true);

  /* 开场入场序列：由 <head> 内联脚本在 load 后加 .intro-ready 触发，
     具体动画全部在 styles.css 的 NO.003 段落，用纯 CSS keyframes 实现；
     脚本异常 / 弱设备 / 减少动效时自动降级为静态全显，整栏不会不可见。 */
})();
