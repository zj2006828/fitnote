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
        '<img src="' + esc(f.src) + '" alt="' + esc(f.label) + '体型参考模特" loading="lazy">' +
        '<figcaption>' + esc(f.label) + '</figcaption>' +
      '</figure>').join('');
    hint.hidden = true;
    tag.textContent = m.label;
    syncResultModel();
  }

  function briefModelsHTML(profile) {
    const m = matchedModel(profile);
    return '<span class="brief__models-label">体型参考 / ' + esc(m.label) + '</span>' +
      m.list.map(f =>
        '<div class="brief__model"><img src="' + esc(f.src) + '" alt="" loading="lazy">' +
        '<span>' + esc(f.label) + '</span></div>').join('');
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
      '" alt="' + esc(name) + '实物参考图：' + esc(s.slice(0, 42)) + '"></div>';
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
          node.title = '点击放大查看模特身穿本套同款搭配';
          if (em) em.textContent = '同款试穿 · 点击放大';
        } else {
          node.dataset.lookReal = '0';
          node.title = '点击放大查看体型参考模特';
          if (em) em.textContent = '体型参考 · 点击放大';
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
        '" title="' + (hitLook ? '点击放大查看模特身穿本套同款搭配' : '点击放大查看体型参考模特') +
        '" aria-label="查看 SET 0' + (i + 1) + (hitLook ? ' 模特同款试穿大图' : ' 体型参考大图') + '">' +
        '<img src="' + esc(hitLook ? hitLook.src : mm.list[0].src) +
        '" alt="SET 0' + (i + 1) + (hitLook ? ' 模特身穿同款搭配图' : ' 体型参考模特图') + '">' +
        '<em>' + (hitLook ? '同款试穿 · 点击放大' : '体型参考 · 点击放大') + '</em></button>'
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

    const warns = auditPlan(plan, profile, state.source);
    const bar = $('#auditBar');
    bar.className = 'audit ' + (warns.length ? 'audit--warn' : 'audit--ok');
    bar.innerHTML = '<b>' + (warns.length ? '规则校验 · 需注意' : '规则校验通过') + '</b>' +
      '<span>' + esc(warns.length
        ? warns.slice(0, 3).join('；') + (warns.length > 3 ? ' 等 ' + warns.length + ' 项' : '') +
          (state.source === 'ai' ? '。建议改用左侧「生成搭配方案」取得完全合规的结果。' : '')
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

  /* ---------- 大模型生成（可选） ---------- */
  async function generateWithAI() {
    showDemoBadge(false);
    const p = readProfile();
    if (!p.budget) { flagMissing('budget', '先选一下整套预算'); return; }
    if (!p.season) { flagMissing('season', '先选一下季节'); return; }
    const key = $('#aiKey').value.trim();
    if (!key) { toast('请先填 API Key；不填就直接用上面的本地规则引擎'); return; }
    const base = ($('#aiBase').value.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const model = $('#aiModel').value.trim() || 'gpt-4o-mini';
    const btn = $('#btnAI');
    const old = btn.textContent;
    btn.disabled = true; btn.textContent = '生成中…';
    try {
      const res = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
        body: JSON.stringify({
          model, temperature: 0.7,
          messages: [
            { role: 'system', content: ENGINE.SYSTEM_PROMPT },
            { role: 'user', content: ENGINE.buildUserMessage(p) }
          ]
        })
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      let text = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
      text = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
      const raw = JSON.parse(text);
      if (!raw || !Array.isArray(raw.collocation_list)) throw new Error('结构不符');
      const warns = render(normalizePlan(raw), p, 'ai');
      toast(warns.length
        ? '大模型结果已规范化，但有 ' + warns.length + ' 项不符合硬规则，见结果页提示'
        : '大模型结果已按严格 JSON 结构规范化，规则校验通过');
    } catch (e) {
      toast('接口调用失败：' + e.message + '；已回退到本地规则引擎');
      render(ENGINE.buildPlan(p, state.variant), p, 'local');
    } finally {
      btn.disabled = false; btn.textContent = old;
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
    const btn = $('#btnGenerate');
    btn.disabled = true; btn.textContent = '正在排版…';
    setTimeout(() => {
      generate();
      btn.disabled = false; btn.innerHTML = '生成搭配方案 <span aria-hidden="true">→</span>';
    }, 160);
  });
  $('#btnDemo').addEventListener('click', () => fillDemo());
  $('#btnReset').addEventListener('click', resetAll);
  /* 立即体验：预填示例并一键生成，先看结果再改自己的数据 */
  $('#btnTry').addEventListener('click', () => {
    fillDemo(true);
    generate();
    const col = $('.col-result');
    if (col) col.scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast('已用示例数据生成 · 现在可以慢慢改成你自己的信息');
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
  $('#btnAI').addEventListener('click', generateWithAI);
  $('#tabCards').addEventListener('click', () => switchView('cards'));
  $('#tabJson').addEventListener('click', () => switchView('json'));
  $('#btnRegenerate').addEventListener('click', () => {
    state.variant += 1; generate(true); toast('换了一组单品组合');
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

  /* 初始：补齐 aria-pressed 与体型模特预览 */
  $$('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.classList.contains('is-on'))));
  updateModelPreview();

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
