(() => {
  'use strict';

  const DONE_KEY = 'ymesIpad.done.v1';
  const $ = (s) => document.querySelector(s);

  let data = null;
  let mode = 'battery'; // 'battery' | 'usage'
  let doneMap = loadJson(DONE_KEY, {});

  const params = new URLSearchParams(location.search);
  const activeCart = (params.get('cart') || '').trim();

  function loadJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  }
  function saveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function ago(iso) {
    if (!iso) return '很久';
    const mins = Math.max(0, (Date.now() - Date.parse(iso)) / 60000);
    if (mins < 1) return '剛剛';
    if (mins < 60) return `${Math.round(mins)} 分鐘前`;
    const hours = mins / 60;
    if (hours < 24) return `${Math.round(hours)} 小時前`;
    const days = Math.round(hours / 24);
    if (days < 60) return `${days} 天前`;
    const months = Math.round(days / 30);
    return months < 12 ? `${months} 個月前` : `${Math.round(months / 12)} 年多前`;
  }

  function when(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('zh-TW', {
      month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
    });
  }

  function isStale(d) {
    return (d.flags || []).includes('stale');
  }
  function isAc2(d) {
    return Boolean(d.ac2Expired || (d.flags || []).includes('ac2'));
  }
  function isProblem(d) {
    if (isStale(d) || d.kind === 'teacher') return false;
    return (d.flags || []).some((f) => ['critical', 'low', 'night', 'persist'].includes(f));
  }
  function doneKey(d) {
    return `${d.id}@${d.reportedAt || ''}`;
  }
  function isDone(d) {
    return Boolean(doneMap[doneKey(d)]);
  }

  function slotState(d) {
    if (isAc2(d)) return { cls: 'ac2', label: 'AC2' };
    if (isStale(d)) return { cls: 'stale', label: ago(d.reportedAt) };
    if (d.battery == null) return { cls: 'stale', label: '—' };
    const th = data.thresholds || { low: 50, critical: 20 };
    if (d.battery < th.critical) return { cls: 'crit', label: `${d.battery}` };
    if (d.battery < th.low) return { cls: 'low', label: `${d.battery}` };
    return { cls: 'ok', label: `${d.battery}` };
  }

  function donutSvg(size, stroke, segments, centerTop, centerSub) {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const total = segments.reduce((acc, s) => acc + Math.max(0, s.value), 0) || 1;
    let offset = 0;
    const circles = segments.map((s) => {
      const len = (Math.max(0, s.value) / total) * c;
      const circle = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none"
        stroke="${s.color}" stroke-width="${stroke}" stroke-dasharray="${len.toFixed(1)} ${c.toFixed(1)}"
        stroke-dashoffset="${(-offset).toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>`;
      offset += len;
      return circle;
    }).join('');
    return `<div class="donut-wrap" style="width:${size}px;height:${size}px">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--line)" stroke-width="${stroke}"/>
        ${circles}
      </svg>
      <div class="donut-center">
        <strong>${esc(centerTop)}</strong>
        ${centerSub ? `<span>${esc(centerSub)}</span>` : ''}
      </div>
    </div>`;
  }

  function calcUsageRate(list) {
    if (!list.length) return 0;
    const active = list.filter((d) => !isStale(d) && d.battery != null).length;
    return Math.round((active / list.length) * 100);
  }

  function getCartsOrdered() {
    const labels = (data.carts || []).filter((x) => x !== (data.otherLabel || '其他'));
    const seen = new Set();
    const out = [];
    for (const lbl of labels) {
      if (!seen.has(lbl)) {
        seen.add(lbl);
        out.push(lbl);
      }
    }
    const otherLabel = data.otherLabel || '其他';
    if (data.devices.some((d) => d.cartLabel === otherLabel)) {
      out.push(otherLabel);
    }
    return out;
  }

  function renderOverview() {
    const school = data.school || {};
    const titleText = school.shortName ? `${school.shortName} iPad 狀態檢視` : '校內 iPad 狀態檢視';
    document.title = titleText;
    $('#topLeft').innerHTML = '';
    $('#qrBtn').hidden = true;

    const devs = data.devices || [];
    const total = devs.length;
    const needList = devs.filter(isProblem);
    const staleList = devs.filter(isStale);
    const ac2List = staleList.filter(isAc2);
    const okList = devs.filter((d) => !isStale(d) && !isProblem(d));
    const usageRate = calcUsageRate(devs);

    const cartNames = getCartsOrdered();
    const problemCarts = [...new Set(needList.map((d) => d.cartLabel))];
    const ac2Carts = [...new Set(ac2List.map((d) => d.cartLabel))];

    const cartCardsHtml = cartNames.map((cartName) => {
      const list = devs.filter((d) => d.cartLabel === cartName);
      const cNeed = list.filter(isProblem).length;
      const cStale = list.filter(isStale).length;
      const cAc2 = list.filter((d) => isStale(d) && isAc2(d)).length;
      const cOk = Math.max(0, list.length - cNeed - cStale);
      const cUsage = calcUsageRate(list);

      let statusText = '正常';
      let statusColor = 'var(--ok)';
      let subText = cAc2 ? `${cAc2} 台要 AC2` : (cStale ? `${cStale} 台沒回報` : '');
      let cardClass = 'cart-card';

      if (mode === 'usage') {
        statusText = `使用率 ${cUsage}%`;
        statusColor = cUsage >= 70 ? 'var(--ok)' : 'var(--low)';
        subText = `${list.length - cStale}/${list.length} 台有回報`;
      } else if (cNeed > 0) {
        statusText = `${cNeed} 台要處理`;
        statusColor = 'var(--crit)';
        cardClass += ' alert-crit';
      } else if (cStale === list.length && list.length > 0) {
        statusText = cAc2 === list.length ? '返廠重置 AC2' : '整車沒回報';
        statusColor = cAc2 ? 'var(--ac2)' : 'var(--stale)';
        if (cAc2) cardClass += ' alert-ac2';
      } else if (cStale > list.length / 2) {
        statusText = '大多沒回報';
        statusColor = 'var(--stale)';
      } else if (cAc2 > 0) {
        statusText = '返廠重置 AC2';
        statusColor = 'var(--ac2)';
        cardClass += ' alert-ac2';
      }

      const letter = cartName.replace(/車$/, '');
      const ringSvg = donutSvg(
        64, 6,
        mode === 'usage'
          ? [{ value: cUsage, color: statusColor }, { value: 100 - cUsage, color: 'var(--line)' }]
          : [
              { value: cOk, color: 'var(--ok)' },
              { value: cNeed, color: 'var(--crit)' },
              { value: cAc2, color: 'var(--ac2)' },
              { value: Math.max(0, cStale - cAc2), color: 'var(--stale)' }
            ],
        letter, ''
      ).replace('class="donut-wrap"', 'class="cart-ring-wrap"').replace('class="donut-center"', 'class="cart-letter"');

      const href = `?cart=${encodeURIComponent(cartName)}`;
      return `<button class="${cardClass}" type="button" data-go-cart="${esc(href)}">
        ${ringSvg}
        <div class="cart-status" style="color:${statusColor}">${esc(statusText)}</div>
        ${subText ? `<div class="cart-sub">${esc(subText)}</div>` : ''}
      </button>`;
    }).join('');

    $('#app').innerHTML = `
      <div class="hero">
        <div class="app-badge">i</div>
        <div>
          <h1>${esc(titleText)}</h1>
          <p>資料時間 ${esc(when(data.generatedAt))}（${esc(ago(data.generatedAt))}）・每 30 分鐘抓一次，電量以每台 iPad 最後回報為準</p>
        </div>
      </div>

      <div class="seg-switch" role="tablist">
        <button class="seg-btn ${mode === 'battery' ? 'active' : ''}" type="button" data-mode="battery">⚡ 電量</button>
        <button class="seg-btn ${mode === 'usage' ? 'active' : ''}" type="button" data-mode="usage">📊 使用率 ${usageRate}%</button>
      </div>

      <section class="panel">
        <h2 class="panel-title">${mode === 'battery' ? '全校電量' : '全校使用率'}</h2>
        <div class="summary-row">
          ${donutSvg(
            116, 12,
            [
              { value: okList.length, color: 'var(--ok)' },
              { value: needList.length, color: 'var(--crit)' },
              { value: ac2List.length, color: 'var(--ac2)' },
              { value: Math.max(0, staleList.length - ac2List.length), color: 'var(--stale)' }
            ],
            mode === 'battery' ? String(total) : `${usageRate}%`,
            mode === 'battery' ? '台' : '活躍率'
          )}
          <div class="stat-list">
            <div class="stat-line">
              <span class="stat-name"><i class="dot" style="background:var(--crit)"></i>要處理</span>
              <span class="stat-val">${needList.length}</span>
            </div>
            <div>
              <div class="stat-line">
                <span class="stat-name"><i class="dot" style="background:var(--stale)"></i>沒回報</span>
                <span class="stat-val">${staleList.length}</span>
              </div>
              <div class="stat-sub">
                <span><i class="dot" style="background:var(--ac2);width:7px;height:7px"></i> AC2 ${ac2List.length}</span>
              </div>
            </div>
            <div class="stat-line">
              <span class="stat-name"><i class="dot" style="background:var(--ok)"></i>正常</span>
              <span class="stat-val">${okList.length}</span>
            </div>
          </div>
        </div>

        <div class="notes-box">
          ${problemCarts.length ? `<div><b style="color:var(--crit)">要處理：</b>${esc(problemCarts.join('、'))}</div>` : ''}
          ${ac2List.length ? `<div><b style="color:var(--ac2)">請返廠重置 AC2：</b>${ac2List.length} 台（${esc(ac2Carts.join('、') || '未分車')}），管理描述檔已過期</div>` : ''}
        </div>
      </section>

      <h2 class="section-title">各充電車</h2>
      <div class="cart-grid">${cartCardsHtml}</div>

      <div class="action-stack">
        <button id="printSheetBtn" class="action-card" type="button">
          <span style="font-size:20px">🖨️</span>
          <div><strong>列印巡車單</strong><span>每車一張：說明給老師看、單子留給老師、iPad 帶回資訊組</span></div>
        </button>
        <button id="copyListBtn" class="action-card" type="button">
          <span style="font-size:20px">📋</span>
          <div><strong>複製要處理清單</strong><span>可以貼到 LINE；打勾已檢查的不列</span></div>
        </button>
      </div>
    `;
  }

  function renderCartDetail() {
    const devs = (data.devices || []).filter((d) => d.cartLabel === activeCart);
    const titleText = `${activeCart} iPad 電量`;
    document.title = `${titleText}｜${(data.school && data.school.shortName) || '校內 iPad 狀態檢視'}`;

    $('#topLeft').innerHTML = `<button class="back-btn" type="button" data-go-cart="?">‹ 充電車</button>`;
    $('#qrBtn').hidden = false;

    const needList = devs.filter(isProblem);
    const staleList = devs.filter(isStale);
    const ac2List = staleList.filter(isAc2);
    const okList = devs.filter((d) => !isStale(d) && !isProblem(d));
    const usageRate = calcUsageRate(devs);

    const bySlot = new Map();
    for (const d of devs) {
      if (d.slot != null) bySlot.set(Number(d.slot), d);
    }
    const maxSlot = Math.max(32, ...bySlot.keys());
    const upperEnd = Math.min(16, maxSlot);

    function renderSlotRange(from, to) {
      const cells = [];
      for (let s = from; s <= to; s++) {
        const d = bySlot.get(s);
        if (!d) {
          cells.push(`<div class="slot-cell"><span class="num">${String(s).padStart(2, '0')}</span><span class="val" style="color:var(--muted)">空</span></div>`);
          continue;
        }
        const st = slotState(d);
        const flagCls = isProblem(d) ? 'flag' : '';
        cells.push(`<button class="slot-cell ${st.cls} ${flagCls}" type="button" data-dev-id="${esc(d.id)}" title="${esc(d.name)}">
          <span class="num">${String(s).padStart(2, '0')}</span>
          <span class="val">${esc(st.label)}</span>
        </button>`);
      }
      return `<div class="slots-row">${cells.join('')}</div>`;
    }

    const todoHtml = needList.length ? needList.map((d) => {
      const checked = isDone(d);
      const tags = (d.flags || []).filter((f) => ['critical', 'low', 'night', 'persist'].includes(f));
      const tagMap = {
        critical: ['電量危險', 'var(--crit)'],
        low: ['電量偏低', 'var(--low)'],
        night: ['半夜沒充飽', 'var(--night)'],
        persist: ['連續低電量', 'var(--crit)']
      };
      return `<div class="todo-item">
        <div class="todo-main" data-dev-id="${esc(d.id)}">
          <div class="todo-head">
            <span class="slot-big">${d.slot != null ? String(d.slot).padStart(2, '0') : '—'} <small>號</small></span>
            <span class="pct-val">${d.battery != null ? `${d.battery}%` : '—'}</span>
            ${tags.map((t) => `<span class="badge" style="background:${tagMap[t][1]}">${tagMap[t][0]}</span>`).join('')}
          </div>
          <div class="todo-desc">${esc(d.name)}・${esc(ago(d.reportedAt))}回報</div>
        </div>
        <label class="check-circle">
          <input type="checkbox" data-done-id="${esc(d.id)}" ${checked ? 'checked' : ''}>
          <span>已檢查</span>
        </label>
      </div>`;
    }).join('') : `<p class="muted" style="margin:0">這台車目前沒有需要處理的平板 👍</p>`;

    const staleCards = staleList.map((d) => `<button class="stale-cell" type="button" data-dev-id="${esc(d.id)}">
      <b>${d.slot != null ? String(d.slot).padStart(2, '0') : esc(d.name)}</b>
      <span>${isAc2(d) ? 'AC2' : esc(ago(d.reportedAt))}</span>
    </button>`).join('');

    const badgeLetter = activeCart.replace(/車$/, '') || '車';

    $('#app').innerHTML = `
      <div class="hero">
        <div class="app-badge cart-badge">${esc(badgeLetter)}</div>
        <div>
          <h1>${esc(titleText)}</h1>
          <p>資料時間 ${esc(when(data.generatedAt))}（${esc(ago(data.generatedAt))}）・每 30 分鐘抓一次，電量以每台 iPad 最後回報為準</p>
        </div>
      </div>

      <div class="seg-switch" role="tablist">
        <button class="seg-btn ${mode === 'battery' ? 'active' : ''}" type="button" data-mode="battery">⚡ 電量</button>
        <button class="seg-btn ${mode === 'usage' ? 'active' : ''}" type="button" data-mode="usage">📊 使用率 ${usageRate}%</button>
      </div>

      <section class="panel">
        <h2 class="panel-title">${esc(activeCart)}電量</h2>
        <div class="summary-row">
          ${donutSvg(
            116, 12,
            [
              { value: okList.length, color: 'var(--ok)' },
              { value: needList.length, color: 'var(--crit)' },
              { value: ac2List.length, color: 'var(--ac2)' },
              { value: Math.max(0, staleList.length - ac2List.length), color: 'var(--stale)' }
            ],
            String(devs.length),
            '台'
          )}
          <div class="stat-list">
            <div class="stat-line"><span class="stat-name"><i class="dot" style="background:var(--crit)"></i>要處理</span><span class="stat-val">${needList.length}</span></div>
            <div>
              <div class="stat-line"><span class="stat-name"><i class="dot" style="background:var(--stale)"></i>沒回報</span><span class="stat-val">${staleList.length}</span></div>
              <div class="stat-sub"><span><i class="dot" style="background:var(--ac2);width:7px;height:7px"></i> AC2 ${ac2List.length}</span></div>
            </div>
            <div class="stat-line"><span class="stat-name"><i class="dot" style="background:var(--ok)"></i>正常</span><span class="stat-val">${okList.length}</span></div>
          </div>
        </div>
      </section>

      <section class="panel">
        <h2 class="panel-title">要處理的平板</h2>
        ${todoHtml}
      </section>

      <div class="action-stack">
        <button id="printSheetBtn" class="action-card" type="button">
          <span style="font-size:20px">🖨️</span>
          <div><strong>列印巡車單</strong><span>每車一張：說明給老師看、單子留給老師、iPad 帶回資訊組</span></div>
        </button>
        <button id="copyListBtn" class="action-card" type="button">
          <span style="font-size:20px">📋</span>
          <div><strong>複製要處理清單</strong><span>可以貼到 LINE；打勾已檢查的不列</span></div>
        </button>
      </div>

      <section class="panel">
        <h2 class="panel-title">充電車格子（照實體排）</h2>
        <div class="shelf-label">上層 1–${upperEnd} 號</div>
        ${renderSlotRange(1, upperEnd)}
        ${maxSlot > 16 ? `<div class="shelf-label">下層 17–${maxSlot} 號</div>${renderSlotRange(17, maxSlot)}` : ''}
        <div class="legend-row">
          <span class="lg-item"><i class="lg-box" style="background:rgba(36,161,72,0.2)"></i>50% 以上</span>
          <span class="lg-item"><i class="lg-box" style="background:rgba(230,138,0,0.25)"></i>低於 50%</span>
          <span class="lg-item"><i class="lg-box" style="background:rgba(217,45,32,0.25)"></i>低於 20%</span>
          <span class="lg-item"><i class="lg-box"></i>3 天以上沒回報</span>
          <span class="lg-item"><i class="lg-box" style="border-color:var(--ac2);background:rgba(147,51,234,0.15)"></i>AC2：管理描述檔過期，請返廠重置 AC2</span>
        </div>
      </section>

      <section class="panel">
        <h2 class="panel-title">3 天以上沒回報（${staleList.length} 台）</h2>
        ${staleList.length ? `<div class="stale-grid">${staleCards}</div>` : '<p class="muted" style="margin:0">沒有超過 3 天沒回報的平板。</p>'}
      </section>

      <div class="bottom-nav">
        <button class="outline-btn" type="button" data-go-cart="?">‹ 看其他充電車</button>
      </div>
    `;
  }

  function openDeviceModal(id) {
    const d = (data.devices || []).find((x) => String(x.id) === String(id));
    if (!d) return;
    $('#detailContent').innerHTML = `
      <h3 style="margin-top:0">${esc(d.name)}</h3>
      <p><b>所屬分組：</b>${esc(d.cartLabel)}（${esc(d.kind)}）${d.slot != null ? `・<b>格號：</b>${d.slot} 號` : ''}</p>
      <p><b>目前電量：</b>${d.battery != null ? `${d.battery}%` : '未知'}・<b>最後回報：</b>${esc(when(d.reportedAt))}（${esc(ago(d.reportedAt))}）</p>
      <p><b>機型：</b>${esc(d.model || '—')}</p>
      <p class="muted"><b>狀態標記：</b>${esc((d.flags || []).join('、') || '正常')}</p>
    `;
    $('#detailDialog').showModal();
  }

  function buildPrintSheet() {
    if (!data) return;
    const scopeDevs = activeCart
      ? (data.devices || []).filter((d) => d.cartLabel === activeCart)
      : (data.devices || []);
    const todo = scopeDevs.filter(isProblem);
    const rows = todo.map((d) => `<tr>
      <td>${esc(d.cartLabel)} ${d.slot ?? '—'} 號</td>
      <td>${d.battery != null ? `${d.battery}%` : '—'}</td>
      <td>${esc(d.name)}</td>
      <td>${esc((d.flags || []).join('、'))}</td>
    </tr>`).join('');
    $('#printSheet').innerHTML = `
      <h2>${esc(activeCart || '全校')} iPad 巡車單</h2>
      <p>資料時間：${esc(when(data.generatedAt))}・待處理：${todo.length} 台</p>
      <table class="ps-table">
        <thead><tr><th>車／格號</th><th>電量</th><th>裝置名稱</th><th>標記</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="4">目前沒有需要處理的平板</td></tr>'}</tbody>
      </table>
    `;
  }

  function render() {
    if (!data) return;
    if (activeCart) renderCartDetail();
    else renderOverview();
  }

  document.addEventListener('click', (e) => {
    const goCart = e.target.closest('[data-go-cart]');
    if (goCart) {
      const target = goCart.dataset.goCart;
      location.href = target === '?' ? location.pathname : `${location.pathname}${target}`;
      return;
    }
    const modeBtn = e.target.closest('[data-mode]');
    if (modeBtn) {
      mode = modeBtn.dataset.mode;
      render();
      return;
    }
    const devBtn = e.target.closest('[data-dev-id]');
    if (devBtn && !e.target.closest('[data-done-id]')) {
      openDeviceModal(devBtn.dataset.devId);
      return;
    }
    if (e.target.closest('#printSheetBtn')) {
      buildPrintSheet();
      window.print();
      return;
    }
    if (e.target.closest('#copyListBtn')) {
      const scopeDevs = activeCart
        ? (data.devices || []).filter((d) => d.cartLabel === activeCart)
        : (data.devices || []);
      const items = scopeDevs.filter((d) => isProblem(d) && !isDone(d));
      const text = items.length
        ? [`${activeCart || '全校'} iPad 待處理清單（${when(data.generatedAt)}）`,
           ...items.map((d) => `・${d.cartLabel} ${d.slot ?? '—'} 號（${d.name}）：${d.battery ?? '—'}%`)]
            .join('\n')
        : '目前沒有需要處理的平板';
      navigator.clipboard?.writeText(text).then(
        () => toast(`已複製 ${items.length} 台清單`),
        () => toast('無法自動複製，請手動選取')
      );
    }
  });

  document.addEventListener('change', (e) => {
    const cb = e.target.closest('[data-done-id]');
    if (!cb || !data) return;
    const d = (data.devices || []).find((x) => String(x.id) === String(cb.dataset.doneId));
    if (!d) return;
    if (cb.checked) doneMap[doneKey(d)] = Date.now();
    else delete doneMap[doneKey(d)];
    saveJson(DONE_KEY, doneMap);
  });

  $('#themeBtn').addEventListener('click', () => {
    const nextDark = document.documentElement.dataset.theme !== 'dark';
    document.documentElement.dataset.theme = nextDark ? 'dark' : '';
    try { localStorage.setItem('ipadCartsTheme', nextDark ? 'dark' : 'light'); } catch {}
  });

  $('#qrBtn').addEventListener('click', () => {
    const url = location.href;
    $('#qrTitle').textContent = `${activeCart} 專屬網址`;
    $('#qrUrl').textContent = url;
    $('#qrBox').innerHTML = `<img alt="QR Code" width="180" height="180" src="https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(url)}">`;
    $('#qrDialog').showModal();
  });

  $('#closeDetail').addEventListener('click', () => $('#detailDialog').close());
  $('#closeQr').addEventListener('click', () => $('#qrDialog').close());

  (async function init() {
    try {
      const res = await fetch(`./data.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(res.status);
      data = await res.json();
      render();
    } catch {
      $('#app').innerHTML = '<p class="loading-msg">無法讀取 data.json，請確認 GitHub Actions 是否已成功產出資料。</p>';
    }
  })();
})();
