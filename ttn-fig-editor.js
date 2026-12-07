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
    customPivot: null,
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
  const rotPt = (x, y, cx, cy, rad) => {
    const c = Math.cos(rad), s = Math.sin(rad);
    return {
      x: cx + (x - cx) * c - (y - cy) * s,
      y: cy + (x - cx) * s + (y - cy) * c
    };
  };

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
    'bottom:14px !important',
    'right:14px !important',
    'left:auto !important',
    'top:auto !important',
    'width:338px !important',
    'max-width:94vw !important',
    'z-index:9999 !important',
    'background:#ffffff !important',
    'border:1px solid #cbd5e1 !important',
    'border-radius:10px !important',
    'box-shadow:0 10px 30px rgba(15,23,42,0.20) !important',
    'padding:8px 10px !important',
    'display:none !important',
    'flex-direction:column !important',
    'gap:5px !important',
    'font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif !important',
    'font-size:12px !important',
    'line-height:1.32 !important',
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
  const toolHint = hEl('div', 'margin-bottom:2px !important;color:#334155 !important;', '• Chọn/Kéo: kéo đỉnh, cạnh, đỉnh cong, góc ảnh, nút xoay ↻; click cạnh đổi liền ↔ đứt');
  const selStatus = hEl('div', 'font-weight:600 !important;color:#475569 !important;margin:0 !important;', '• Giữ Ctrl + Click chọn nhiều đối tượng; Ctrl + V dán ảnh trực tiếp');
  guide.append(toolHint, selStatus);

  function updateToolHint() {
    const hints = {
      select: '• Chọn/Kéo: kéo đỉnh, cạnh, đỉnh cong, góc ảnh, nút xoay ↻; click cạnh đổi liền ↔ đứt',
      comp: '• Kéo khối: kéo bất kì cạnh/điểm nào để di chuyển toàn bộ khối liên thông',
      rotate: '• Xoay hình: chọn đối tượng (hoặc trống để xoay cả hình) rồi kéo xoay; giữ Shift khóa 15°',
      seg: '• Vẽ đoạn thẳng: kéo thả hoặc bấm 2 điểm (giữ Shift khóa góc 45°)',
      vec: '• Vẽ vectơ: kéo thả hoặc bấm 2 điểm để vẽ vectơ liền đầu mũi tên',
      curve1: '• Cong 1 đoạn: bấm/kéo điểm đầu → điểm cuối → di chuột uốn độ cong & bấm chốt',
      curvem: '• Cong nhiều đoạn: bấm các điểm uốn liên tiếp; nhấp đúp hoặc nhấn Enter để kết thúc',
      connect: '• Nối 2 điểm: bấm điểm 1 rồi bấm điểm 2 để nối đoạn thẳng',
      point: '• Thêm điểm: bấm lên đỉnh, trung điểm, giao điểm hoặc cạnh để thêm điểm',
      dup: '• Chép cạnh: bấm lên cạnh bất kỳ để nhân bản cạnh song song',
      right: '• Góc vuông: bấm vào đỉnh góc hoặc bấm 3 điểm A → Đỉnh → C',
      angle: '• Cung góc: bấm vào đỉnh góc hoặc bấm 3 điểm A → Đỉnh → C',
      tick: '• Ký hiệu cạnh: bấm lên cạnh để gắn/đổi ký hiệu |, ||, |||, ×, ▸',
      text: '• Thêm nhãn: bấm vị trí đặt nhãn/vectơ/công thức; bấm đúp chữ cũ để sửa',
      ink: '• Bút vẽ tay: giữ chuột vẽ nét tự do Scrble Ink',
      eraser: '• Xóa đối tượng: bấm trực tiếp lên điểm, cạnh, nét cong, ảnh hoặc nhãn để xóa'
    };
    toolHint.textContent = hints[state.tool] || hints.select;
  }

  function updateSelectionStatus() {
    const n = state.selectedItems.length;
    if (n === 0) {
      selStatus.textContent = '• Giữ Ctrl + Click chọn nhiều đối tượng; Ctrl + V dán ảnh trực tiếp';
      selStatus.style.setProperty('color', '#475569', 'important');
    } else if (n === 1) {
      selStatus.textContent = '• Đang chọn 1 đối tượng (Kéo nút ↻ để xoay, Ctrl+Click chọn thêm)';
      selStatus.style.setProperty('color', '#1d4ed8', 'important');
    } else {
      selStatus.textContent = '• Đang chọn ' + n + ' đối tượng (Kéo để dời, nút ↻ để xoay chung, Del xóa)';
      selStatus.style.setProperty('color', '#059669', 'important');
    }
  }

  const grid = hEl('div', 'display:grid !important;grid-template-columns:1fr 1fr !important;gap:4px !important;');
  const BTN_BASE = 'display:inline-flex !important;align-items:center !important;justify-content:center !important;gap:4px !important;padding:4px 5px !important;border-radius:6px !important;border:1px solid #cbd5e1 !important;background:#ffffff !important;color:#1e293b !important;font-family:inherit !important;font-weight:600 !important;font-size:11.5px !important;cursor:pointer !important;white-space:nowrap !important;margin:0 !important;';
  const BTN_ACTIVE = 'display:inline-flex !important;align-items:center !important;justify-content:center !important;gap:4px !important;padding:4px 5px !important;border-radius:6px !important;border:1px solid #2563eb !important;background:#2563eb !important;color:#ffffff !important;font-family:inherit !important;font-weight:600 !important;font-size:11.5px !important;cursor:pointer !important;white-space:nowrap !important;margin:0 !important;';
  const PILL_BASE = 'padding:3px 6px !important;border-radius:5px !important;border:1px solid #cbd5e1 !important;background:#f8fafc !important;color:#1e293b !important;font-family:inherit !important;font-size:11px !important;font-weight:600 !important;cursor:pointer !important;margin:0 !important;';
  const PILL_ACTIVE = 'padding:3px 6px !important;border-radius:5px !important;border:1px solid #2563eb !important;background:#dbeafe !important;color:#1d4ed8 !important;font-family:inherit !important;font-size:11px !important;font-weight:600 !important;cursor:pointer !important;margin:0 !important;';

  const toolDefs = [
    ['select', '↖ Chọn/Kéo', 'Chọn/kéo/xoay đối tượng; giữ Ctrl+Click chọn nhiều đối tượng (V)'],
    ['comp', '✥ Kéo khối', 'Kéo bất kì cạnh/điểm nào để di chuyển toàn bộ khối liên thông (H)'],
    ['rotate', '↻ Xoay hình', 'Xoay bất kỳ đối tượng nào hoặc cả hình vẽ; giữ Shift khóa 15° (O)'],
    ['seg', '✎ Vẽ đoạn thẳng', 'Kéo thả hoặc bấm 2 điểm để vẽ đoạn thẳng (S)'],
    ['vec', '↗ Vẽ vectơ', 'Kéo thả hoặc bấm 2 điểm để vẽ vectơ liền đầu mũi tên (W)'],
    ['curve1', '◠ Cong 1 đoạn', 'Bấm 2 đầu mút rồi di chuột chỉnh độ cong 1 nhịp (C)'],
    ['curvem', '〰 Cong nhiều đoạn', 'Bấm nhiều điểm uốn liên tiếp; nhấp đúp hoặc Enter để xong (M)'],
    ['connect', '+ Nối 2 điểm', 'Bấm điểm 1 rồi bấm điểm 2 để nối đoạn thẳng (N)'],
    ['point', '📍 Thêm điểm', 'Bấm lên đỉnh, trung điểm, giao điểm hoặc cạnh để thêm điểm (P)'],
    ['dup', '📋 Chép cạnh', 'Bấm lên cạnh bất kỳ để nhân bản cạnh song song (D)'],
    ['right', '∟ Góc vuông', 'Bấm vào đỉnh góc hoặc bấm 3 điểm A → Đỉnh → C (R)'],
    ['angle', '∠ Cung góc', 'Bấm vào đỉnh góc hoặc bấm 3 điểm A → Đỉnh → C (A)'],
    ['tick', '| Ký hiệu cạnh', 'Bấm lên cạnh để gắn/đổi ký hiệu |, ||, |||, ×, ▸ (K)'],
    ['text', 'T Thêm nhãn', 'Bấm vị trí đặt nhãn/vectơ/công thức; bấm đúp chữ cũ để sửa (T)'],
    ['ink', '✒ Bút vẽ tay', 'Vẽ nét tự do Scrble Ink (I)'],
    ['eraser', '⌫ Xóa đối tượng', 'Bấm trực tiếp lên điểm, cạnh, nét cong, ảnh hoặc nhãn để xóa (E)']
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

  const ROW_CSS = 'display:flex !important;align-items:center !important;justify-content:space-between !important;gap:4px !important;flex-wrap:wrap !important;padding-top:4px !important;border-top:1px solid #e2e8f0 !important;';

  // Hàng ảnh & xóa chọn
  const imgRow = hEl('div', ROW_CSS);
  const fileInp = hEl('input', 'display:none !important;');
  fileInp.type = 'file';
  fileInp.accept = 'image/*';
  fileInp.addEventListener('change', () => {
    const file = fileInp.files && fileInp.files[0];
    if (file) insertImageFromFile(file);
    fileInp.value = '';
  });

  const importImgBtn = hEl('button', PILL_ACTIVE, '🖼️ Nhập ảnh');
  importImgBtn.type = 'button';
  importImgBtn.title = 'Chọn file ảnh từ máy tính chèn vào hình';
  importImgBtn.addEventListener('click', () => fileInp.click());

  const pasteImgBtn = hEl('button', PILL_BASE, '📋 Dán ảnh');
  pasteImgBtn.type = 'button';
  pasteImgBtn.title = 'Dán ảnh từ bộ nhớ tạm (Ctrl + V)';
  pasteImgBtn.addEventListener('click', pasteImageFromClipboard);

  const delSelBtn = hEl('button', PILL_BASE, '✖ Xóa chọn');
  delSelBtn.type = 'button';
  delSelBtn.title = 'Xóa tất cả đối tượng đang chọn (Delete)';
  delSelBtn.addEventListener('click', deleteSelectedItems);
  imgRow.append(fileInp, importImgBtn, pasteImgBtn, delSelBtn);

  // Hàng hình mẫu
  const shapeRow = hEl('div', ROW_CSS);
  const shapeLbl = hEl('span', 'font-size:11px !important;font-weight:700 !important;color:#334155 !important;', '📐 Hình:');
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

  const dashBtn = hEl('button', PILL_BASE, 'Nét: Liền');
  dashBtn.type = 'button';
  dashBtn.addEventListener('click', () => {
    state.dash = !state.dash;
    dashBtn.textContent = state.dash ? 'Nét: Đứt' : 'Nét: Liền';
    dashBtn.style.cssText = state.dash ? PILL_ACTIVE : PILL_BASE;
    applyStyleToSelected();
  });
  shapeRow.append(shapeLbl, shapeSel, insertShapeBtn, dashBtn);

  // Hàng kiểu nét & màu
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

  // Hàng tiện ích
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
  panel.append(head, guide, grid, imgRow, shapeRow, styleRow, utilRow);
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
    if (state.tool === 'curvem' && state.pendingPts.length >= 2 && t !== 'curvem') {
      const box = getActiveBox();
      if (box) {
        pushHistory(box);
        createMultiCurveObj(box, state.pendingPts, false);
      }
    }
    state.tool = t;
    state.pendingPts = [];
    state.customPivot = null;
    if (t !== 'select' && t !== 'rotate') state.selectedItems = [];
    Object.keys(toolBtns).forEach(k => {
      toolBtns[k].style.cssText = k === t ? BTN_ACTIVE : BTN_BASE;
    });
    updateSubOptLabel();
    updateToolHint();
    updateSelectionStatus();
    clearOverlays();
    const box = getActiveBox();
    if (box && (t === 'select' || t === 'rotate')) renderSelectedHighlights(box);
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
    state.customPivot = null;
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

  // ===== HỖ TRỢ NÉT CONG 1 ĐOẠN & NHIỀU ĐOẠN =====
  function buildSingleCurvePath(p0, pApex, p2) {
    const cx = 2 * pApex.x - 0.5 * (p0.x + p2.x);
    const cy = 2 * pApex.y - 0.5 * (p0.y + p2.y);
    return {
      d: 'M ' + p0.x.toFixed(2) + ' ' + p0.y.toFixed(2) +
         ' Q ' + cx.toFixed(2) + ' ' + cy.toFixed(2) + ' ' + p2.x.toFixed(2) + ' ' + p2.y.toFixed(2),
      tangentFrom: { x: cx, y: cy },
      tangentTo: p2
    };
  }

  function buildMultiCurvePath(pts, closed) {
    if (!pts || pts.length < 2) return { d: '', tangentFrom: { x: 0, y: 0 }, tangentTo: { x: 0, y: 0 } };
    if (pts.length === 2) {
      return {
        d: 'M ' + pts[0].x.toFixed(2) + ' ' + pts[0].y.toFixed(2) + ' L ' + pts[1].x.toFixed(2) + ' ' + pts[1].y.toFixed(2),
        tangentFrom: pts[0],
        tangentTo: pts[1]
      };
    }
    const n = pts.length;
    const segCount = closed ? n : n - 1;
    let d = 'M ' + pts[0].x.toFixed(2) + ' ' + pts[0].y.toFixed(2);
    let lastC2 = pts[n - 2], lastP = pts[n - 1];
    for (let i = 0; i < segCount; i++) {
      const p0 = closed ? pts[(i - 1 + n) % n] : pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const p3 = closed ? pts[(i + 2) % n] : pts[Math.min(n - 1, i + 2)];
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = p2.y - (p3.y - p1.y) / 6;
      d += ' C ' + c1x.toFixed(2) + ' ' + c1y.toFixed(2) + ', ' +
                 c2x.toFixed(2) + ' ' + c2y.toFixed(2) + ', ' +
                 p2.x.toFixed(2) + ' ' + p2.y.toFixed(2);
      lastC2 = { x: c2x, y: c2y };
      lastP = p2;
    }
    return { d, tangentFrom: lastC2, tangentTo: lastP };
  }

  function syncCurveGroup(g) {
    if (!g) return;
    const kind = g.dataset.curveKind || 'curve1';
    const closed = g.dataset.closed === '1';
    let pts = [];
    try { pts = JSON.parse(g.dataset.curvePts || '[]'); } catch (_) {}
    if (pts.length < 2) return;
    const info = (kind === 'curve1' && pts.length === 3)
      ? buildSingleCurvePath(pts[0], pts[1], pts[2])
      : buildMultiCurvePath(pts, closed);
    const pa = g.querySelector('path[data-fe-curve]');
    if (pa) pa.setAttribute('d', info.d);
    const ah = g.querySelector('polygon[data-fe-arrowhead]');
    if (ah) {
      const from = dist(info.tangentFrom, info.tangentTo) > 0.5 ? info.tangentFrom : pts[pts.length - 2];
      ah.setAttribute('points', computeArrowPoints(from, info.tangentTo, 'end', 10, 0.38));
    }
  }

  function createSingleCurveObj(box, p0, pApex, p2) {
    const { layer } = ensureFigureSVG(box);
    const pts = [{ x: p0.x, y: p0.y }, { x: pApex.x, y: pApex.y }, { x: p2.x, y: p2.y }];
    const g = svgEl('g', {
      id: uid(),
      'data-fe-type': 'curve',
      'data-curve-kind': 'curve1',
      'data-curve-pts': JSON.stringify(pts)
    });
    const pa = svgEl('path', {
      d: '',
      fill: 'none',
      stroke: state.color,
      'stroke-width': state.width,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'data-fe-curve': '1'
    });
    if (state.dash) pa.setAttribute('stroke-dasharray', '5,4');
    g.appendChild(pa);
    if (state.arrow) {
      g.appendChild(svgEl('polygon', { points: '0,0 0,0 0,0', fill: state.color, 'data-fe-arrowhead': 'end' }));
    }
    layer.appendChild(g);
    syncCurveGroup(g);
    return g;
  }

  function createMultiCurveObj(box, pts, closed) {
    const { layer } = ensureFigureSVG(box);
    const cleanPts = pts.map(p => ({ x: p.x, y: p.y }));
    const g = svgEl('g', {
      id: uid(),
      'data-fe-type': 'curve',
      'data-curve-kind': 'curvem',
      'data-closed': closed ? '1' : '0',
      'data-curve-pts': JSON.stringify(cleanPts)
    });
    const pa = svgEl('path', {
      d: '',
      fill: 'none',
      stroke: state.color,
      'stroke-width': state.width,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'data-fe-curve': '1'
    });
    if (state.dash) pa.setAttribute('stroke-dasharray', '5,4');
    g.appendChild(pa);
    if (state.arrow && !closed) {
      g.appendChild(svgEl('polygon', { points: '0,0 0,0 0,0', fill: state.color, 'data-fe-arrowhead': 'end' }));
    }
    layer.appendChild(g);
    syncCurveGroup(g);
    return g;
  }

  // ===== HỖ TRỢ NHẬP & DÁN ẢNH =====
  function insertImageDataURL(dataUrl) {
    const box = getActiveBox();
    if (!box) return;
    const { svg, layer } = ensureFigureSVG(box);
    const vb = svg.viewBox.baseVal;
    const vbW = (vb && vb.width) ? vb.width : 420;
    const vbH = (vb && vb.height) ? vb.height : 260;

    const img = new Image();
    img.onload = () => {
      const natW = img.naturalWidth || 160;
      const natH = img.naturalHeight || 120;
      const maxW = vbW * 0.48;
      const maxH = vbH * 0.58;
      const scale = Math.min(maxW / natW, maxH / natH, 1.5);
      const w = Math.max(28, natW * scale);
      const h = Math.max(24, natH * scale);
      const x = (vbW - w) * 0.5;
      const y = (vbH - h) * 0.5;

      pushHistory(box);
      const g = svgEl('g', {
        id: uid(),
        'data-fe-type': 'image',
        'data-x': x.toFixed(2),
        'data-y': y.toFixed(2),
        'data-w': w.toFixed(2),
        'data-h': h.toFixed(2),
        'data-rot': '0'
      });
      const svgImg = svgEl('image', {
        href: dataUrl,
        x: x.toFixed(2),
        y: y.toFixed(2),
        width: w.toFixed(2),
        height: h.toFixed(2),
        preserveAspectRatio: 'none'
      });
      svgImg.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', dataUrl);
      g.appendChild(svgImg);
      layer.appendChild(g);

      setTool('select');
      state.selectedItems = [{ kind: 'image', imgEl: g, pt: { x: x + w / 2, y: y + h / 2 } }];
      updateSelectionStatus();
      renderSelectedHighlights(box);
    };
    img.src = dataUrl;
  }

  function insertImageFromFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') insertImageDataURL(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function pasteImageFromClipboard() {
    if (navigator.clipboard && navigator.clipboard.read) {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find(t => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            insertImageFromFile(new File([blob], 'paste.png', { type: imgType }));
            return;
          }
        }
      } catch (_) {}
    }
    selStatus.textContent = '• Hãy nhấn tổ hợp phím Ctrl + V để dán ảnh từ bộ nhớ tạm';
    selStatus.style.setProperty('color', '#d97706', 'important');
  }

  document.addEventListener('paste', e => {
    if (!state.editing) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          insertImageFromFile(file);
          return;
        }
      }
    }
  });

  function syncImageGroup(g) {
    if (!g) return;
    const x = parseFloat(g.dataset.x) || 0;
    const y = parseFloat(g.dataset.y) || 0;
    const w = parseFloat(g.dataset.w) || 60;
    const h = parseFloat(g.dataset.h) || 60;
    const rot = parseFloat(g.dataset.rot) || 0;
    const cx = x + w * 0.5, cy = y + h * 0.5;
    const im = g.querySelector('image');
    if (im) {
      im.setAttribute('x', x.toFixed(2));
      im.setAttribute('y', y.toFixed(2));
      im.setAttribute('width', w.toFixed(2));
      im.setAttribute('height', h.toFixed(2));
      if (Math.abs(rot) > 0.05) {
        im.setAttribute('transform', 'rotate(' + rot.toFixed(2) + ' ' + cx.toFixed(2) + ' ' + cy.toFixed(2) + ')');
      } else {
        im.removeAttribute('transform');
      }
    }
  }

  function getImageCorners(g) {
    const x = parseFloat(g.dataset.x) || 0;
    const y = parseFloat(g.dataset.y) || 0;
    const w = parseFloat(g.dataset.w) || 60;
    const h = parseFloat(g.dataset.h) || 60;
    const rot = (parseFloat(g.dataset.rot) || 0) * Math.PI / 180;
    const cx = x + w * 0.5, cy = y + h * 0.5;
    return [
      rotPt(x, y, cx, cy, rot),
      rotPt(x + w, y, cx, cy, rot),
      rotPt(x + w, y + h, cx, cy, rot),
      rotPt(x, y + h, cx, cy, rot)
    ];
  }

  // ===== TRÍCH XUẤT HÌNH HỌC =====
  function extractGeometry(box) {
    const { svg } = ensureFigureSVG(box);
    const vertices = [];
    const segments = [];
    const texts = [];
    const curves = [];
    const images = [];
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

    svg.querySelectorAll('g[data-fe-type="curve"]').forEach(gc => {
      if (gc.closest('.ttn-fe-ui-only')) return;
      let pts = [];
      try { pts = JSON.parse(gc.dataset.curvePts || '[]'); } catch (_) {}
      const pa = gc.querySelector('path[data-fe-curve]');
      if (pts.length >= 2 && pa) {
        curves.push({ el: gc, pathEl: pa, pts, kind: gc.dataset.curveKind || 'curve1' });
      }
    });

    svg.querySelectorAll('g[data-fe-type="image"]').forEach(gi => {
      if (gi.closest('.ttn-fe-ui-only')) return;
      images.push({
        el: gi,
        x: parseFloat(gi.dataset.x) || 0,
        y: parseFloat(gi.dataset.y) || 0,
        w: parseFloat(gi.dataset.w) || 60,
        h: parseFloat(gi.dataset.h) || 60,
        rot: parseFloat(gi.dataset.rot) || 0
      });
    });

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
      if (pa.closest('.ttn-fe-ui-only') || pa.dataset.feInk || pa.dataset.feSymbol || pa.dataset.feVecArrow || pa.dataset.feCurve) return;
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
    return { vertices, segments, midpoints, intersections, texts, curves, images };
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

  function hitTestCurvePath(pa, rawPt, thresh) {
    try {
      const len = pa.getTotalLength();
      if (!len || !Number.isFinite(len)) return null;
      const steps = Math.max(18, Math.min(90, Math.ceil(len / 5)));
      let best = null, bestD = thresh;
      for (let i = 0; i <= steps; i++) {
        const pt = pa.getPointAtLength((len * i) / steps);
        const d = Math.hypot(rawPt.x - pt.x, rawPt.y - pt.y);
        if (d < bestD) { bestD = d; best = { x: pt.x, y: pt.y }; }
      }
      return best;
    } catch (_) {
      return null;
    }
  }

  function hitTestPrecise(box, rawPt, allowMidInter, targetEl) {
    const { svg } = ensureFigureSVG(box);
    const scale = getPxToSvgRatio(svg);
    const geom = extractGeometry(box);

    // 0. Kiểm tra tay nắm của đối tượng đang chọn (đỉnh cong, góc ảnh, nút xoay, tâm xoay)
    if (state.tool === 'select' || state.tool === 'rotate') {
      const uiInfo = computeSelectionBoxAndHandles(box);
      if (uiInfo) {
        if (state.tool === 'rotate' && dist(rawPt, uiInfo.pivot) <= 7.5 * scale) {
          return { kind: 'rotPivot', pt: uiInfo.pivot };
        }
        if (dist(rawPt, uiInfo.rotKnob) <= 7.5 * scale) {
          return { kind: 'rotKnob', pt: uiInfo.rotKnob, pivot: uiInfo.pivot };
        }
      }
      if (state.tool === 'select') {
        for (const it of state.selectedItems) {
          if (it.kind === 'curve' && it.curveEl) {
            let pts = [];
            try { pts = JSON.parse(it.curveEl.dataset.curvePts || '[]'); } catch (_) {}
            for (let k = 0; k < pts.length; k++) {
              if (dist(rawPt, pts[k]) <= 6.5 * scale) {
                return { kind: 'curveHandle', curveEl: it.curveEl, handleIdx: k, pt: pts[k] };
              }
            }
          } else if (it.kind === 'image' && it.imgEl) {
            const corners = getImageCorners(it.imgEl);
            for (let k = 0; k < 4; k++) {
              if (dist(rawPt, corners[k]) <= 6.5 * scale) {
                return { kind: 'imgCorner', imgEl: it.imgEl, cornerIdx: k, pt: corners[k] };
              }
            }
          }
        }
      }
    }

    // 1. Đầu mũi tên vectơ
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

    // 2. Đỉnh / điểm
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

    // 3. Đoạn thẳng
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

    // 4. Nét cong 1 đoạn / nhiều đoạn
    for (let i = geom.curves.length - 1; i >= 0; i--) {
      const c = geom.curves[i];
      const hitPt = hitTestCurvePath(c.pathEl, rawPt, 6 * scale);
      if (hitPt) return { kind: 'curve', curveEl: c.el, pt: hitPt };
    }

    // 5. Nhãn chữ / vectơ
    for (const t of geom.texts) {
      try {
        const bb = t.el.getBBox();
        if (rawPt.x >= bb.x - 2 && rawPt.x <= bb.x + bb.width + 2 && rawPt.y >= bb.y - 2 && rawPt.y <= bb.y + bb.height + 2) {
          return { kind: 'text', pt: rawPt, textEl: t.el };
        }
      } catch (_) {}
    }

    // 6. Ký hiệu / nét vẽ tay
    if (targetEl) {
      const grp = targetEl.closest('g[data-fe-type="symbol"], g[data-fe-type="circle"], g[data-fe-type="ink"]');
      if (grp) return { kind: 'group', pt: rawPt, groupEl: grp };
    }

    // 7. Ảnh đã import / dán
    for (let i = geom.images.length - 1; i >= 0; i--) {
      const im = geom.images[i];
      const cx = im.x + im.w * 0.5, cy = im.y + im.h * 0.5;
      const loc = rotPt(rawPt.x, rawPt.y, cx, cy, -(im.rot * Math.PI) / 180);
      if (loc.x >= im.x && loc.x <= im.x + im.w && loc.y >= im.y && loc.y <= im.y + im.h) {
        return { kind: 'image', imgEl: im.el, pt: rawPt };
      }
    }

    return { kind: 'free', pt: rawPt };
  }

  function isSameHit(a, b) {
    if (!a || !b || a.kind !== b.kind) return false;
    if (a.kind === 'vertex') return a.vRef === b.vRef || dist(a.pt, b.pt) < 2;
    if (a.kind === 'seg') return a.seg === b.seg || a.seg.el === b.seg.el;
    if (a.kind === 'curve') return a.curveEl === b.curveEl;
    if (a.kind === 'image') return a.imgEl === b.imgEl;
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

  function computeSelectionBoxAndHandles(box) {
    if (!state.selectedItems.length) return null;
    const { svg } = ensureFigureSVG(box);
    const scale = getPxToSvgRatio(svg);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const expand = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    };

    state.selectedItems.forEach(hit => {
      if (!hit || hit.kind === 'free') return;
      if (hit.kind === 'vertex' || hit.kind === 'mid' || hit.kind === 'inter') {
        const p = hit.vRef || hit.pt;
        expand(p.x - 4, p.y - 4);
        expand(p.x + 4, p.y + 4);
      } else if (hit.kind === 'seg' && hit.seg) {
        expand(hit.seg.a.x, hit.seg.a.y);
        expand(hit.seg.b.x, hit.seg.b.y);
      } else if (hit.kind === 'curve' && hit.curveEl) {
        try {
          const bb = hit.curveEl.getBBox();
          expand(bb.x, bb.y);
          expand(bb.x + bb.width, bb.y + bb.height);
        } catch (_) {}
      } else if (hit.kind === 'image' && hit.imgEl) {
        getImageCorners(hit.imgEl).forEach(c => expand(c.x, c.y));
      } else if ((hit.kind === 'text' && hit.textEl) || (hit.kind === 'group' && hit.groupEl)) {
        const target = hit.textEl || hit.groupEl;
        try {
          const bb = target.getBBox();
          expand(bb.x, bb.y);
          expand(bb.x + bb.width, bb.y + bb.height);
        } catch (_) {}
      }
    });

    if (!Number.isFinite(minX)) return null;
    const pad = 4 * scale;
    minX -= pad; minY -= pad; maxX += pad; maxY += pad;
    const pivot = state.customPivot || { x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5 };
    const rotKnob = { x: (minX + maxX) * 0.5, y: minY - 18 * scale };
    return { minX, minY, maxX, maxY, pivot, rotKnob, scale };
  }

  function renderSelectedHighlights(box) {
    const { uiLayer } = ensureFigureSVG(box);
    uiLayer.querySelectorAll('.ttn-fe-hl').forEach(n => n.remove());
    if (!state.selectedItems.length) {
      if (state.tool === 'rotate') {
        const { svg } = ensureFigureSVG(box);
        const vb = svg.viewBox.baseVal;
        const cx = (vb && vb.width ? vb.width : 400) * 0.5;
        const cy = (vb && vb.height ? vb.height : 250) * 0.5;
        const pv = state.customPivot || { x: cx, y: cy };
        uiLayer.appendChild(svgEl('circle', { class: 'ttn-fe-hl', cx: pv.x, cy: pv.y, r: 5, fill: '#f59e0b', stroke: '#ffffff', 'stroke-width': 1.5 }));
      }
      return;
    }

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
      } else if (hit.kind === 'curve' && hit.curveEl) {
        const pa = hit.curveEl.querySelector('path[data-fe-curve]');
        if (pa) {
          uiLayer.appendChild(svgEl('path', {
            class: 'ttn-fe-hl', d: pa.getAttribute('d') || '',
            fill: 'none', stroke: strokeCol, 'stroke-width': 3.6, 'stroke-opacity': 0.45, 'stroke-linecap': 'round'
          }));
        }
        if (state.tool === 'select') {
          let pts = [];
          try { pts = JSON.parse(hit.curveEl.dataset.curvePts || '[]'); } catch (_) {}
          pts.forEach((p, idx) => {
            const isApex = hit.curveEl.dataset.curveKind === 'curve1' && idx === 1;
            uiLayer.appendChild(svgEl('circle', {
              class: 'ttn-fe-hl', cx: p.x, cy: p.y, r: 4.5,
              fill: isApex ? '#f59e0b' : '#ffffff', stroke: isApex ? '#b45309' : strokeCol, 'stroke-width': 1.8
            }));
          });
        }
      } else if (hit.kind === 'image' && hit.imgEl) {
        const corners = getImageCorners(hit.imgEl);
        const ptsStr = corners.map(c => c.x.toFixed(1) + ',' + c.y.toFixed(1)).join(' ');
        uiLayer.appendChild(svgEl('polygon', {
          class: 'ttn-fe-hl', points: ptsStr,
          fill: 'none', stroke: strokeCol, 'stroke-width': 1.4, 'stroke-dasharray': '3,2'
        }));
        if (state.tool === 'select') {
          corners.forEach(c => {
            uiLayer.appendChild(svgEl('rect', {
              class: 'ttn-fe-hl', x: c.x - 3.5, y: c.y - 3.5, width: 7, height: 7,
              fill: '#ffffff', stroke: strokeCol, 'stroke-width': 1.6, rx: 1
            }));
          });
        }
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

    // Khung bao + nút xoay ↻
    const boxInfo = computeSelectionBoxAndHandles(box);
    if (boxInfo && (state.tool === 'select' || state.tool === 'rotate')) {
      const topMidX = (boxInfo.minX + boxInfo.maxX) * 0.5;
      if (state.selectedItems.length > 1 || state.tool === 'rotate') {
        uiLayer.appendChild(svgEl('rect', {
          class: 'ttn-fe-hl',
          x: boxInfo.minX, y: boxInfo.minY,
          width: boxInfo.maxX - boxInfo.minX, height: boxInfo.maxY - boxInfo.minY,
          fill: 'none', stroke: '#60a5fa', 'stroke-width': 1.1, 'stroke-dasharray': '3,3'
        }));
      }
      uiLayer.appendChild(svgEl('line', {
        class: 'ttn-fe-hl',
        x1: topMidX, y1: boxInfo.minY, x2: boxInfo.rotKnob.x, y2: boxInfo.rotKnob.y,
        stroke: '#2563eb', 'stroke-width': 1.3
      }));
      uiLayer.appendChild(svgEl('circle', {
        class: 'ttn-fe-hl',
        cx: boxInfo.rotKnob.x, cy: boxInfo.rotKnob.y, r: 5.5,
        fill: '#2563eb', stroke: '#ffffff', 'stroke-width': 1.5
      }));
      if (state.tool === 'rotate') {
        uiLayer.appendChild(svgEl('circle', {
          class: 'ttn-fe-hl',
          cx: boxInfo.pivot.x, cy: boxInfo.pivot.y, r: 4.5,
          fill: '#f59e0b', stroke: '#ffffff', 'stroke-width': 1.5
        }));
      }
    }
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
      } else if (sel.kind === 'curve' && sel.curveEl) {
        const pa = sel.curveEl.querySelector('path[data-fe-curve]');
        if (pa) {
          pa.setAttribute('stroke', state.color);
          if (state.dash) pa.setAttribute('stroke-dasharray', '5,4');
          else pa.removeAttribute('stroke-dasharray');
        }
        const ah = sel.curveEl.querySelector('polygon[data-fe-arrowhead]');
        if (ah) ah.setAttribute('fill', state.color);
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
      } else if (sel.kind === 'curve' && sel.curveEl) {
        const existingAh = sel.curveEl.querySelector('polygon[data-fe-arrowhead]');
        if (state.arrow && !existingAh) {
          const pa = sel.curveEl.querySelector('path[data-fe-curve]');
          const col = (pa && pa.getAttribute('stroke')) || state.color;
          sel.curveEl.appendChild(svgEl('polygon', { points: '0,0 0,0 0,0', fill: col, 'data-fe-arrowhead': 'end' }));
          syncCurveGroup(sel.curveEl);
        } else if (!state.arrow && existingAh) {
          existingAh.remove();
        }
      }
    });
  }

  function translateElement(el, dx, dy) {
    if (el.dataset && el.dataset.feType === 'curve') {
      let pts = [];
      try { pts = JSON.parse(el.dataset.curvePts || '[]'); } catch (_) {}
      pts = pts.map(p => ({ x: p.x + dx, y: p.y + dy }));
      el.dataset.curvePts = JSON.stringify(pts);
      syncCurveGroup(el);
      return;
    }
    if (el.dataset && el.dataset.feType === 'image') {
      el.dataset.x = (parseFloat(el.dataset.x) || 0) + dx;
      el.dataset.y = (parseFloat(el.dataset.y) || 0) + dy;
      syncImageGroup(el);
      return;
    }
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
      const nd = d.replace(/([MLCQ])\s*([-\d.]+)[,\s]+([-\d.]+)/gi, (_, cmd, x, y) => cmd + ' ' + (+x + dx) + ' ' + (+y + dy));
      pa.setAttribute('d', nd);
    });
  }

  function rotateElement(el, cx, cy, rad) {
    if (el.dataset && el.dataset.feType === 'curve') {
      let pts = [];
      try { pts = JSON.parse(el.dataset.curvePts || '[]'); } catch (_) {}
      pts = pts.map(p => rotPt(p.x, p.y, cx, cy, rad));
      el.dataset.curvePts = JSON.stringify(pts);
      syncCurveGroup(el);
      return;
    }
    if (el.dataset && el.dataset.feType === 'image') {
      const ix = parseFloat(el.dataset.x) || 0;
      const iy = parseFloat(el.dataset.y) || 0;
      const iw = parseFloat(el.dataset.w) || 60;
      const ih = parseFloat(el.dataset.h) || 60;
      const icx = ix + iw * 0.5, icy = iy + ih * 0.5;
      const nCenter = rotPt(icx, icy, cx, cy, rad);
      el.dataset.x = (nCenter.x - iw * 0.5).toFixed(2);
      el.dataset.y = (nCenter.y - ih * 0.5).toFixed(2);
      el.dataset.rot = (((parseFloat(el.dataset.rot) || 0) + (rad * 180) / Math.PI) % 360).toFixed(2);
      syncImageGroup(el);
      return;
    }
    if (el.dataset && el.dataset.feType === 'point') {
      const p = rotPt(parseFloat(el.dataset.x) || 0, parseFloat(el.dataset.y) || 0, cx, cy, rad);
      const dx = p.x - (parseFloat(el.dataset.x) || 0);
      const dy = p.y - (parseFloat(el.dataset.y) || 0);
      translateElement(el, dx, dy);
      return;
    }
    if (el.dataset && el.dataset.feType === 'text') {
      const ox = parseFloat(el.dataset.x) || 0, oy = parseFloat(el.dataset.y) || 0;
      const np = rotPt(ox, oy, cx, cy, rad);
      translateElement(el, np.x - ox, np.y - oy);
      return;
    }
    el.querySelectorAll('line').forEach(ln => {
      const p1 = rotPt(parseFloat(ln.getAttribute('x1')), parseFloat(ln.getAttribute('y1')), cx, cy, rad);
      const p2 = rotPt(parseFloat(ln.getAttribute('x2')), parseFloat(ln.getAttribute('y2')), cx, cy, rad);
      ln.setAttribute('x1', p1.x); ln.setAttribute('y1', p1.y);
      ln.setAttribute('x2', p2.x); ln.setAttribute('y2', p2.y);
    });
    el.querySelectorAll('circle').forEach(ci => {
      const p = rotPt(parseFloat(ci.getAttribute('cx')), parseFloat(ci.getAttribute('cy')), cx, cy, rad);
      ci.setAttribute('cx', p.x); ci.setAttribute('cy', p.y);
    });
    el.querySelectorAll('text').forEach(tx => {
      const p = rotPt(parseFloat(tx.getAttribute('x')), parseFloat(tx.getAttribute('y')), cx, cy, rad);
      tx.setAttribute('x', p.x); tx.setAttribute('y', p.y);
    });
    el.querySelectorAll('polyline, polygon').forEach(pl => {
      const pts = (pl.getAttribute('points') || '').trim().split(/\s+/).map(pair => {
        const [x, y] = pair.split(',').map(Number);
        const p = rotPt(x, y, cx, cy, rad);
        return p.x.toFixed(2) + ',' + p.y.toFixed(2);
      }).join(' ');
      pl.setAttribute('points', pts);
    });
    el.querySelectorAll('path').forEach(pa => {
      const d = pa.getAttribute('d') || '';
      const nd = d.replace(/([-+]?\d*\.?\d+)[,\s]+([-+]?\d*\.?\d+)/g, (_, x, y) => {
        const p = rotPt(parseFloat(x), parseFloat(y), cx, cy, rad);
        return p.x.toFixed(2) + ' ' + p.y.toFixed(2);
      });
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
    const addG = g => {
      if (g && !uniqueGroups.includes(g)) uniqueGroups.push(g);
    };
    items.forEach(it => {
      if (it.kind === 'vertex' && it.vRef) addV(it.vRef);
      else if (it.kind === 'seg' && it.seg) {
        addV(it.seg.a);
        addV(it.seg.b);
      } else if (it.kind === 'curve' && it.curveEl) {
        addG(it.curveEl);
      } else if (it.kind === 'image' && it.imgEl) {
        addG(it.imgEl);
      } else if (it.kind === 'text' && it.textEl && !uniqueTexts.includes(it.textEl)) {
        uniqueTexts.push(it.textEl);
      } else if (it.kind === 'group' && it.groupEl) {
        addG(it.groupEl);
      }
    });
    return { uniqueVerts, uniqueTexts, uniqueGroups };
  }

  function applyRotationToSelection(box, pivot, rad) {
    const targets = buildMultiMoveTargets(state.selectedItems);
    targets.uniqueVerts.forEach(v => {
      const np = rotPt(v.x, v.y, pivot.x, pivot.y, rad);
      moveVertexRefs(v, np.x, np.y);
    });
    targets.uniqueTexts.forEach(tx => {
      if (tx.tagName.toLowerCase() === 'text') {
        const np = rotPt(parseFloat(tx.getAttribute('x')), parseFloat(tx.getAttribute('y')), pivot.x, pivot.y, rad);
        tx.setAttribute('x', np.x);
        tx.setAttribute('y', np.y);
      } else {
        rotateElement(tx, pivot.x, pivot.y, rad);
      }
    });
    targets.uniqueGroups.forEach(gr => rotateElement(gr, pivot.x, pivot.y, rad));
  }

  function bindFigureBox(box) {
    if (box.dataset.feBound) return;
    box.dataset.feBound = '1';
    let dragState = null;

    box.addEventListener('dblclick', e => {
      if (!state.editing) return;
      const { svg } = ensureFigureSVG(box);
      const rawPt = clientToSVG(svg, e.clientX, e.clientY);

      // Kết thúc vẽ nét cong nhiều đoạn bằng double-click
      if (state.tool === 'curvem' && state.pendingPts.length >= 2) {
        e.stopPropagation();
        pushHistory(box);
        createMultiCurveObj(box, state.pendingPts, false);
        state.pendingPts = [];
        state.selectedItems = [];
        updateSelectionStatus();
        clearOverlays();
        return;
      }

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
      const allowMid = ['point', 'connect', 'seg', 'vec', 'curve1', 'curvem'].includes(state.tool);
      const hit = hitTestPrecise(box, rawPt, allowMid, e.target);
      box.setPointerCapture(e.pointerId);

      // 1. CHỌN / KÉO / CHỈNH ĐỈNH CONG / CO GIÃN ẢNH / XOAY NHANH
      if (state.tool === 'select') {
        const isMultiKey = e.ctrlKey || e.metaKey;

        if (hit.kind === 'rotKnob') {
          pushHistory(box);
          const startAng = Math.atan2(rawPt.y - hit.pivot.y, rawPt.x - hit.pivot.x);
          dragState = { mode: 'rotSelection', pivot: hit.pivot, lastAng: startAng, totalDeg: 0 };
          return;
        }
        if (hit.kind === 'curveHandle') {
          pushHistory(box);
          dragState = { mode: 'curveHandle', curveEl: hit.curveEl, handleIdx: hit.handleIdx };
          return;
        }
        if (hit.kind === 'imgCorner') {
          pushHistory(box);
          const g = hit.imgEl;
          const x = parseFloat(g.dataset.x) || 0, y = parseFloat(g.dataset.y) || 0;
          const w = parseFloat(g.dataset.w) || 60, h = parseFloat(g.dataset.h) || 60;
          const rot = (parseFloat(g.dataset.rot) || 0) * Math.PI / 180;
          const cx = x + w * 0.5, cy = y + h * 0.5;
          const oppIdx = (hit.cornerIdx + 2) % 4;
          const corners = getImageCorners(g);
          dragState = {
            mode: 'imgResize',
            imgEl: g,
            cornerIdx: hit.cornerIdx,
            oppWorld: corners[oppIdx],
            rot,
            aspect: w / Math.max(1, h)
          };
          return;
        }

        if (hit.kind !== 'free') {
          if (isMultiKey) {
            const existingIdx = state.selectedItems.findIndex(it => isSameHit(it, hit));
            if (existingIdx >= 0) state.selectedItems.splice(existingIdx, 1);
            else state.selectedItems.push(hit);
            updateSelectionStatus();
            renderSelectedHighlights(box);
            return;
          } else {
            const alreadySelected = state.selectedItems.some(it => isSameHit(it, hit));
            if (!alreadySelected) state.selectedItems = [hit];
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
        if (hit.kind === 'curve' && hit.curveEl) {
          pushHistory(box);
          dragState = { mode: 'curveMove', el: hit.curveEl, last: rawPt, moved: false };
          return;
        }
        if (hit.kind === 'image' && hit.imgEl) {
          pushHistory(box);
          dragState = { mode: 'elDrag', el: hit.imgEl, last: rawPt };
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

      // 2. XOAY HÌNH BẤT KỲ
      if (state.tool === 'rotate') {
        if (hit.kind === 'rotPivot') {
          dragState = { mode: 'movePivot' };
          return;
        }
        if (hit.kind !== 'free' && hit.kind !== 'rotKnob') {
          const isMultiKey = e.ctrlKey || e.metaKey;
          if (isMultiKey) {
            const idx = state.selectedItems.findIndex(it => isSameHit(it, hit));
            if (idx >= 0) state.selectedItems.splice(idx, 1);
            else state.selectedItems.push(hit);
          } else if (!state.selectedItems.some(it => isSameHit(it, hit))) {
            state.selectedItems = [hit];
          }
          state.customPivot = null;
          updateSelectionStatus();
          renderSelectedHighlights(box);
        }

        const boxInfo = computeSelectionBoxAndHandles(box);
        if (boxInfo && state.selectedItems.length > 0) {
          pushHistory(box);
          const startAng = Math.atan2(rawPt.y - boxInfo.pivot.y, rawPt.x - boxInfo.pivot.x);
          dragState = { mode: 'rotSelection', pivot: boxInfo.pivot, lastAng: startAng, totalDeg: 0 };
        } else {
          // Xoay toàn bộ hình nếu không chọn riêng đối tượng nào
          const vb = svg.viewBox.baseVal;
          const pivot = state.customPivot || {
            x: (vb && vb.width ? vb.width : 400) * 0.5,
            y: (vb && vb.height ? vb.height : 250) * 0.5
          };
          pushHistory(box);
          const startAng = Math.atan2(rawPt.y - pivot.y, rawPt.x - pivot.x);
          dragState = { mode: 'rotAll', pivot, lastAng: startAng, totalDeg: 0 };
        }
        return;
      }

      // 3. KÉO KHỐI LIÊN THÔNG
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

      // 4. VẼ ĐOẠN THẲNG / VẼ VECTƠ / NỐI 2 ĐIỂM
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

      // 5. VẼ CONG 1 ĐOẠN (3 BƯỚC: P0 -> P2 -> ĐỈNH UỐN P1)
      if (state.tool === 'curve1') {
        const pt = hit.kind !== 'free' ? hit.pt : rawPt;
        if (state.pendingPts.length === 0) {
          state.pendingPts = [pt];
          const prev = svgEl('path', {
            class: 'ttn-fe-temp', d: 'M ' + pt.x + ' ' + pt.y,
            fill: 'none', stroke: state.color, 'stroke-width': state.width, 'stroke-dasharray': '4,3'
          });
          uiLayer.appendChild(prev);
          uiLayer.appendChild(svgEl('circle', { class: 'ttn-fe-temp', cx: pt.x, cy: pt.y, r: 3.5, fill: '#2563eb' }));
          dragState = { mode: 'curve1Endpoints', start: pt, el: prev };
        } else if (state.pendingPts.length === 1) {
          const p0 = state.pendingPts[0];
          if (dist(p0, pt) > 3) {
            state.pendingPts = [p0, pt];
            uiLayer.appendChild(svgEl('circle', { class: 'ttn-fe-temp', cx: pt.x, cy: pt.y, r: 3.5, fill: '#2563eb' }));
          }
        } else if (state.pendingPts.length === 2) {
          const [p0, p2] = state.pendingPts;
          pushHistory(box);
          createSingleCurveObj(box, p0, pt, p2);
          state.pendingPts = [];
          clearOverlays();
        }
        return;
      }

      // 6. VẼ CONG NHIỀU ĐOẠN (MULTI-POINT SPLINE)
      if (state.tool === 'curvem') {
        const pt = hit.kind !== 'free' ? hit.pt : rawPt;
        // Nếu bấm lại đúng điểm đầu khi đã có >= 3 điểm -> khép kín đường cong
        if (state.pendingPts.length >= 3 && dist(pt, state.pendingPts[0]) <= 7 * getPxToSvgRatio(svg)) {
          pushHistory(box);
          createMultiCurveObj(box, state.pendingPts, true);
          state.pendingPts = [];
          clearOverlays();
          return;
        }
        // Tránh trùng điểm vừa click ngay trước đó (khi double-click)
        if (state.pendingPts.length > 0 && dist(pt, state.pendingPts[state.pendingPts.length - 1]) < 2.5) {
          return;
        }
        state.pendingPts.push(pt);
        clearOverlays();
        state.pendingPts.forEach((p, idx) => {
          uiLayer.appendChild(svgEl('circle', {
            class: 'ttn-fe-temp', cx: p.x, cy: p.y, r: idx === 0 ? 4.2 : 3.2,
            fill: idx === 0 ? '#059669' : '#2563eb'
          }));
        });
        const prev = svgEl('path', {
          class: 'ttn-fe-temp',
          d: buildMultiCurvePath(state.pendingPts, false).d,
          fill: 'none', stroke: state.color, 'stroke-width': state.width, 'stroke-dasharray': '4,3'
        });
        uiLayer.appendChild(prev);
        return;
      }

      // 7. THÊM ĐIỂM
      if (state.tool === 'point') {
        const pt = hit.kind !== 'free' ? hit.pt : rawPt;
        pushHistory(box);
        createPointObj(box, pt);
        state.selectedItems = [{ kind: 'vertex', pt }];
        renderSelectedHighlights(box);
        return;
      }

      // 8. CHÉP CẠNH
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

      // 9. GÓC VUÔNG & CUNG GÓC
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

      // 10. KÝ HIỆU CẠNH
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

      // 11. THÊM NHÃN
      if (state.tool === 'text') {
        const pt = hit.kind !== 'free' ? hit.pt : rawPt;
        if (hit.kind === 'text') {
          state.selectedItems = [hit];
          renderSelectedHighlights(box);
        }
        promptMathText(box, pt, hit.kind === 'text' ? hit.textEl : null);
        return;
      }

      // 12. BÚT VẼ TAY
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

      // 13. XÓA ĐỐI TƯỢNG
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
        if (hit.kind === 'curve' && hit.curveEl) {
          pushHistory(box);
          hit.curveEl.remove();
          state.selectedItems = [];
          updateSelectionStatus();
          clearOverlays();
          return;
        }
        if (hit.kind === 'image' && hit.imgEl) {
          pushHistory(box);
          hit.imgEl.remove();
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
      const { svg, uiLayer } = ensureFigureSVG(box);
      const rawPt = clientToSVG(svg, e.clientX, e.clientY);

      if (!dragState) {
        // Live preview khi đang chọn đỉnh uốn của cong 1 đoạn
        if (state.tool === 'curve1' && state.pendingPts.length === 2) {
          const [p0, p2] = state.pendingPts;
          let prev = uiLayer.querySelector('path.ttn-fe-temp');
          if (!prev) {
            prev = svgEl('path', { class: 'ttn-fe-temp', fill: 'none', stroke: state.color, 'stroke-width': state.width, 'stroke-dasharray': '4,3' });
            uiLayer.appendChild(prev);
          }
          prev.setAttribute('d', buildSingleCurvePath(p0, rawPt, p2).d);
          return;
        }
        // Live preview đoạn tiếp theo của cong nhiều đoạn
        if (state.tool === 'curvem' && state.pendingPts.length >= 1) {
          const prev = uiLayer.querySelector('path.ttn-fe-temp');
          if (prev) {
            const sn = snapDrawPoint(box, rawPt, state.pendingPts[state.pendingPts.length - 1], e.shiftKey);
            prev.setAttribute('d', buildMultiCurvePath([...state.pendingPts, sn], false).d);
          }
          return;
        }
        const allowMid = ['point', 'connect', 'seg', 'vec', 'curve1', 'curvem'].includes(state.tool);
        const hit = hitTestPrecise(box, rawPt, allowMid, e.target);
        box.style.cursor = hit.kind !== 'free' ? 'pointer' : 'crosshair';
        return;
      }

      if (dragState.mode === 'movePivot') {
        state.customPivot = { x: rawPt.x, y: rawPt.y };
        renderSelectedHighlights(box);
      } else if (dragState.mode === 'rotSelection' || dragState.mode === 'rotAll') {
        const curAng = Math.atan2(rawPt.y - dragState.pivot.y, rawPt.x - dragState.pivot.x);
        let dRad = curAng - dragState.lastAng;
        while (dRad <= -Math.PI) dRad += 2 * Math.PI;
        while (dRad > Math.PI) dRad -= 2 * Math.PI;
        if (e.shiftKey) {
          const step = Math.PI / 12; // 15 độ
          const nextTotal = Math.round(((dragState.totalDeg * Math.PI) / 180 + dRad) / step) * step;
          dRad = nextTotal - (dragState.totalDeg * Math.PI) / 180;
        }
        if (Math.abs(dRad) > 1e-4) {
          dragState.lastAng += dRad;
          dragState.totalDeg += (dRad * 180) / Math.PI;
          if (dragState.mode === 'rotSelection') {
            applyRotationToSelection(box, dragState.pivot, dRad);
          } else {
            Array.from(svg.children).forEach(ch => {
              if (!ch.classList.contains('ttn-fe-ui-only')) rotateElement(ch, dragState.pivot.x, dragState.pivot.y, dRad);
            });
          }
          renderSelectedHighlights(box);
          selStatus.textContent = '• Góc xoay: ' + Math.round(dragState.totalDeg) + '° (Giữ Shift để khóa bội số 15°)';
        }
      } else if (dragState.mode === 'curveHandle') {
        const sn = snapDrawPoint(box, rawPt, null, e.shiftKey);
        let pts = [];
        try { pts = JSON.parse(dragState.curveEl.dataset.curvePts || '[]'); } catch (_) {}
        if (pts[dragState.handleIdx]) {
          pts[dragState.handleIdx] = { x: sn.x, y: sn.y };
          dragState.curveEl.dataset.curvePts = JSON.stringify(pts);
          syncCurveGroup(dragState.curveEl);
          renderSelectedHighlights(box);
        }
      } else if (dragState.mode === 'imgResize') {
        const opp = dragState.oppWorld;
        const rot = dragState.rot;
        const localVec = rotPt(rawPt.x, rawPt.y, opp.x, opp.y, -rot);
        let dx = localVec.x - opp.x;
        let dy = localVec.y - opp.y;
        const signX = dx >= 0 ? 1 : -1;
        const signY = dy >= 0 ? 1 : -1;
        let nw = Math.max(16, Math.abs(dx));
        let nh = Math.max(16, Math.abs(dy));
        if (!e.altKey) {
          if (nw / nh > dragState.aspect) nh = nw / dragState.aspect;
          else nw = nh * dragState.aspect;
        }
        const nCornerLocal = { x: opp.x + signX * nw, y: opp.y + signY * nh };
        const nCornerWorld = rotPt(nCornerLocal.x, nCornerLocal.y, opp.x, opp.y, rot);
        const ncx = (opp.x + nCornerWorld.x) * 0.5;
        const ncy = (opp.y + nCornerWorld.y) * 0.5;
        dragState.imgEl.dataset.x = (ncx - nw * 0.5).toFixed(2);
        dragState.imgEl.dataset.y = (ncy - nh * 0.5).toFixed(2);
        dragState.imgEl.dataset.w = nw.toFixed(2);
        dragState.imgEl.dataset.h = nh.toFixed(2);
        syncImageGroup(dragState.imgEl);
        renderSelectedHighlights(box);
      } else if (dragState.mode === 'vertex') {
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
      } else if (dragState.mode === 'curveMove') {
        const dx = rawPt.x - dragState.last.x, dy = rawPt.y - dragState.last.y;
        if (Math.hypot(dx, dy) > 0.4) dragState.moved = true;
        dragState.last = rawPt;
        translateElement(dragState.el, dx, dy);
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
        renderSelectedHighlights(box);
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
      } else if (dragState.mode === 'curve1Endpoints') {
        const sn = snapDrawPoint(box, rawPt, dragState.start, e.shiftKey);
        dragState.el.setAttribute('d', 'M ' + dragState.start.x + ' ' + dragState.start.y + ' L ' + sn.x + ' ' + sn.y);
      } else if (dragState.mode === 'ink') {
        dragState.pts.push(rawPt);
        dragState.el.setAttribute('d', dragState.el.getAttribute('d') + ' L ' + rawPt.x.toFixed(1) + ' ' + rawPt.y.toFixed(1));
      }
    });

    box.addEventListener('pointerup', e => {
      if (!dragState) return;
      const { svg, layer, uiLayer } = ensureFigureSVG(box);
      const rawPt = clientToSVG(svg, e.clientX, e.clientY);

      if (dragState.mode === 'segMove' && !dragState.moved && dragState.seg && dragState.seg.el) {
        const el = dragState.seg.el;
        if (el.getAttribute('stroke-dasharray')) el.removeAttribute('stroke-dasharray');
        else el.setAttribute('stroke-dasharray', '5,4');
      } else if (dragState.mode === 'curveMove' && !dragState.moved && dragState.el) {
        const pa = dragState.el.querySelector('path[data-fe-curve]');
        if (pa) {
          if (pa.getAttribute('stroke-dasharray')) pa.removeAttribute('stroke-dasharray');
          else pa.setAttribute('stroke-dasharray', '5,4');
        }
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
      } else if (dragState.mode === 'curve1Endpoints') {
        const sn = snapDrawPoint(box, rawPt, dragState.start, e.shiftKey);
        if (dist(dragState.start, sn) > 4) {
          state.pendingPts = [dragState.start, sn];
          uiLayer.appendChild(svgEl('circle', { class: 'ttn-fe-temp', cx: sn.x, cy: sn.y, r: 3.5, fill: '#2563eb' }));
        }
      } else if (dragState.mode === 'rotSelection' || dragState.mode === 'rotAll') {
        updateSelectionStatus();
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
      } else if (sel.kind === 'curve' && sel.curveEl) {
        sel.curveEl.remove();
      } else if (sel.kind === 'image' && sel.imgEl) {
        sel.imgEl.remove();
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
    state.customPivot = null;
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
      state.customPivot = null;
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
    else if (e.key === 'Enter' && state.tool === 'curvem' && state.pendingPts.length >= 2) {
      e.preventDefault();
      const box = getActiveBox();
      if (box) {
        pushHistory(box);
        createMultiCurveObj(box, state.pendingPts, false);
        state.pendingPts = [];
        clearOverlays();
      }
    }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelectedItems(); }
    else if (e.key === 'Escape') {
      state.pendingPts = [];
      state.selectedItems = [];
      state.customPivot = null;
      updateSelectionStatus();
      clearOverlays();
      setTool('select');
    }
    else if (e.key.toLowerCase() === 'v') setTool('select');
    else if (e.key.toLowerCase() === 'h') setTool('comp');
    else if (e.key.toLowerCase() === 'o') setTool('rotate');
    else if (e.key.toLowerCase() === 's') setTool('seg');
    else if (e.key.toLowerCase() === 'w') setTool('vec');
    else if (e.key.toLowerCase() === 'c') setTool('curve1');
    else if (e.key.toLowerCase() === 'm') setTool('curvem');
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
