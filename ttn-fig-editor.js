(function initTTNFigEditor() {
  if (window.__TTN_FE_READY__) return;
  window.__TTN_FE_READY__ = true;

  const style = document.createElement('style');
  style.id = 'ttn-fe-style';
  style.textContent = `
    .paper .fig-editor, .doc .fig-editor, #fig-editor, #figEditor, .fig-editor, .fig-editor-panel, .editor-bar, [id*="fig-editor"], [id*="figEditor"], [class*="fig-editor"] {
      display: none !important;
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    body.ttn-fe-editing .figure-box { cursor: crosshair !important; position: relative; }
    @media print {
      #ttn-fe-panel, #ttn-fe-pop, .ttn-fe-ui-only { display: none !important; }
    }
  `;
  document.head.appendChild(style);

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const COLORS = ['#111827', '#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed'];
  const POINT_POOL = 'MNEFIKHQDGJKLORSTUVWXYZABC'.split('');
  const VEC_MARK = '⃗';
  const VEC_PRESETS = ['F⃗', 'B⃗', 'E⃗', 'v⃗', 'a⃗', 'P⃗', 'N⃗', 'T⃗'];
  const MATH_SYMS = ['⃗', '°', 'α', 'β', 'γ', 'φ', 'π', '√', '⊥', '∥', '△', '∠', '→', 'a', 'a√2', 'a√3', 'R', 'r', 'h'];

  const state = {
    editing: false,
    activeId: null,
    tool: 'select',
    dash: false,
    arrow: false,
    color: '#111827',
    width: 1.8,
    tickKind: 1,
    angleArcs: 1,
    shapePreset: 'square',
    pendingPts: [],
    selectedItems: [],
    undoMap: new Map(),
    redoMap: new Map(),
    origNodes: new Map(),
    zoomMap: new Map()
  };

  const svgEl = (tag, attrs) => {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach(k => el.setAttribute(k, String(attrs[k])));
    return el;
  };
  const hEl = (tag, css, txt) => {
    const el = document.createElement(tag);
    if (css) el.style.cssText = css;
    if (txt !== undefined) el.textContent = txt;
    return el;
  };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const uid = () => 'fe_' + Math.random().toString(36).slice(2, 9);

  function wrapVectorTextElement(tx, rawStr) {
    if (!tx || !tx.parentNode || !rawStr.includes(VEC_MARK)) return tx;
    const x = parseFloat(tx.getAttribute('x')) || 0;
    const y = parseFloat(tx.getAttribute('y')) || 0;
    const color = tx.getAttribute('fill') || '#111827';
    const fSize = parseFloat(tx.getAttribute('font-size')) || 15.5;
    const anchor = tx.getAttribute('text-anchor') || '';

    const parts = rawStr.split(VEC_MARK);
    const basePart = parts[0] || 'v';
    const cleanText = parts.join('');

    tx.textContent = cleanText;
    tx.setAttribute('font-style', 'italic');
    tx.setAttribute('font-weight', 'bold');

    const g = svgEl('g', {
      id: uid(),
      'data-fe-type': 'text',
      'data-vec-text': rawStr,
      'data-x': x,
      'data-y': y
    });
    tx.parentNode.insertBefore(g, tx);
    g.appendChild(tx);

    const arrowW = Math.max(9.5, Math.min(26, basePart.length * fSize * 0.56));
    let ax1 = x + 0.5;
    if (anchor === 'middle') ax1 = x - arrowW * 0.5;
    else if (anchor === 'end') ax1 = x - arrowW;
    const ax2 = ax1 + arrowW;
    const ay = y - fSize * 0.84;

    const d = 'M ' + ax1.toFixed(1) + ' ' + ay.toFixed(1) +
              ' L ' + ax2.toFixed(1) + ' ' + ay.toFixed(1) +
              ' M ' + (ax2 - 2.8).toFixed(1) + ' ' + (ay - 2.1).toFixed(1) +
              ' L ' + ax2.toFixed(1) + ' ' + ay.toFixed(1) +
              ' L ' + (ax2 - 2.8).toFixed(1) + ' ' + (ay + 2.1).toFixed(1);
    g.appendChild(svgEl('path', {
      d,
      fill: 'none',
      stroke: color,
      'stroke-width': Math.max(1.25, fSize * 0.085).toFixed(2),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'data-fe-vec-arrow': '1'
    }));
    return g;
  }

  function upgradeVectorTextsInSVG(svg) {
    if (!svg) return;
    Array.from(svg.querySelectorAll('text')).forEach(tx => {
      if (tx.closest('.ttn-fe-ui-only') || tx.closest('g[data-fe-type="text"]')) return;
      const raw = (tx.textContent || '').trim();
      if (raw.includes(VEC_MARK)) {
        wrapVectorTextElement(tx, raw);
      }
    });
  }

  function upgradeAllFigures() {
    document.querySelectorAll('.figure-box svg').forEach(upgradeVectorTextsInSVG);
  }

  function hideLegacyEditor() {
    document.querySelectorAll('div, section, aside').forEach(el => {
      if (el.id === 'ttn-fe-panel' || el.id === 'ttn-fe-pop' || el.contains(panel)) return;
      if (el.closest && el.closest('#ttn-fe-panel')) return;
      const txt = el.textContent || '';
      if (txt.includes('Chỉnh sửa & Vẽ hình') && txt.includes('Lưu HTML') && el.offsetHeight < 340) {
        el.style.setProperty('display', 'none', 'important');
        el.style.setProperty('visibility', 'hidden', 'important');
        el.style.setProperty('pointer-events', 'none', 'important');
      }
    });
  }

  const panel = hEl('div', [
    'position:fixed !important',
    'bottom:16px !important',
    'right:16px !important',
    'left:auto !important',
    'top:auto !important',
    'width:326px !important',
    'max-width:94vw !important',
    'z-index:9999 !important',
    'background:#ffffff !important',
    'border:1px solid #cbd5e1 !important',
    'border-radius:10px !important',
    'box-shadow:0 10px 30px rgba(15,23,42,0.20) !important',
    'padding:9px 10px !important',
    'display:none !important',
    'flex-direction:column !important',
    'gap:6px !important',
    'font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif !important',
    'font-size:12px !important',
    'line-height:1.35 !important',
    'color:#1e293b !important',
    'text-align:left !important',
    'user-select:none !important',
    'box-sizing:border-box !important',
    'margin:0 !important'
  ].join(';'));
  panel.id = 'ttn-fe-panel';
  panel.setAttribute('data-html2canvas-ignore', 'true');

  function setPanelVisible(vis) {
    if (panel.parentNode !== document.body && document.body) {
      document.body.appendChild(panel);
    }
    panel.style.setProperty('display', vis ? 'flex' : 'none', 'important');
    if (vis) hideLegacyEditor();
  }

  const head = hEl('div', 'display:flex !important;align-items:center !important;justify-content:space-between !important;font-weight:700 !important;font-size:13px !important;color:#0f172a !important;padding-bottom:4px !important;border-bottom:1px solid #e2e8f0 !important;cursor:move !important;');
  const titleSpan = hEl('span', 'font-weight:700 !important;color:#0f172a !important;', '✏️ Chỉnh sửa & Vẽ hình');
  const closeBtn = hEl('button', 'width:22px !important;height:22px !important;border-radius:5px !important;border:1px solid #cbd5e1 !important;background:#f8fafc !important;color:#334155 !important;font-weight:700 !important;font-size:14px !important;cursor:pointer !important;display:inline-flex !important;align-items:center !important;justify-content:center !important;padding:0 !important;line-height:1 !important;', '×');
  closeBtn.type = 'button';
  closeBtn.title = 'Đóng bảng chỉnh hình (Esc)';
  closeBtn.addEventListener('click', () => setEditingMode(false));
  head.append(titleSpan, closeBtn);

  let panelDrag = null;
  head.addEventListener('pointerdown', e => {
    if (e.target === closeBtn) return;
    const r = panel.getBoundingClientRect();
    panelDrag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', e => {
    if (!panelDrag) return;
    const nx = Math.max(8, Math.min(window.innerWidth - panel.offsetWidth - 8, e.clientX - panelDrag.dx));
    const ny = Math.max(8, Math.min(window.innerHeight - panel.offsetHeight - 8, e.clientY - panelDrag.dy));
    panel.style.setProperty('left', nx + 'px', 'important');
    panel.style.setProperty('top', ny + 'px', 'important');
    panel.style.setProperty('right', 'auto', 'important');
    panel.style.setProperty('bottom', 'auto', 'important');
  });
  head.addEventListener('pointerup', () => { panelDrag = null; });

  const guide = hEl('div', 'font-size:11px !important;line-height:1.35 !important;color:#334155 !important;background:#f8fafc !important;border:1px solid #e2e8f0 !important;border-radius:6px !important;padding:5px 7px !important;');
  const selStatus = hEl('div', 'font-weight:600 !important;color:#475569 !important;margin-top:2px !important;', '• Giữ Ctrl + Click để chọn nhiều điểm, cạnh, vectơ, nhãn cùng lúc');
  guide.append(
    hEl('div', 'margin-bottom:2px !important;', '• Chọn/Kéo: kéo lòng hình dời cả hình; kéo đỉnh/đầu mũi tên, cạnh/vectơ, nhãn; click cạnh đổi liền ↔ đứt'),
    hEl('div', 'margin:0 !important;', '• Kéo khối: kéo bất kì cạnh/điểm nào để di chuyển toàn bộ khối liên thông'),
    selStatus
  );

  function updateSelectionStatus() {
    const n = state.selectedItems.length;
    if (n === 0) {
      selStatus.textContent = '• Giữ Ctrl + Click để chọn nhiều điểm, cạnh, vectơ, nhãn cùng lúc';
      selStatus.style.setProperty('color', '#475569', 'important');
    } else if (n === 1) {
      selStatus.textContent = '• Đang chọn 1 đối tượng (Giữ Ctrl + Click để chọn thêm)';
      selStatus.style.setProperty('color', '#1d4ed8', 'important');
    } else {
      selStatus.textContent = '• Đang chọn ' + n + ' đối tượng (Kéo để dời chung, Del để xóa)';
      selStatus.style.setProperty('color', '#059669', 'important');
    }
  }

  const grid = hEl('div', 'display:grid !important;grid-template-columns:1fr 1fr !important;gap:4px !important;');
  const BTN_BASE = 'display:inline-flex !important;align-items:center !important;justify-content:center !important;gap:4px !important;padding:4px 6px !important;border-radius:6px !important;border:1px solid #cbd5e1 !important;background:#ffffff !important;color:#1e293b !important;font-family:inherit !important;font-weight:600 !important;font-size:11.5px !important;cursor:pointer !important;white-space:nowrap !important;margin:0 !important;';
  const BTN_ACTIVE = 'display:inline-flex !important;align-items:center !important;justify-content:center !important;gap:4px !important;padding:4px 6px !important;border-radius:6px !important;border:1px solid #2563eb !important;background:#2563eb !important;color:#ffffff !important;font-family:inherit !important;font-weight:600 !important;font-size:11.5px !important;cursor:pointer !important;white-space:nowrap !important;margin:0 !important;';
  const PILL_BASE = 'padding:3px 6px !important;border-radius:5px !important;border:1px solid #cbd5e1 !important;background:#f8fafc !important;color:#1e293b !important;font-family:inherit !important;font-size:11px !important;font-weight:600 !important;cursor:pointer !important;margin:0 !important;';
  const PILL_ACTIVE = 'padding:3px 6px !important;border-radius:5px !important;border:1px solid #2563eb !important;background:#dbeafe !important;color:#1d4ed8 !important;font-family:inherit !important;font-size:11px !important;font-weight:600 !important;cursor:pointer !important;margin:0 !important;';

  const toolDefs = [
    ['select', '↖ Chọn/Kéo', 'Chọn/kéo đối tượng; giữ Ctrl+Click chọn nhiều đối tượng (V)'],
    ['comp', '✥ Kéo khối', 'Kéo bất kì cạnh/điểm nào để di chuyển toàn bộ khối liên thông (H)'],
    ['seg', '✎ Vẽ đoạn thẳng', 'Kéo thả hoặc bấm 2 điểm để vẽ đoạn thẳng (S)'],
    ['vec', '↗ Vẽ vectơ', 'Kéo thả hoặc bấm 2 điểm để vẽ vectơ liền đầu mũi tên (W)'],
    ['connect', '+ Nối 2 điểm', 'Bấm điểm 1 rồi bấm điểm 2 để nối đoạn thẳng (N)'],
    ['point', '📍 Thêm điểm', 'Bấm lên đỉnh, trung điểm, giao điểm hoặc cạnh để thêm điểm (P)'],
    ['dup', '📋 Chép cạnh', 'Bấm lên cạnh bất kỳ để nhân bản cạnh song song (D)'],
    ['right', '∟ Góc vuông', 'Bấm vào đỉnh góc hoặc bấm 3 điểm A → Đỉnh → C (R)'],
    ['angle', '∠ Cung góc', 'Bấm vào đỉnh góc hoặc bấm 3 điểm A → Đỉnh → C (A)'],
    ['tick', '| Ký hiệu cạnh', 'Bấm lên cạnh để gắn/đổi ký hiệu |, ||, |||, ×, ▸ (K)'],
    ['text', 'T Thêm nhãn', 'Bấm vị trí đặt nhãn/vectơ/công thức; bấm đúp chữ cũ để sửa (T)'],
    ['ink', '✒ Bút vẽ tay', 'Vẽ nét tự do Scrble Ink (I)'],
    ['eraser', '⌫ Xóa đối tượng', 'Bấm trực tiếp lên điểm, cạnh, vectơ hoặc nhãn để xóa (E)']
  ];
  const toolBtns = {};
  toolDefs.forEach(([id, label, tip]) => {
    const b = hEl('button', id === 'select' ? BTN_ACTIVE : BTN_BASE, label);
    b.type = 'button';
    b.title = tip;
    b.addEventListener('click', () => setTool(id));
    toolBtns[id] = b;
    grid.appendChild(b);
  });

  const delSelBtn = hEl('button', BTN_BASE, '✖ Xóa đã chọn');
  delSelBtn.type = 'button';
  delSelBtn.title = 'Xóa tất cả đối tượng đang chọn (Delete)';
  delSelBtn.addEventListener('click', deleteSelectedItems);
  grid.appendChild(delSelBtn);

  const ROW_CSS = 'display:flex !important;align-items:center !important;justify-content:space-between !important;gap:4px !important;flex-wrap:wrap !important;padding-top:4px !important;border-top:1px solid #e2e8f0 !important;';

  const shapeRow = hEl('div', ROW_CSS);
  const shapeLbl = hEl('span', 'font-size:11px !important;font-weight:700 !important;color:#334155 !important;', '📐 Vẽ hình:');
  const shapeSel = hEl('select', 'padding:3px 5px !important;border-radius:5px !important;border:1px solid #cbd5e1 !important;background:#ffffff !important;color:#1e293b !important;font-family:inherit !important;font-size:11px !important;font-weight:600 !important;cursor:pointer !important;');
  [
    ['square', 'Hình vuông'],
    ['rect', 'Hình chữ nhật'],
    ['tri_eq', 'Tam giác đều'],
    ['tri_rt', 'Tam giác vuông'],
    ['circle', 'Đường tròn'],
    ['axes', 'Hệ trục Oxy']
  ].forEach(([val, text]) => {
    const opt = hEl('option', '', text);
    opt.value = val;
    shapeSel.appendChild(opt);
  });
  shapeSel.addEventListener('change', () => { state.shapePreset = shapeSel.value; });

  const insertShapeBtn = hEl('button', PILL_ACTIVE, '+ Chèn');
  insertShapeBtn.type = 'button';
  insertShapeBtn.title = 'Chèn hình mẫu vào hình đang chọn';
  insertShapeBtn.addEventListener('click', () => insertPresetShape());

  const dashBtn = hEl('button', PILL_BASE, 'Nét vẽ: Liền');
  dashBtn.type = 'button';
  dashBtn.addEventListener('click', () => {
    state.dash = !state.dash;
    dashBtn.textContent = state.dash ? 'Nét vẽ: Đứt' : 'Nét vẽ: Liền';
    dashBtn.style.cssText = state.dash ? PILL_ACTIVE : PILL_BASE;
    applyStyleToSelected();
  });
  shapeRow.append(shapeLbl, shapeSel, insertShapeBtn, dashBtn);

  const styleRow = hEl('div', ROW_CSS);
  const arrowBtn = hEl('button', PILL_BASE, 'Mũi tên: Tắt');
  arrowBtn.type = 'button';
  arrowBtn.addEventListener('click', () => {
    state.arrow = !state.arrow;
    arrowBtn.textContent = state.arrow ? 'Mũi tên: Bật' : 'Mũi tên: Tắt';
    arrowBtn.style.cssText = state.arrow ? PILL_ACTIVE : PILL_BASE;
    applyArrowToSelected();
  });

  const subOptBtn = hEl('button', PILL_BASE, 'Dày: 1.8px');
  subOptBtn.type = 'button';
  subOptBtn.addEventListener('click', () => {
    if (state.tool === 'tick') state.tickKind = (state.tickKind % 6) + 1;
    else if (state.tool === 'angle') state.angleArcs = (state.angleArcs % 3) + 1;
    else state.width = state.width === 1.8 ? 2.6 : (state.width === 2.6 ? 1.2 : 1.8);
    updateSubOptLabel();
  });

  const swatches = COLORS.map((c, i) => {
    const sw = hEl('button', 'width:15px !important;height:15px !important;border-radius:50% !important;border:2px solid #ffffff !important;background:' + c + ' !important;box-shadow:' + (i === 0 ? '0 0 0 2px #2563eb' : '0 0 0 1px #94a3b8') + ' !important;cursor:pointer !important;padding:0 !important;margin:0 !important;');
    sw.type = 'button';
    sw.addEventListener('click', () => {
      state.color = c;
      swatches.forEach(s => {
        s.style.setProperty('box-shadow', s === sw ? '0 0 0 2px #2563eb' : '0 0 0 1px #94a3b8', 'important');
      });
      applyStyleToSelected();
    });
    return sw;
  });
  styleRow.append(arrowBtn, subOptBtn, ...swatches);

  const utilRow = hEl('div', ROW_CSS);
  const zoomOutBtn = hEl('button', PILL_BASE, '🔍-');
  const zoomLbl = hEl('span', 'font-size:11px !important;font-weight:700 !important;min-width:34px !important;text-align:center !important;color:#0f172a !important;', '100%');
  const zoomInBtn = hEl('button', PILL_BASE, '🔍+');
  const undoBtn = hEl('button', PILL_BASE, '↶ Hoàn tác');
  const resetBtn = hEl('button', PILL_BASE, '↺ Gốc');
  const saveBtn = hEl('button', PILL_BASE, '💾 Lưu HTML');

  [zoomOutBtn, zoomInBtn, undoBtn, resetBtn, saveBtn].forEach(b => { b.type = 'button'; });
  zoomOutBtn.addEventListener('click', () => changeZoom(-15));
  zoomInBtn.addEventListener('click', () => changeZoom(15));
  undoBtn.addEventListener('click', undoActive);
  resetBtn.addEventListener('click', resetActive);
  saveBtn.addEventListener('click', () => {
    if (state.editing) setEditingMode(false);
    if (typeof window.downloadPrintHTML === 'function') window.downloadPrintHTML();
    else window.print();
  });

  utilRow.append(zoomOutBtn, zoomLbl, zoomInBtn, undoBtn, resetBtn, saveBtn);
  panel.append(head, guide, grid, shapeRow, styleRow, utilRow);
  document.body.appendChild(panel);

  function updateSubOptLabel() {
    if (state.tool === 'tick') {
      const names = ['', 'Ký hiệu: |', 'Ký hiệu: ||', 'Ký hiệu: |||', 'Ký hiệu: ×', 'Ký hiệu: ▸', 'Ký hiệu: ▸▸'];
      subOptBtn.textContent = names[state.tickKind];
    } else if (state.tool === 'angle') {
      subOptBtn.textContent = 'Cung: ' + state.angleArcs;
    } else {
      subOptBtn.textContent = 'Dày: ' + state.width + 'px';
    }
  }

  function setTool(t) {
    state.tool = t;
    state.pendingPts = [];
    if (t !== 'select') state.selectedItems = [];
    Object.keys(toolBtns).forEach(k => {
      toolBtns[k].style.cssText = k === t ? BTN_ACTIVE : BTN_BASE;
    });
    updateSubOptLabel();
    updateSelectionStatus();
    clearOverlays();
  }

  function cloneCleanChildren(svg) {
    return Array.from(svg.childNodes)
      .filter(n => !(n.classList && n.classList.contains('ttn-fe-ui-only')))
      .map(n => n.cloneNode(true));
  }

  function ensureFigureSVG(box) {
    if (!box.id) box.id = 'fig_' + uid();
    let svg = box.querySelector('svg');
    if (!svg) {
      const rect = box.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width || 420));
      const h = Math.max(220, Math.round(rect.height || 260));
      svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + h, width: '100%', style: 'display:block;overflow:visible;' });
      box.appendChild(svg);
    }
    if (!svg.getAttribute('viewBox')) {
      const w = parseFloat(svg.getAttribute('width')) || box.clientWidth || 420;
      const h = parseFloat(svg.getAttribute('height')) || box.clientHeight || 260;
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    }
    svg.style.overflow = 'visible';
    svg.style.touchAction = 'none';
    upgradeVectorTextsInSVG(svg);
    if (!state.origNodes.has(box.id)) state.origNodes.set(box.id, cloneCleanChildren(svg));

    let layer = svg.querySelector('g.ttn-fe-layer');
    if (!layer) {
      layer = svgEl('g', { class: 'ttn-fe-layer' });
      svg.appendChild(layer);
    }
    let uiLayer = svg.querySelector('g.ttn-fe-ui');
    if (!uiLayer) {
      uiLayer = svgEl('g', { class: 'ttn-fe-ui ttn-fe-ui-only' });
      uiLayer.setAttribute('data-html2canvas-ignore', 'true');
      svg.appendChild(uiLayer);
    }
    return { svg, layer, uiLayer };
  }

  function getActiveBox() {
    if (state.activeId) {
      const b = document.getElementById(state.activeId);
      if (b && b.offsetParent !== null) return b;
    }
    const first = Array.from(document.querySelectorAll('.figure-box')).find(b => b.offsetParent !== null);
    if (first) {
      ensureFigureSVG(first);
      state.activeId = first.id;
    }
    return first || null;
  }

  function changeZoom(delta) {
    const box = getActiveBox();
    if (!box) return;
    const { svg } = ensureFigureSVG(box);
    const cur = state.zoomMap.get(box.id) || 100;
    const next = Math.max(60, Math.min(220, cur + delta));
    state.zoomMap.set(box.id, next);
    zoomLbl.textContent = next + '%';
    svg.style.transform = next === 100 ? '' : 'scale(' + (next / 100) + ')';
    svg.style.transformOrigin = 'center center';
  }

  function pushHistory(box) {
    const { svg } = ensureFigureSVG(box);
    const stack = state.undoMap.get(box.id) || [];
    stack.push(cloneCleanChildren(svg));
    if (stack.length > 40) stack.shift();
    state.undoMap.set(box.id, stack);
    state.redoMap.set(box.id, []);
  }

  function restoreNodes(box, nodes) {
    const { svg } = ensureFigureSVG(box);
    svg.replaceChildren(...nodes.map(n => n.cloneNode(true)));
    ensureFigureSVG(box);
    state.selectedItems = [];
    updateSelectionStatus();
    clearOverlays();
  }

  function undoActive() {
    const box = getActiveBox();
    if (!box) return;
    const undo = state.undoMap.get(box.id) || [];
    if (!undo.length) return;
    const { svg } = ensureFigureSVG(box);
    const redo = state.redoMap.get(box.id) || [];
    redo.push(cloneCleanChildren(svg));
    state.redoMap.set(box.id, redo);
    restoreNodes(box, undo.pop());
  }

  function resetActive() {
    const box = getActiveBox();
    if (!box || !state.origNodes.has(box.id)) return;
    pushHistory(box);
    state.zoomMap.set(box.id, 100);
    zoomLbl.textContent = '100%';
    const { svg } = ensureFigureSVG(box);
    svg.style.transform = '';
    restoreNodes(box, state.origNodes.get(box.id));
  }

  function clientToSVG(svg, clientX, clientY) {
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const res = pt.matrixTransform(ctm.inverse());
    return { x: res.x, y: res.y };
  }

  function getPxToSvgRatio(svg) {
    const vb = svg.viewBox && svg.viewBox.baseVal;
    const rect = svg.getBoundingClientRect();
    if (vb && vb.width > 0 && rect.width > 0) return vb.width / rect.width;
    return 1;
  }

  function computeArrowPoints(a, b, pos, L, spread) {
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const tip = pos === 'mid' ? { x: (a.x + b.x) / 2 + (L * 0.45) * Math.cos(ang), y: (a.y + b.y) / 2 + (L * 0.45) * Math.sin(ang) }
              : (pos === 'start' ? a : b);
    const dir = pos === 'start' ? ang + Math.PI : ang;
    const p1 = (tip.x - L * Math.cos(dir - spread)) + ',' + (tip.y - L * Math.sin(dir - spread));
    const p2 = (tip.x - L * Math.cos(dir + spread)) + ',' + (tip.y - L * Math.sin(dir + spread));
    return tip.x.toFixed(2) + ',' + tip.y.toFixed(2) + ' ' + p1 + ' ' + p2;
  }

  function syncSegmentArrowHead(seg) {
    if (!seg || !seg.arrowHead) return;
    const ah = seg.arrowHead;
    const ptsStr = computeArrowPoints(seg.a, seg.b, ah.pos, ah.L || 10, ah.spread || 0.38);
    if (ah.el.tagName.toLowerCase() === 'polygon') {
      ah.el.setAttribute('points', ptsStr);
    } else if (ah.el.tagName.toLowerCase() === 'path') {
      const pairs = ptsStr.split(' ');
      ah.el.setAttribute('d', 'M ' + pairs[0].replace(',', ' ') + ' L ' + pairs[1].replace(',', ' ') + ' L ' + pairs[2].replace(',', ' ') + ' Z');
    }
  }

  function maxPolySpan(pts) {
    let m = 0;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) m = Math.max(m, dist(pts[i], pts[j]));
    }
    return m;
  }

  function extractGeometry(box) {
    const { svg } = ensureFigureSVG(box);
    const vertices = [];
    const segments = [];
    const texts = [];
    const smallPolys = [];

    const addAndGetVertex = (x, y, el, endKey, extra) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      let v = vertices.find(p => Math.hypot(p.x - x, p.y - y) < 2.2);
      if (!v) {
        v = { x, y, label: '', refs: [] };
        vertices.push(v);
      }
      if (el) v.refs.push(Object.assign({ el, endKey }, extra || {}));
      return v;
    };

    svg.querySelectorAll('line').forEach(ln => {
      if (ln.closest('.ttn-fe-ui-only') || ln.dataset.feTick) return;
      const x1 = parseFloat(ln.getAttribute('x1')), y1 = parseFloat(ln.getAttribute('y1'));
      const x2 = parseFloat(ln.getAttribute('x2')), y2 = parseFloat(ln.getAttribute('y2'));
      if ([x1, y1, x2, y2].every(Number.isFinite) && Math.hypot(x2 - x1, y2 - y1) > 1.5) {
        const va = addAndGetVertex(x1, y1, ln, '1');
        const vb = addAndGetVertex(x2, y2, ln, '2');
        const segObj = { a: va, b: vb, el: ln, len: Math.hypot(x2 - x1, y2 - y1), arrowHead: null, parentVec: ln.closest('g[data-fe-type="vector"]') };
        segments.push(segObj);
        va.refs.forEach(r => { if (r.el === ln && r.endKey === '1') r.seg = segObj; });
        vb.refs.forEach(r => { if (r.el === ln && r.endKey === '2') r.seg = segObj; });
      }
    });

    svg.querySelectorAll('path').forEach(pa => {
      if (pa.closest('.ttn-fe-ui-only') || pa.dataset.feInk || pa.dataset.feSymbol || pa.dataset.feVecArrow) return;
      const d = (pa.getAttribute('d') || '').trim();
      if (!d || /[CQSTA]/i.test(d)) return;
      const tokens = d.match(/[MLHVZ]|[-+]?(?:\d*\.\d+|\d+)(?:e[-+]?\d+)?/gi);
      if (!tokens) return;
      const pathPts = [];
      let cmd = '', i = 0, cx = 0, cy = 0, closed = false;
      while (i < tokens.length) {
        const tk = tokens[i];
        if (/^[MLHVZ]$/i.test(tk)) {
          cmd = tk;
          i++;
          if (cmd === 'Z' || cmd === 'z') { closed = true; continue; }
        }
        if (cmd === 'M' || cmd === 'L') {
          const x = parseFloat(tokens[i]), y = parseFloat(tokens[i + 1]);
          i += 2;
          if (Number.isFinite(x) && Number.isFinite(y)) {
            cx = x; cy = y;
            if (cmd === 'M') cmd = 'L';
            pathPts.push({ x: cx, y: cy });
          }
        } else if (cmd === 'm' || cmd === 'l') {
          const dx = parseFloat(tokens[i]), dy = parseFloat(tokens[i + 1]);
          i += 2;
          if (Number.isFinite(dx) && Number.isFinite(dy)) {
            cx += dx; cy += dy;
            if (cmd === 'm') cmd = 'l';
            pathPts.push({ x: cx, y: cy });
          }
        } else if (cmd === 'H' || cmd === 'h') {
          const v = parseFloat(tokens[i++]);
          if (Number.isFinite(v)) { cx = cmd === 'H' ? v : cx + v; pathPts.push({ x: cx, y: cy }); }
        } else if (cmd === 'V' || cmd === 'v') {
          const v = parseFloat(tokens[i++]);
          if (Number.isFinite(v)) { cy = cmd === 'V' ? v : cy + v; pathPts.push({ x: cx, y: cy }); }
        } else {
          i++;
        }
      }
      if (closed && pathPts.length >= 3 && pathPts.length <= 5 && maxPolySpan(pathPts) <= 24) {
        smallPolys.push({ el: pa, pts: pathPts, parentVec: pa.closest('g[data-fe-type="vector"]') });
        return;
      }
      if (pathPts.length >= 2) {
        const vList = pathPts.map((p, idx) => addAndGetVertex(p.x, p.y, pa, 'pathPts', { pts: pathPts, idx, closed }));
        for (let k = 0; k < vList.length - 1; k++) {
          if (dist(vList[k], vList[k + 1]) > 1.5) {
            const segObj = { a: vList[k], b: vList[k + 1], el: pa, len: dist(vList[k], vList[k + 1]), arrowHead: null, parentVec: pa.closest('g[data-fe-type="vector"]') };
            segments.push(segObj);
            vList[k].refs.forEach(r => { if (r.el === pa && r.idx === k) r.seg = segObj; });
            vList[k + 1].refs.forEach(r => { if (r.el === pa && r.idx === k + 1) r.seg = segObj; });
          }
        }
        if (closed && vList.length >= 3 && dist(vList[vList.length - 1], vList[0]) > 1.5) {
          segments.push({ a: vList[vList.length - 1], b: vList[0], el: pa, len: dist(vList[vList.length - 1], vList[0]), arrowHead: null });
        }
      }
    });

    svg.querySelectorAll('polygon, polyline').forEach(pl => {
      if (pl.closest('.ttn-fe-ui-only') || pl.dataset.feSymbol) return;
      const raw = (pl.getAttribute('points') || '').trim();
      if (!raw) return;
      const pts = raw.split(/\s+/).map(pair => {
        const [x, y] = pair.split(',').map(Number);
        return { x, y };
      }).filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));

      if (pl.tagName.toLowerCase() === 'polygon' && pts.length >= 3 && pts.length <= 5) {
        if (maxPolySpan(pts) <= 24 || pl.dataset.feArrowhead) {
          smallPolys.push({ el: pl, pts, parentVec: pl.closest('g[data-fe-type="vector"]') });
          return;
        }
      }

      const vList = pts.map((p, idx) => addAndGetVertex(p.x, p.y, pl, 'poly', { idx }));
      for (let i = 0; i < vList.length - 1; i++) {
        if (dist(vList[i], vList[i + 1]) > 1.5) segments.push({ a: vList[i], b: vList[i + 1], el: pl, len: dist(vList[i], vList[i + 1]), arrowHead: null });
      }
      if (pl.tagName.toLowerCase() === 'polygon' && vList.length >= 3 && dist(vList[vList.length - 1], vList[0]) > 1.5) {
        segments.push({ a: vList[vList.length - 1], b: vList[0], el: pl, len: dist(vList[vList.length - 1], vList[0]), arrowHead: null });
      }
    });

    smallPolys.forEach(sp => {
      const center = {
        x: sp.pts.reduce((acc, p) => acc + p.x, 0) / sp.pts.length,
        y: sp.pts.reduce((acc, p) => acc + p.y, 0) / sp.pts.length
      };
      const L = Math.max(maxPolySpan(sp.pts) * 0.9, 9.5);
      let bestSeg = null, bestPos = 'end', bestScore = 16;

      for (const s of segments) {
        if (sp.parentVec && s.parentVec && sp.parentVec === s.parentVec) {
          bestSeg = s;
          bestPos = sp.el.dataset.feArrowhead || 'end';
          bestScore = 0;
          break;
        }
        const mid = { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
        const dEnd = Math.min(dist(center, s.b), ...sp.pts.map(p => dist(p, s.b)));
        if (dEnd < bestScore) { bestScore = dEnd; bestSeg = s; bestPos = 'end'; }
        const dStart = Math.min(dist(center, s.a), ...sp.pts.map(p => dist(p, s.a)));
        if (dStart < bestScore) { bestScore = dStart; bestSeg = s; bestPos = 'start'; }
        const dMid = dist(center, mid);
        if (dMid < Math.min(bestScore, 10)) { bestScore = dMid; bestSeg = s; bestPos = 'mid'; }
      }

      if (bestSeg) {
        bestSeg.arrowHead = { el: sp.el, pos: bestPos, L, spread: 0.38 };
        if (bestPos === 'end' && sp.pts.length >= 3) {
          let tipPt = sp.pts[0], maxD = -1;
          sp.pts.forEach(p => { const d = dist(p, bestSeg.a); if (d > maxD) { maxD = d; tipPt = p; } });
          if (dist(tipPt, bestSeg.b) > 0.5 && dist(tipPt, bestSeg.b) < 9) {
            moveVertexRefs(bestSeg.b, tipPt.x, tipPt.y);
          }
        }
      } else if (sp.el.tagName.toLowerCase() === 'polygon') {
        const vList = sp.pts.map((p, idx) => addAndGetVertex(p.x, p.y, sp.el, 'poly', { idx }));
        for (let i = 0; i < vList.length; i++) {
          segments.push({ a: vList[i], b: vList[(i + 1) % vList.length], el: sp.el, len: dist(vList[i], vList[(i + 1) % vList.length]), arrowHead: null });
        }
      }
    });

    svg.querySelectorAll('circle').forEach(ci => {
      if (ci.closest('.ttn-fe-ui-only')) return;
      const r = parseFloat(ci.getAttribute('r')) || 0;
      if (r > 0 && r <= 6) {
        const cx = parseFloat(ci.getAttribute('cx')), cy = parseFloat(ci.getAttribute('cy'));
        const parentPt = ci.closest('g[data-fe-type="point"]');
        if (parentPt) {
          const v = addAndGetVertex(cx, cy, parentPt, 'point');
          if (v && parentPt.dataset.label) v.label = parentPt.dataset.label;
        } else {
          addAndGetVertex(cx, cy, ci, 'circle');
        }
      }
    });

    svg.querySelectorAll('g[data-fe-type="text"]').forEach(gt => {
      if (gt.closest('.ttn-fe-ui-only')) return;
      const x = parseFloat(gt.dataset.x) || 0, y = parseFloat(gt.dataset.y) || 0;
      texts.push({ x, y, el: gt, txt: gt.dataset.vecText || gt.textContent || '' });
    });

    svg.querySelectorAll('text').forEach(tx => {
      if (tx.closest('.ttn-fe-ui-only') || tx.closest('g[data-fe-type="text"]')) return;
      const x = parseFloat(tx.getAttribute('x')), y = parseFloat(tx.getAttribute('y'));
      const txt = (tx.textContent || '').trim();
      if (Number.isFinite(x) && Number.isFinite(y)) {
        texts.push({ x, y, el: tx, txt });
        if (/^[A-Z]'?$/.test(txt)) {
          let best = null, bestD = 26;
          vertices.forEach(v => {
            const d = Math.hypot(v.x - x, v.y - y);
            if (d < bestD) { bestD = d; best = v; }
          });
          if (best) {
            if (!best.label) best.label = txt;
            best.refs.push({ el: tx, endKey: 'label', dx: x - best.x, dy: y - best.y });
          }
        }
      }
    });

    const midpoints = segments.map(s => ({ x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2, seg: s }));
    const intersections = [];
    for (let i = 0; i < segments.length; i++) {
      for (let j = i + 1; j < segments.length; j++) {
        const p = segIntersect(segments[i].a, segments[i].b, segments[j].a, segments[j].b);
        if (p && !vertices.some(v => dist(v, p) < 3.5)) intersections.push(p);
      }
    }
    return { vertices, segments, midpoints, intersections, texts };
  }

  function segIntersect(a, b, c, d) {
    const den = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
    if (Math.abs(den) < 1e-4) return null;
    const t = ((a.x - c.x) * (c.y - d.y) - (a.y - c.y) * (c.x - d.x)) / den;
    const u = -((a.x - b.x) * (a.y - c.y) - (a.y - b.y) * (a.x - c.x)) / den;
    if (t > 0.03 && t < 0.97 && u > 0.03 && u < 0.97) {
      return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
    }
    return null;
  }

  function projectToSeg(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-4) return null;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    return { x: a.x + t * dx, y: a.y + t * dy, t };
  }

  function hitTestPrecise(box, rawPt, allowMidInter, targetEl) {
    const { svg } = ensureFigureSVG(box);
    const scale = getPxToSvgRatio(svg);
    const geom = extractGeometry(box);

    for (const s of geom.segments) {
      if (s.arrowHead && s.arrowHead.el) {
        try {
          const bb = s.arrowHead.el.getBBox();
          if (rawPt.x >= bb.x - 3 * scale && rawPt.x <= bb.x + bb.width + 3 * scale &&
              rawPt.y >= bb.y - 3 * scale && rawPt.y <= bb.y + bb.height + 3 * scale) {
            if (s.arrowHead.pos === 'end') return { kind: 'vertex', pt: { x: s.b.x, y: s.b.y }, vRef: s.b };
            if (s.arrowHead.pos === 'start') return { kind: 'vertex', pt: { x: s.a.x, y: s.a.y }, vRef: s.a };
          }
        } catch (_) {}
      }
    }

    let bestV = null, bestVD = Infinity;
    geom.vertices.forEach(v => {
      let minSeg = 40;
      geom.segments.forEach(s => {
        if (dist(s.a, v) < 2 || dist(s.b, v) < 2) minSeg = Math.min(minSeg, s.len);
      });
      const rMax = Math.max(3.5 * scale, Math.min(7.5 * scale, minSeg * 0.25));
      const d = dist(rawPt, v);
      if (d <= rMax && d < bestVD) {
        bestVD = d;
        bestV = v;
      }
    });
    if (bestV) return { kind: 'vertex', pt: { x: bestV.x, y: bestV.y }, vRef: bestV };

    if (allowMidInter) {
      for (const ix of geom.intersections) {
        if (dist(rawPt, ix) <= 5 * scale) return { kind: 'inter', pt: ix };
      }
      for (const m of geom.midpoints) {
        const rMid = Math.max(2.8 * scale, Math.min(5 * scale, m.seg.len * 0.2));
        if (dist(rawPt, m) <= rMid) return { kind: 'mid', pt: { x: m.x, y: m.y }, seg: m.seg };
      }
    }

    let bestS = null, bestSD = 5.5 * scale, bestProj = null;
    geom.segments.forEach(s => {
      const pr = projectToSeg(rawPt, s.a, s.b);
      if (!pr) return;
      const dEndA = dist(pr, s.a), dEndB = dist(pr, s.b);
      if (dEndA < 2.2 * scale || dEndB < 2.2 * scale) return;
      const d = dist(rawPt, pr);
      if (d < bestSD) {
        bestSD = d;
        bestS = s;
        bestProj = pr;
      }
    });
    if (bestS) return { kind: 'seg', pt: { x: bestProj.x, y: bestProj.y }, seg: bestS };

    for (const t of geom.texts) {
      try {
        const bb = t.el.getBBox();
        if (rawPt.x >= bb.x - 2 && rawPt.x <= bb.x + bb.width + 2 && rawPt.y >= bb.y - 2 && rawPt.y <= bb.y + bb.height + 2) {
          return { kind: 'text', pt: rawPt, textEl: t.el };
        }
      } catch (_) {}
    }

    if (targetEl) {
      const grp = targetEl.closest('g[data-fe-type="symbol"], g[data-fe-type="circle"], g[data-fe-type="ink"]');
      if (grp) return { kind: 'group', pt: rawPt, groupEl: grp };
    }

    return { kind: 'free', pt: rawPt };
  }

  function isSameHit(a, b) {
    if (!a || !b || a.kind !== b.kind) return false;
    if (a.kind === 'vertex') return a.vRef === b.vRef || dist(a.pt, b.pt) < 2;
    if (a.kind === 'seg') return a.seg === b.seg || a.seg.el === b.seg.el;
    if (a.kind === 'text') return a.textEl === b.textEl;
    if (a.kind === 'group') return a.groupEl === b.groupEl;
    return false;
  }

  function snapDrawPoint(box, rawPt, anchorPt, shiftKey, excludeV) {
    let pt = { x: rawPt.x, y: rawPt.y };
    if (shiftKey && anchorPt) {
      const ang = Math.atan2(pt.y - anchorPt.y, pt.x - anchorPt.x);
      const snapAng = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
      const r = dist(pt, anchorPt);
      pt = { x: anchorPt.x + r * Math.cos(snapAng), y: anchorPt.y + r * Math.sin(snapAng) };
    }
    const { svg } = ensureFigureSVG(box);
    const scale = getPxToSvgRatio(svg);
    const geom = extractGeometry(box);
    for (const v of geom.vertices) {
      if (excludeV && dist(v, excludeV) < 2) continue;
      if (anchorPt && dist(v, anchorPt) < 2) continue;
      if (dist(pt, v) <= 5.5 * scale) return { x: v.x, y: v.y, snapped: true };
    }
    for (const ix of geom.intersections) {
      if (dist(pt, ix) <= 5 * scale) return { x: ix.x, y: ix.y, snapped: true };
    }
    for (const m of geom.midpoints) {
      if (dist(pt, m) <= 4.5 * scale) return { x: m.x, y: m.y, snapped: true };
    }
    return { x: pt.x, y: pt.y, snapped: false };
  }

  function renderSelectedHighlights(box) {
    const { uiLayer } = ensureFigureSVG(box);
    uiLayer.querySelectorAll('.ttn-fe-hl').forEach(n => n.remove());
    if (!state.selectedItems.length) return;

    const strokeCol = '#2563eb';
    state.selectedItems.forEach(hit => {
      if (!hit || hit.kind === 'free') return;
      if (hit.kind === 'vertex' || hit.kind === 'mid' || hit.kind === 'inter') {
        const cx = hit.vRef ? hit.vRef.x : hit.pt.x;
        const cy = hit.vRef ? hit.vRef.y : hit.pt.y;
        uiLayer.appendChild(svgEl('circle', {
          class: 'ttn-fe-hl', cx, cy, r: 5,
          fill: 'rgba(37,99,235,0.22)', stroke: strokeCol, 'stroke-width': 1.8
        }));
      } else if (hit.kind === 'seg' && hit.seg) {
        uiLayer.appendChild(svgEl('line', {
          class: 'ttn-fe-hl', x1: hit.seg.a.x, y1: hit.seg.a.y, x2: hit.seg.b.x, y2: hit.seg.b.y,
          stroke: strokeCol, 'stroke-width': 3.4, 'stroke-opacity': 0.55, 'stroke-linecap': 'round'
        }));
      } else if ((hit.kind === 'text' && hit.textEl) || (hit.kind === 'group' && hit.groupEl)) {
        const target = hit.textEl || hit.groupEl;
        try {
          const bb = target.getBBox();
          uiLayer.appendChild(svgEl('rect', {
            class: 'ttn-fe-hl', x: bb.x - 2, y: bb.y - 2, width: bb.width + 4, height: bb.height + 4,
            fill: 'none', stroke: strokeCol, 'stroke-width': 1.3, 'stroke-dasharray': '2,2', rx: 2
          }));
        } catch (_) {}
      }
    });
  }

  function clearOverlays() {
    document.querySelectorAll('.ttn-fe-temp, .ttn-fe-hl').forEach(n => n.remove());
  }

  function findConnectedComponent(box, seedHit) {
    const geom = extractGeometry(box);
    const visitedV = [];
    const queue = [];
    const pushV = v => {
      if (!visitedV.some(u => dist(u, v) < 2.2)) {
        visitedV.push(v);
        queue.push(v);
      }
    };
    if (seedHit.kind === 'vertex' && seedHit.vRef) pushV(seedHit.vRef);
    else if (seedHit.kind === 'seg' && seedHit.seg) {
      pushV(seedHit.seg.a);
      pushV(seedHit.seg.b);
    }
    while (queue.length) {
      const cur = queue.shift();
      geom.segments.forEach(s => {
        if (dist(s.a, cur) < 2.2) pushV(s.b);
        else if (dist(s.b, cur) < 2.2) pushV(s.a);
      });
    }
    return visitedV;
  }

  function nextPointName(box) {
    const used = new Set();
    box.querySelectorAll('text, g[data-label]').forEach(el => {
      const t = (el.dataset.label || el.textContent || '').trim();
      if (t) used.add(t);
    });
    for (const ch of POINT_POOL) if (!used.has(ch)) return ch;
    for (const ch of POINT_POOL) if (!used.has(ch + "'")) return ch + "'";
    return 'M';
  }

  function createPointObj(box, pt) {
    const { layer } = ensureFigureSVG(box);
    const label = nextPointName(box);
    const g = svgEl('g', { id: uid(), 'data-fe-type': 'point', 'data-x': pt.x, 'data-y': pt.y, 'data-label': label });
    g.appendChild(svgEl('circle', { cx: pt.x, cy: pt.y, r: 3, fill: state.color }));
    const tx = svgEl('text', {
      x: pt.x + 6, y: pt.y - 6, fill: state.color,
      'font-family': 'Times New Roman, serif', 'font-style': 'italic', 'font-weight': 'bold', 'font-size': '16'
    });
    tx.textContent = label;
    g.appendChild(tx);
    layer.appendChild(g);
    return g;
  }

  function createSegObj(box, a, b, forceArrow) {
    const { layer } = ensureFigureSVG(box);
    const withArrow = forceArrow !== undefined ? forceArrow : state.arrow;
    const g = svgEl('g', { id: uid(), 'data-fe-type': withArrow ? 'vector' : 'seg' });
    const ln = svgEl('line', {
      x1: a.x, y1: a.y, x2: b.x, y2: b.y,
      stroke: state.color, 'stroke-width': state.width, 'stroke-linecap': 'round'
    });
    if (state.dash) ln.setAttribute('stroke-dasharray', '5,4');
    g.appendChild(ln);
    if (withArrow) {
      const ptsStr = computeArrowPoints(a, b, 'end', 10, 0.38);
      g.appendChild(svgEl('polygon', { points: ptsStr, fill: state.color, 'data-fe-arrowhead': 'end' }));
    }
    layer.appendChild(g);
    return g;
  }

  function createCircleObj(box, c, r) {
    const { layer } = ensureFigureSVG(box);
    const g = svgEl('g', { id: uid(), 'data-fe-type': 'circle' });
    const ci = svgEl('circle', {
      cx: c.x, cy: c.y, r: Math.max(4, r),
      fill: 'none', stroke: state.color, 'stroke-width': state.width
    });
    if (state.dash) ci.setAttribute('stroke-dasharray', '5,4');
    g.appendChild(ci);
    layer.appendChild(g);
    return g;
  }

  function insertPresetShape() {
    const box = getActiveBox();
    if (!box) return;
    const { svg } = ensureFigureSVG(box);
    const vb = svg.viewBox.baseVal;
    const cx = (vb && vb.width ? vb.width : 400) * 0.5;
    const cy = (vb && vb.height ? vb.height : 250) * 0.5;
    pushHistory(box);

    const addPoly = pts => {
      for (let i = 0; i < pts.length; i++) createSegObj(box, pts[i], pts[(i + 1) % pts.length], false);
    };

    const t = state.shapePreset;
    if (t === 'square') {
      const s = 42;
      addPoly([{ x: cx - s, y: cy - s }, { x: cx + s, y: cy - s }, { x: cx + s, y: cy + s }, { x: cx - s, y: cy + s }]);
    } else if (t === 'rect') {
      addPoly([{ x: cx - 58, y: cy - 34 }, { x: cx + 58, y: cy - 34 }, { x: cx + 58, y: cy + 34 }, { x: cx - 58, y: cy + 34 }]);
    } else if (t === 'tri_eq') {
      addPoly([{ x: cx, y: cy - 48 }, { x: cx + 46, y: cy + 32 }, { x: cx - 46, y: cy + 32 }]);
    } else if (t === 'tri_rt') {
      addPoly([{ x: cx - 44, y: cy - 42 }, { x: cx - 44, y: cy + 36 }, { x: cx + 52, y: cy + 36 }]);
    } else if (t === 'circle') {
      createCircleObj(box, { x: cx, y: cy }, 44);
    } else if (t === 'axes') {
      createSegObj(box, { x: cx - 75, y: cy }, { x: cx + 75, y: cy }, true);
      createSegObj(box, { x: cx, y: cy + 65 }, { x: cx, y: cy - 65 }, true);
    }
  }

  function createRightAngleObj(box, p1, vertex, p2) {
    const { layer } = ensureFigureSVG(box);
    const u1 = Math.atan2(p1.y - vertex.y, p1.x - vertex.x);
    const u2 = Math.atan2(p2.y - vertex.y, p2.x - vertex.x);
    const sz = 10;
    const a = { x: vertex.x + sz * Math.cos(u1), y: vertex.y + sz * Math.sin(u1) };
    const b = { x: vertex.x + sz * Math.cos(u2), y: vertex.y + sz * Math.sin(u2) };
    const c = { x: a.x + b.x - vertex.x, y: a.y + b.y - vertex.y };
    const g = svgEl('g', { id: uid(), 'data-fe-type': 'symbol' });
    g.appendChild(svgEl('polyline', {
      points: a.x + ',' + a.y + ' ' + c.x + ',' + c.y + ' ' + b.x + ',' + b.y,
      fill: 'none', stroke: state.color, 'stroke-width': 1.4, 'data-fe-symbol': 'right'
    }));
    layer.appendChild(g);
    return g;
  }

  function createAngleArcObj(box, p1, vertex, p2, arcsCount) {
    const { layer } = ensureFigureSVG(box);
    let a1 = Math.atan2(p1.y - vertex.y, p1.x - vertex.x);
    let a2 = Math.atan2(p2.y - vertex.y, p2.x - vertex.x);
    let diff = a2 - a1;
    while (diff <= -Math.PI) diff += 2 * Math.PI;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    if (diff < 0) { const tmp = a1; a1 = a2; a2 = tmp; }
    const g = svgEl('g', { id: uid(), 'data-fe-type': 'symbol' });
    for (let k = 0; k < arcsCount; k++) {
      const r = 14 + k * 4;
      const sx = vertex.x + r * Math.cos(a1), sy = vertex.y + r * Math.sin(a1);
      const ex = vertex.x + r * Math.cos(a2), ey = vertex.y + r * Math.sin(a2);
      const d = 'M ' + sx + ' ' + sy + ' A ' + r + ' ' + r + ' 0 0 1 ' + ex + ' ' + ey;
      g.appendChild(svgEl('path', { d, fill: 'none', stroke: state.color, 'stroke-width': 1.4, 'data-fe-symbol': 'arc' }));
    }
    layer.appendChild(g);
    return g;
  }

  function createSegTickObj(box, seg, kind) {
    const { layer } = ensureFigureSVG(box);
    const mx = (seg.a.x + seg.b.x) / 2, my = (seg.a.y + seg.b.y) / 2;
    const ang = Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x);
    const nx = -Math.sin(ang), ny = Math.cos(ang);
    const tx = Math.cos(ang), ty = Math.sin(ang);
    const g = svgEl('g', { id: uid(), 'data-fe-type': 'symbol', 'data-tick-kind': kind });
    const h = 5;
    if (kind <= 3) {
      const offsets = kind === 1 ? [0] : (kind === 2 ? [-2.4, 2.4] : [-4.2, 0, 4.2]);
      offsets.forEach(off => {
        const cx = mx + off * tx, cy = my + off * ty;
        g.appendChild(svgEl('line', {
          x1: cx - h * nx, y1: cy - h * ny, x2: cx + h * nx, y2: cy + h * ny,
          stroke: state.color, 'stroke-width': 1.6, 'data-fe-tick': '1'
        }));
      });
    } else if (kind === 4) {
      g.appendChild(svgEl('line', { x1: mx - 3.5 * tx - 3.5 * nx, y1: my - 3.5 * ty - 3.5 * ny, x2: mx + 3.5 * tx + 3.5 * nx, y2: my + 3.5 * ty + 3.5 * ny, stroke: state.color, 'stroke-width': 1.6, 'data-fe-tick': '1' }));
      g.appendChild(svgEl('line', { x1: mx - 3.5 * tx + 3.5 * nx, y1: my - 3.5 * ty + 3.5 * ny, x2: mx + 3.5 * tx - 3.5 * nx, y2: my + 3.5 * ty - 3.5 * ny, stroke: state.color, 'stroke-width': 1.6, 'data-fe-tick': '1' }));
    } else {
      const offs = kind === 5 ? [0] : [-3.2, 3.2];
      offs.forEach(off => {
        const cx = mx + off * tx, cy = my + off * ty;
        const pts = (cx - 4.5 * tx - 4 * nx) + ',' + (cy - 4.5 * ty - 4 * ny) + ' ' +
                    (cx + 3 * tx) + ',' + (cy + 3 * ty) + ' ' +
                    (cx - 4.5 * tx + 4 * nx) + ',' + (cy - 4.5 * ty + 4 * ny);
        g.appendChild(svgEl('polyline', { points: pts, fill: 'none', stroke: state.color, 'stroke-width': 1.6, 'data-fe-symbol': 'par' }));
      });
    }
    layer.appendChild(g);
    return g;
  }

  function findAngleRaysAtVertex(box, vertex, cursorPt) {
    const geom = extractGeometry(box);
    const rays = [];
    geom.segments.forEach(s => {
      let other = null;
      if (dist(s.a, vertex) < 2.5) other = s.b;
      else if (dist(s.b, vertex) < 2.5) other = s.a;
      if (other && dist(other, vertex) > 4) {
        const ang = Math.atan2(other.y - vertex.y, other.x - vertex.x);
        if (!rays.some(r => Math.abs(r.ang - ang) < 0.08)) rays.push({ pt: other, ang });
      }
    });
    if (rays.length < 2) return null;
    if (rays.length === 2) return [rays[0].pt, rays[1].pt];
    rays.sort((a, b) => a.ang - b.ang);
    const curAng = Math.atan2(cursorPt.y - vertex.y, cursorPt.x - vertex.x);
    for (let i = 0; i < rays.length; i++) {
      const r1 = rays[i], r2 = rays[(i + 1) % rays.length];
      let span = r2.ang - r1.ang;
      if (span <= 0) span += 2 * Math.PI;
      let rel = curAng - r1.ang;
      if (rel < 0) rel += 2 * Math.PI;
      if (rel <= span) return [r1.pt, r2.pt];
    }
    return [rays[0].pt, rays[1].pt];
  }

  function promptMathText(box, pt, existingTextEl) {
    const oldPop = document.getElementById('ttn-fe-pop');
    if (oldPop) oldPop.remove();
    const pop = hEl('div', 'position:fixed !important;top:50% !important;left:50% !important;transform:translate(-50%,-50%) !important;z-index:10000 !important;background:#fff !important;border:1px solid #cbd5e1 !important;border-radius:10px !important;padding:10px 12px !important;box-shadow:0 12px 32px rgba(15,23,42,0.25) !important;width:316px !important;font-family:system-ui,sans-serif !important;');
    pop.id = 'ttn-fe-pop';
    pop.setAttribute('data-html2canvas-ignore', 'true');

    const title = hEl('div', 'font-weight:700 !important;font-size:13px !important;margin-bottom:6px !important;color:#0f172a !important;', 'Nhập nhãn điểm / ký hiệu vectơ & Toán');
    const inp = hEl('input', 'width:100% !important;box-sizing:border-box !important;padding:6px 8px !important;border:1px solid #93c5fd !important;border-radius:6px !important;font-size:14px !important;margin-bottom:6px !important;');
    inp.type = 'text';
    inp.value = existingTextEl ? (existingTextEl.dataset.vecText || existingTextEl.textContent) : '';
    inp.placeholder = 'Ví dụ: F⃗, B⃗, v⃗, M, 60°, a√2...';

    const vecWrap = hEl('div', 'display:flex !important;flex-wrap:wrap !important;gap:4px !important;margin-bottom:5px !important;');
    VEC_PRESETS.forEach(v => {
      const vb = hEl('button', PILL_ACTIVE, v);
      vb.type = 'button';
      vb.addEventListener('click', () => { inp.value += v; inp.focus(); });
      vecWrap.appendChild(vb);
    });

    const symWrap = hEl('div', 'display:flex !important;flex-wrap:wrap !important;gap:4px !important;margin-bottom:8px !important;');
    MATH_SYMS.forEach(s => {
      const sb = hEl('button', PILL_BASE, s === VEC_MARK ? 'x⃗ (Vectơ)' : s);
      sb.type = 'button';
      sb.addEventListener('click', () => { inp.value += s; inp.focus(); });
      symWrap.appendChild(sb);
    });

    const actWrap = hEl('div', 'display:flex !important;justify-content:flex-end !important;gap:6px !important;');
    const btnCan = hEl('button', BTN_BASE, 'Hủy');
    const btnOk = hEl('button', BTN_ACTIVE, 'Chèn');
    const commit = () => {
      const val = inp.value.trim();
      pop.remove();
      if (!val) return;
      pushHistory(box);
      if (existingTextEl) {
        const innerTx = existingTextEl.tagName.toLowerCase() === 'text' ? existingTextEl : existingTextEl.querySelector('text');
        const oldArrow = existingTextEl.tagName.toLowerCase() === 'g' ? existingTextEl.querySelector('path[data-fe-vec-arrow]') : null;
        if (oldArrow) oldArrow.remove();
        if (innerTx) {
          innerTx.textContent = val;
          if (val.includes(VEC_MARK)) {
            if (existingTextEl.tagName.toLowerCase() === 'g') {
              const ox = parseFloat(innerTx.getAttribute('x')) || 0;
              const oy = parseFloat(innerTx.getAttribute('y')) || 0;
              const col = innerTx.getAttribute('fill') || state.color;
              const fSize = parseFloat(innerTx.getAttribute('font-size')) || 15.5;
              const parts = val.split(VEC_MARK);
              innerTx.textContent = parts.join('');
              innerTx.setAttribute('font-style', 'italic');
              existingTextEl.dataset.vecText = val;
              const arrowW = Math.max(9.5, Math.min(26, (parts[0] || 'v').length * fSize * 0.56));
              const ay = oy - fSize * 0.84;
              const d = 'M ' + (ox + 0.5).toFixed(1) + ' ' + ay.toFixed(1) + ' L ' + (ox + 0.5 + arrowW).toFixed(1) + ' ' + ay.toFixed(1) +
                        ' M ' + (ox + arrowW - 2.3).toFixed(1) + ' ' + (ay - 2.1).toFixed(1) + ' L ' + (ox + 0.5 + arrowW).toFixed(1) + ' ' + ay.toFixed(1) +
                        ' L ' + (ox + arrowW - 2.3).toFixed(1) + ' ' + (ay + 2.1).toFixed(1);
              existingTextEl.appendChild(svgEl('path', { d, fill: 'none', stroke: col, 'stroke-width': '1.35', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'data-fe-vec-arrow': '1' }));
            } else {
              wrapVectorTextElement(innerTx, val);
            }
          } else {
            delete existingTextEl.dataset.vecText;
            innerTx.setAttribute('font-style', 'normal');
          }
        }
        const parent = existingTextEl.closest('g[data-label]');
        if (parent) parent.dataset.label = val;
      } else {
        const { layer } = ensureFigureSVG(box);
        const g = svgEl('g', { id: uid(), 'data-fe-type': 'text' });
        const tx = svgEl('text', {
          x: pt.x, y: pt.y, fill: state.color,
          'font-family': 'Times New Roman, serif', 'font-size': '15.5', 'font-weight': 'bold'
        });
        tx.textContent = val;
        g.appendChild(tx);
        layer.appendChild(g);
        if (val.includes(VEC_MARK)) {
          g.remove();
          layer.appendChild(tx);
          wrapVectorTextElement(tx, val);
        }
      }
    };
    btnOk.addEventListener('click', commit);
    btnCan.addEventListener('click', () => pop.remove());
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') commit();
      if (e.key === 'Escape') pop.remove();
    });
    actWrap.append(btnCan, btnOk);
    pop.append(title, inp, vecWrap, symWrap, actWrap);
    document.body.appendChild(pop);
    inp.focus();
    inp.select();
  }

  function applyStyleToSelected() {
    const box = getActiveBox();
    if (!box || !state.selectedItems.length) return;
    pushHistory(box);
    state.selectedItems.forEach(sel => {
      if (sel.kind === 'seg' && sel.seg && sel.seg.el) {
        sel.seg.el.setAttribute('stroke', state.color);
        if (state.dash) sel.seg.el.setAttribute('stroke-dasharray', '5,4');
        else sel.seg.el.removeAttribute('stroke-dasharray');
        if (sel.seg.arrowHead && sel.seg.arrowHead.el) {
          sel.seg.arrowHead.el.setAttribute('fill', state.color);
        }
      } else if (sel.kind === 'text' && sel.textEl) {
        if (sel.textEl.tagName.toLowerCase() === 'text') {
          sel.textEl.setAttribute('fill', state.color);
        } else {
          sel.textEl.querySelectorAll('text').forEach(t => t.setAttribute('fill', state.color));
          sel.textEl.querySelectorAll('path').forEach(p => p.setAttribute('stroke', state.color));
        }
      }
    });
  }

  function applyArrowToSelected() {
    const box = getActiveBox();
    if (!box || !state.selectedItems.length) return;
    const { layer } = ensureFigureSVG(box);
    pushHistory(box);
    state.selectedItems.forEach(sel => {
      if (sel.kind === 'seg' && sel.seg) {
        if (state.arrow && !sel.seg.arrowHead) {
          const ptsStr = computeArrowPoints(sel.seg.a, sel.seg.b, 'end', 10, 0.38);
          const poly = svgEl('polygon', {
            points: ptsStr,
            fill: sel.seg.el.getAttribute('stroke') || state.color,
            'data-fe-arrowhead': 'end'
          });
          const parentG = sel.seg.el.closest('g[data-fe-type]');
          if (parentG) {
            parentG.dataset.feType = 'vector';
            parentG.appendChild(poly);
          } else {
            layer.appendChild(poly);
          }
          sel.seg.arrowHead = { el: poly, pos: 'end', L: 10, spread: 0.38 };
        } else if (!state.arrow && sel.seg.arrowHead) {
          sel.seg.arrowHead.el.remove();
          sel.seg.arrowHead = null;
        }
      }
    });
  }

  function translateElement(el, dx, dy) {
    if (el.dataset && (el.dataset.feType === 'point' || el.dataset.feType === 'text')) {
      if (el.dataset.x !== undefined) el.dataset.x = parseFloat(el.dataset.x) + dx;
      if (el.dataset.y !== undefined) el.dataset.y = parseFloat(el.dataset.y) + dy;
    }
    el.querySelectorAll('line').forEach(ln => {
      ln.setAttribute('x1', parseFloat(ln.getAttribute('x1')) + dx);
      ln.setAttribute('y1', parseFloat(ln.getAttribute('y1')) + dy);
      ln.setAttribute('x2', parseFloat(ln.getAttribute('x2')) + dx);
      ln.setAttribute('y2', parseFloat(ln.getAttribute('y2')) + dy);
    });
    el.querySelectorAll('circle').forEach(ci => {
      ci.setAttribute('cx', parseFloat(ci.getAttribute('cx')) + dx);
      ci.setAttribute('cy', parseFloat(ci.getAttribute('cy')) + dy);
    });
    el.querySelectorAll('text').forEach(tx => {
      tx.setAttribute('x', parseFloat(tx.getAttribute('x')) + dx);
      tx.setAttribute('y', parseFloat(tx.getAttribute('y')) + dy);
    });
    el.querySelectorAll('polyline, polygon').forEach(pl => {
      const pts = (pl.getAttribute('points') || '').trim().split(/\s+/).map(pair => {
        const [x, y] = pair.split(',').map(Number);
        return (x + dx) + ',' + (y + dy);
      }).join(' ');
      pl.setAttribute('points', pts);
    });
    el.querySelectorAll('path').forEach(pa => {
      const d = pa.getAttribute('d') || '';
      const nd = d.replace(/([ML])\s*([-\d.]+)[,\s]+([-\d.]+)/gi, (_, cmd, x, y) => cmd + ' ' + (+x + dx) + ' ' + (+y + dy));
      pa.setAttribute('d', nd);
    });
  }

  function moveVertexRefs(vRef, nx, ny) {
    const affectedSegs = new Set();
    vRef.refs.forEach(r => {
      if (r.seg) affectedSegs.add(r.seg);
      if (r.endKey === '1') {
        r.el.setAttribute('x1', nx);
        r.el.setAttribute('y1', ny);
      } else if (r.endKey === '2') {
        r.el.setAttribute('x2', nx);
        r.el.setAttribute('y2', ny);
      } else if (r.endKey === 'circle') {
        r.el.setAttribute('cx', nx);
        r.el.setAttribute('cy', ny);
      } else if (r.endKey === 'pathPts') {
        r.pts[r.idx] = { x: nx, y: ny };
        const nd = r.pts.map((p, k) => (k === 0 ? 'M ' : 'L ') + p.x + ' ' + p.y).join(' ') + (r.closed ? ' Z' : '');
        r.el.setAttribute('d', nd);
      } else if (r.endKey === 'poly') {
        const pairs = (r.el.getAttribute('points') || '').trim().split(/\s+/);
        if (pairs[r.idx] !== undefined) {
          pairs[r.idx] = nx + ',' + ny;
          r.el.setAttribute('points', pairs.join(' '));
        }
      } else if (r.endKey === 'point') {
        const dx = nx - parseFloat(r.el.dataset.x);
        const dy = ny - parseFloat(r.el.dataset.y);
        translateElement(r.el, dx, dy);
      } else if (r.endKey === 'label') {
        r.el.setAttribute('x', nx + r.dx);
        r.el.setAttribute('y', ny + r.dy);
      }
    });
    vRef.x = nx;
    vRef.y = ny;
    affectedSegs.forEach(s => syncSegmentArrowHead(s));
  }

  function buildMultiMoveTargets(items) {
    const uniqueVerts = [];
    const uniqueTexts = [];
    const uniqueGroups = [];
    const addV = v => {
      if (v && !uniqueVerts.some(u => u === v || dist(u, v) < 1.5)) uniqueVerts.push(v);
    };
    items.forEach(it => {
      if (it.kind === 'vertex' && it.vRef) addV(it.vRef);
      else if (it.kind === 'seg' && it.seg) {
        addV(it.seg.a);
        addV(it.seg.b);
      } else if (it.kind === 'text' && it.textEl && !uniqueTexts.includes(it.textEl)) {
        uniqueTexts.push(it.textEl);
      } else if (it.kind === 'group' && it.groupEl && !uniqueGroups.includes(it.groupEl)) {
        uniqueGroups.push(it.groupEl);
      }
    });
    return { uniqueVerts, uniqueTexts, uniqueGroups };
  }

  function bindFigureBox(box) {
    if (box.dataset.feBound) return;
    box.dataset.feBound = '1';
    let dragState = null;

    box.addEventListener('dblclick', e => {
      if (!state.editing) return;
      const { svg } = ensureFigureSVG(box);
      const rawPt = clientToSVG(svg, e.clientX, e.clientY);
      const hit = hitTestPrecise(box, rawPt, false, e.target);
      if (hit.kind === 'text' && hit.textEl) {
        e.stopPropagation();
        promptMathText(box, hit.pt, hit.textEl);
      }
    });

    box.addEventListener('pointerdown', e => {
      if (!state.editing || e.button !== 0) return;
      e.preventDefault();
      state.activeId = box.id;
      zoomLbl.textContent = (state.zoomMap.get(box.id) || 100) + '%';

      const { svg, uiLayer } = ensureFigureSVG(box);
      const rawPt = clientToSVG(svg, e.clientX, e.clientY);
      const allowMid = state.tool === 'point' || state.tool === 'connect' || state.tool === 'seg' || state.tool === 'vec';
      const hit = hitTestPrecise(box, rawPt, allowMid, e.target);
      box.setPointerCapture(e.pointerId);

      if (state.tool === 'select') {
        const isMultiKey = e.ctrlKey || e.metaKey;

        if (hit.kind !== 'free') {
          if (isMultiKey) {
            const existingIdx = state.selectedItems.findIndex(it => isSameHit(it, hit));
            if (existingIdx >= 0) {
              state.selectedItems.splice(existingIdx, 1);
            } else {
              state.selectedItems.push(hit);
            }
            updateSelectionStatus();
            renderSelectedHighlights(box);
            return;
          } else {
            const alreadySelected = state.selectedItems.some(it => isSameHit(it, hit));
            if (!alreadySelected) {
              state.selectedItems = [hit];
            }
          }
        } else {
          if (!isMultiKey) state.selectedItems = [];
        }

        updateSelectionStatus();
        renderSelectedHighlights(box);

        if (state.selectedItems.length > 1 && hit.kind !== 'free') {
          pushHistory(box);
          dragState = {
            mode: 'multiMove',
            targets: buildMultiMoveTargets(state.selectedItems),
            last: rawPt,
            moved: false
          };
          return;
        }

        if (hit.kind === 'vertex' && hit.vRef) {
          pushHistory(box);
          dragState = { mode: 'vertex', vRef: hit.vRef, moved: false };
          return;
        }
        if (hit.kind === 'seg' && hit.seg) {
          pushHistory(box);
          dragState = { mode: 'segMove', seg: hit.seg, last: rawPt, moved: false };
          return;
        }
        if (hit.kind === 'text' && hit.textEl) {
          pushHistory(box);
          dragState = { mode: 'textMove', el: hit.textEl, last: rawPt };
          return;
        }
        if (hit.kind === 'group' && hit.groupEl) {
          pushHistory(box);
          dragState = { mode: 'elDrag', el: hit.groupEl, last: rawPt };
          return;
        }
        pushHistory(box);
        dragState = { mode: 'panAll', last: rawPt };
        return;
      }

      if (state.tool === 'comp') {
        if (hit.kind === 'vertex' || hit.kind === 'seg') {
          state.selectedItems = [hit];
          updateSelectionStatus();
          renderSelectedHighlights(box);
          const compVerts = findConnectedComponent(box, hit);
          pushHistory(box);
          dragState = { mode: 'compMove', verts: compVerts, last: rawPt };
        } else {
          state.selectedItems = [];
          updateSelectionStatus();
          clearOverlays();
          pushHistory(box);
          dragState = { mode: 'panAll', last: rawPt };
        }
        return;
      }

      if (state.tool === 'seg' || state.tool === 'vec' || state.tool === 'connect') {
        const isVec = state.tool === 'vec';
        const startPt = hit.kind !== 'free' ? hit.pt : rawPt;
        if (!state.pendingPts.length) {
          state.pendingPts = [startPt];
          state.selectedItems = [{ kind: 'vertex', pt: startPt }];
          renderSelectedHighlights(box);
          const prev = svgEl('line', {
            class: 'ttn-fe-temp', x1: startPt.x, y1: startPt.y, x2: startPt.x, y2: startPt.y,
            stroke: state.color, 'stroke-width': state.width, 'stroke-dasharray': isVec ? '' : '4,3'
          });
          uiLayer.appendChild(prev);
          let prevHead = null;
          if (isVec) {
            prevHead = svgEl('polygon', {
              class: 'ttn-fe-temp',
              points: computeArrowPoints(startPt, startPt, 'end', 10, 0.38),
              fill: state.color
            });
            uiLayer.appendChild(prevHead);
          }
          dragState = { mode: 'segDrag', start: startPt, el: prev, headEl: prevHead, isVec };
        } else {
          const p1 = state.pendingPts[0];
          if (dist(p1, startPt) > 2) {
            pushHistory(box);
            createSegObj(box, p1, startPt, isVec ? true : undefined);
          }
          state.pendingPts = [];
          state.selectedItems = [];
          updateSelectionStatus();
          clearOverlays();
        }
        return;
      }

      if (state.tool === 'point') {
        const pt = hit.kind !== 'free' ? hit.pt : rawPt;
        pushHistory(box);
        createPointObj(box, pt);
        state.selectedItems = [{ kind: 'vertex', pt }];
        renderSelectedHighlights(box);
        return;
      }

      if (state.tool === 'dup') {
        if (hit.kind === 'seg' && hit.seg) {
          state.selectedItems = [hit];
          renderSelectedHighlights(box);
          pushHistory(box);
          const g = createSegObj(
            box,
            { x: hit.seg.a.x + 16, y: hit.seg.a.y + 16 },
            { x: hit.seg.b.x + 16, y: hit.seg.b.y + 16 },
            Boolean(hit.seg.arrowHead)
          );
          dragState = { mode: 'elDrag', el: g, last: rawPt };
        }
        return;
      }

      if (state.tool === 'right' || state.tool === 'angle') {
        if (!state.pendingPts.length && hit.kind === 'vertex') {
          const pair = findAngleRaysAtVertex(box, hit.pt, rawPt);
          if (pair) {
            pushHistory(box);
            if (state.tool === 'right') createRightAngleObj(box, pair[0], hit.pt, pair[1]);
            else createAngleArcObj(box, pair[0], hit.pt, pair[1], state.angleArcs);
            state.selectedItems = [hit];
            renderSelectedHighlights(box);
            return;
          }
        }
        const pt = hit.kind !== 'free' ? hit.pt : rawPt;
        state.pendingPts.push(pt);
        uiLayer.appendChild(svgEl('circle', { class: 'ttn-fe-temp', cx: pt.x, cy: pt.y, r: 3.5, fill: '#2563eb' }));
        if (state.pendingPts.length === 3) {
          pushHistory(box);
          const [a, v, c] = state.pendingPts;
          if (state.tool === 'right') createRightAngleObj(box, a, v, c);
          else createAngleArcObj(box, a, v, c, state.angleArcs);
          state.pendingPts = [];
          clearOverlays();
        }
        return;
      }

      if (state.tool === 'tick') {
        const hitTick = e.target.closest('g[data-tick-kind]');
        if (hitTick) {
          pushHistory(box);
          const nextK = (parseInt(hitTick.dataset.tickKind || '1', 10) % 6) + 1;
          const bb = hitTick.getBBox();
          const mid = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 };
          const nearHit = hitTestPrecise(box, mid, false, null);
          hitTick.remove();
          if (nearHit.kind === 'seg' && nearHit.seg) {
            createSegTickObj(box, nearHit.seg, nextK);
            state.selectedItems = [nearHit];
            renderSelectedHighlights(box);
          }
          return;
        }
        if (hit.kind === 'seg' && hit.seg) {
          pushHistory(box);
          createSegTickObj(box, hit.seg, state.tickKind);
          state.selectedItems = [hit];
          renderSelectedHighlights(box);
        }
        return;
      }

      if (state.tool === 'text') {
        const pt = hit.kind !== 'free' ? hit.pt : rawPt;
        if (hit.kind === 'text') {
          state.selectedItems = [hit];
          renderSelectedHighlights(box);
        }
        promptMathText(box, pt, hit.kind === 'text' ? hit.textEl : null);
        return;
      }

      if (state.tool === 'ink') {
        const pts = [rawPt];
        const path = svgEl('path', {
          class: 'ttn-fe-temp', d: 'M ' + rawPt.x + ' ' + rawPt.y,
          fill: 'none', stroke: state.color, 'stroke-width': state.width,
          'stroke-linecap': 'round', 'stroke-linejoin': 'round'
        });
        uiLayer.appendChild(path);
        dragState = { mode: 'ink', pts, el: path };
        return;
      }

      if (state.tool === 'eraser') {
        const hitGroup = e.target.closest('g[data-fe-type]');
        if (hitGroup) {
          pushHistory(box);
          hitGroup.remove();
          state.selectedItems = [];
          updateSelectionStatus();
          clearOverlays();
          return;
        }
        if (hit.kind === 'seg' && hit.seg && hit.seg.el) {
          pushHistory(box);
          if (hit.seg.arrowHead && hit.seg.arrowHead.el) hit.seg.arrowHead.el.remove();
          hit.seg.el.remove();
          state.selectedItems = [];
          updateSelectionStatus();
          clearOverlays();
          return;
        }
        if (hit.kind === 'text' && hit.textEl) {
          pushHistory(box);
          hit.textEl.remove();
          state.selectedItems = [];
          updateSelectionStatus();
          clearOverlays();
        }
      }
    });

    box.addEventListener('pointermove', e => {
      if (!state.editing) return;
      const { svg } = ensureFigureSVG(box);
      const rawPt = clientToSVG(svg, e.clientX, e.clientY);

      if (!dragState) {
        const allowMid = state.tool === 'point' || state.tool === 'connect' || state.tool === 'seg' || state.tool === 'vec';
        const hit = hitTestPrecise(box, rawPt, allowMid, e.target);
        box.style.cursor = hit.kind !== 'free' ? 'pointer' : 'crosshair';
        return;
      }

      if (dragState.mode === 'vertex') {
        const sn = snapDrawPoint(box, rawPt, null, e.shiftKey, dragState.vRef);
        moveVertexRefs(dragState.vRef, sn.x, sn.y);
        dragState.moved = true;
        renderSelectedHighlights(box);
      } else if (dragState.mode === 'segMove') {
        const dx = rawPt.x - dragState.last.x, dy = rawPt.y - dragState.last.y;
        if (Math.hypot(dx, dy) > 0.4) dragState.moved = true;
        dragState.last = rawPt;
        moveVertexRefs(dragState.seg.a, dragState.seg.a.x + dx, dragState.seg.a.y + dy);
        moveVertexRefs(dragState.seg.b, dragState.seg.b.x + dx, dragState.seg.b.y + dy);
        renderSelectedHighlights(box);
      } else if (dragState.mode === 'multiMove') {
        const dx = rawPt.x - dragState.last.x, dy = rawPt.y - dragState.last.y;
        if (Math.hypot(dx, dy) > 0.4) dragState.moved = true;
        dragState.last = rawPt;
        dragState.targets.uniqueVerts.forEach(v => moveVertexRefs(v, v.x + dx, v.y + dy));
        dragState.targets.uniqueTexts.forEach(tx => {
          if (tx.tagName.toLowerCase() === 'text') {
            tx.setAttribute('x', parseFloat(tx.getAttribute('x')) + dx);
            tx.setAttribute('y', parseFloat(tx.getAttribute('y')) + dy);
          } else {
            translateElement(tx, dx, dy);
          }
        });
        dragState.targets.uniqueGroups.forEach(gr => translateElement(gr, dx, dy));
        renderSelectedHighlights(box);
      } else if (dragState.mode === 'compMove') {
        const dx = rawPt.x - dragState.last.x, dy = rawPt.y - dragState.last.y;
        dragState.last = rawPt;
        dragState.verts.forEach(v => moveVertexRefs(v, v.x + dx, v.y + dy));
        renderSelectedHighlights(box);
      } else if (dragState.mode === 'textMove') {
        const dx = rawPt.x - dragState.last.x, dy = rawPt.y - dragState.last.y;
        dragState.last = rawPt;
        if (dragState.el.tagName.toLowerCase() === 'text') {
          dragState.el.setAttribute('x', parseFloat(dragState.el.getAttribute('x')) + dx);
          dragState.el.setAttribute('y', parseFloat(dragState.el.getAttribute('y')) + dy);
        } else {
          translateElement(dragState.el, dx, dy);
        }
        renderSelectedHighlights(box);
      } else if (dragState.mode === 'elDrag') {
        const dx = rawPt.x - dragState.last.x, dy = rawPt.y - dragState.last.y;
        dragState.last = rawPt;
        translateElement(dragState.el, dx, dy);
      } else if (dragState.mode === 'panAll') {
        const dx = rawPt.x - dragState.last.x, dy = rawPt.y - dragState.last.y;
        dragState.last = rawPt;
        Array.from(svg.children).forEach(ch => {
          if (!ch.classList.contains('ttn-fe-ui-only')) translateElement(ch, dx, dy);
        });
      } else if (dragState.mode === 'segDrag') {
        const sn = snapDrawPoint(box, rawPt, dragState.start, e.shiftKey);
        dragState.el.setAttribute('x2', sn.x);
        dragState.el.setAttribute('y2', sn.y);
        if (dragState.headEl) {
          dragState.headEl.setAttribute('points', computeArrowPoints(dragState.start, sn, 'end', 10, 0.38));
        }
      } else if (dragState.mode === 'ink') {
        dragState.pts.push(rawPt);
        dragState.el.setAttribute('d', dragState.el.getAttribute('d') + ' L ' + rawPt.x.toFixed(1) + ' ' + rawPt.y.toFixed(1));
      }
    });

    box.addEventListener('pointerup', e => {
      if (!dragState) return;
      const { svg, layer } = ensureFigureSVG(box);
      const rawPt = clientToSVG(svg, e.clientX, e.clientY);

      if (dragState.mode === 'segMove' && !dragState.moved && dragState.seg && dragState.seg.el) {
        const el = dragState.seg.el;
        if (el.getAttribute('stroke-dasharray')) el.removeAttribute('stroke-dasharray');
        else el.setAttribute('stroke-dasharray', '5,4');
      } else if (dragState.mode === 'segDrag') {
        const sn = snapDrawPoint(box, rawPt, dragState.start, e.shiftKey);
        if (dist(dragState.start, sn) > 4) {
          pushHistory(box);
          createSegObj(box, dragState.start, sn, dragState.isVec ? true : undefined);
          state.pendingPts = [];
          state.selectedItems = [];
          updateSelectionStatus();
          clearOverlays();
        }
      } else if (dragState.mode === 'ink') {
        const pts = dragState.pts;
        clearOverlays();
        if (pts.length > 2) {
          pushHistory(box);
          const g = svgEl('g', { id: uid(), 'data-fe-type': 'ink' });
          const d = pts.map((p, idx) => (idx === 0 ? 'M ' : 'L ') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' ');
          const pa = svgEl('path', {
            d, fill: 'none', stroke: state.color, 'stroke-width': state.width,
            'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'data-fe-ink': '1'
          });
          if (state.dash) pa.setAttribute('stroke-dasharray', '5,4');
          g.appendChild(pa);
          layer.appendChild(g);
        }
      }
      dragState = null;
    });
  }

  function deleteSelectedItems() {
    const box = getActiveBox();
    if (!box || !state.selectedItems.length) return;
    pushHistory(box);
    state.selectedItems.forEach(sel => {
      if (sel.kind === 'seg' && sel.seg && sel.seg.el) {
        if (sel.seg.arrowHead && sel.seg.arrowHead.el) sel.seg.arrowHead.el.remove();
        sel.seg.el.remove();
      } else if (sel.kind === 'text' && sel.textEl) {
        sel.textEl.remove();
      } else if (sel.kind === 'group' && sel.groupEl) {
        sel.groupEl.remove();
      } else if (sel.kind === 'vertex' && sel.vRef) {
        sel.vRef.refs.forEach(r => {
          if (r.endKey === 'point' || r.endKey === 'circle') r.el.remove();
        });
      }
    });
    state.selectedItems = [];
    updateSelectionStatus();
    clearOverlays();
  }

  function setEditingMode(on) {
    state.editing = on;
    document.body.classList.toggle('ttn-fe-editing', on);
    setPanelVisible(on);
    document.querySelectorAll('button').forEach(btn => {
      if (!btn.closest('#ttn-fe-panel') && btn.textContent && btn.textContent.includes('Chỉnh sửa hình')) {
        btn.style.background = on ? '#dbeafe' : '';
        btn.style.borderColor = on ? '#2563eb' : '';
        btn.style.color = on ? '#1d4ed8' : '';
      }
    });
    if (on) {
      hideLegacyEditor();
      upgradeAllFigures();
      document.querySelectorAll('.figure-box').forEach(b => {
        ensureFigureSVG(b);
        bindFigureBox(b);
      });
      getActiveBox();
    } else {
      state.selectedItems = [];
      state.pendingPts = [];
      updateSelectionStatus();
      clearOverlays();
    }
  }

  function bindToolbarButtons() {
    hideLegacyEditor();
    upgradeAllFigures();
    window.toggleFigEditor = () => setEditingMode(!state.editing);
    document.querySelectorAll('button').forEach(btn => {
      if (btn.closest('#ttn-fe-panel')) return;
      const label = btn.textContent || '';
      if (label.includes('Chỉnh sửa hình')) {
        btn.onclick = e => { e.preventDefault(); setEditingMode(!state.editing); };
      } else if ((label.includes('Tải PDF') || label.includes('Tải bản in')) && !btn.dataset.fePdfBound) {
        btn.dataset.fePdfBound = '1';
        btn.addEventListener('click', () => { if (state.editing) setEditingMode(false); });
      }
    });
  }

  bindToolbarButtons();
  document.addEventListener('DOMContentLoaded', bindToolbarButtons);
  window.addEventListener('load', bindToolbarButtons);
  if (typeof MutationObserver !== 'undefined' && document.body) {
    new MutationObserver(() => hideLegacyEditor()).observe(document.body, { childList: true, subtree: false });
  }

  document.addEventListener('keydown', e => {
    if (!state.editing || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undoActive(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelectedItems(); }
    else if (e.key === 'Escape') {
      state.pendingPts = [];
      state.selectedItems = [];
      updateSelectionStatus();
      clearOverlays();
      setTool('select');
    }
    else if (e.key.toLowerCase() === 'v') setTool('select');
    else if (e.key.toLowerCase() === 'h') setTool('comp');
    else if (e.key.toLowerCase() === 's') setTool('seg');
    else if (e.key.toLowerCase() === 'w') setTool('vec');
    else if (e.key.toLowerCase() === 'n') setTool('connect');
    else if (e.key.toLowerCase() === 'p') setTool('point');
    else if (e.key.toLowerCase() === 'd') setTool('dup');
    else if (e.key.toLowerCase() === 'r') setTool('right');
    else if (e.key.toLowerCase() === 'a') setTool('angle');
    else if (e.key.toLowerCase() === 'k') setTool('tick');
    else if (e.key.toLowerCase() === 't') setTool('text');
    else if (e.key.toLowerCase() === 'i') setTool('ink');
    else if (e.key.toLowerCase() === 'e') setTool('eraser');
  });
})();
