// The book map: covers on a canvas you can pan and zoom, colored by cluster,
// with a panel for the picked book. Markup and styles: BookMap.astro.
//
//   const map = createBookMap(document.querySelector('.book-map'), {
//     clusters,     // [{ name, x, y }]: label text and where it sits
//     books,        // see below; the map keeps this array and reads it live
//     describe,     // (book, index) => Node[]: what the panel says about a book
//     litClusters,  // optional () => Set of cluster indexes; empty = all
//     onPick,       // optional (index) => void: a pick while the panel is off
//   });
//   map.setPanel(false)    no panel: a pick calls onPick instead
//   map.highlight([3, 7])  bring these books forward and fade the rest; null = off
//
// A book is { title, x, y, cluster, cover, on }:
//   x, y     0–1, left to right and top to bottom
//   cluster  index into clusters
//   cover    omit for a blank card, or { src, small } for a plain image, where
//            small (optional) is the same image scaled down. For a cover
//            cut from a sheet: { src, small, crop: [x, y, w, h], sheet: [W, H] },
//            with crop measured on src and small the same sheet scaled down.
//   on       false = filtered out (drawn as a faint dot). Call map.redraw()
//            after changing it.
export const clusterColor = (k) => `hsl(${(k * 137.5) % 360} 62% ${k % 2 ? 42 : 52}%)`;

/** A cover as an element, fitted inside width × height. */
export function coverEl(cover, width, height, large) {
  const el = document.createElement('span');
  el.className = 'cover';
  if (!cover) {
    el.classList.add('blank');
    el.style.cssText = `width:${width * 0.8}px;height:${height * 0.8}px`;
  } else if (cover.crop) {
    const [x, y, w, h] = cover.crop;
    const k = Math.min(width / w, height / h);
    const src = large ? cover.src : cover.small ?? cover.src;
    el.style.cssText = `width:${w * k}px;height:${h * k}px;background:url("${src}") ${-x * k}px ${-y * k}px / ${cover.sheet[0] * k}px ${cover.sheet[1] * k}px`;
  } else {
    const im = document.createElement('img');
    im.src = cover.src;
    im.alt = '';
    im.style.cssText = `max-width:${width}px;max-height:${height}px`;
    el.append(im);
  }
  return el;
}

export function createBookMap(root, { books, clusters, describe, litClusters = () => new Set(), onPick }) {
  const q = (sel) => root.querySelector(sel);
  const canvas = q('canvas');
  const ctx = canvas.getContext('2d');
  const stage = q('.stage');
  const tip = q('.tip');
  const panel = q('.panel');
  const intro = Array.from(q('.detail').childNodes);
  let selected = -1;
  let hovered = -1;
  let paneled = true;
  let lit = null; // Set of highlighted book indexes
  let W = 0, H = 0, dpr = 1;
  let T = { s: 1, x: 0, y: 0 };
  let rects = []; // where covers rest, for hit testing: [book, x, y, w, h], top last
  let frame = 0;
  const redraw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };

  const images = new Map();
  function image(src) {
    let im = images.get(src);
    if (!im) {
      im = new Image();
      im.onload = redraw;
      im.src = src;
      images.set(src, im);
    }
    return im.complete && im.naturalWidth ? im : null;
  }

  const pad = () => Math.min(W, H) * 0.06;
  const baseX = (x) => pad() + x * (W - 2 * pad());
  const baseY = (y) => pad() + y * (H - 2 * pad());
  const toX = (x) => baseX(x) * T.s + T.x;
  const toY = (y) => baseY(y) * T.s + T.y;

  function draw() {
    if (!W || !stage.offsetParent) return;
    const css = getComputedStyle(document.documentElement);
    const color = (name) => css.getPropertyValue(name).trim();
    const fg = color('--fg'), bg = color('--bg');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingQuality = 'high';
    const grown = Math.pow(T.s, 0.72);
    const base = Math.max(13, Math.min(W, H) / 28) * grown;

    // Filtered-out books stay as faint dots, so the shape of the map holds.
    ctx.globalAlpha = 0.18;
    for (const b of books) {
      if (b.on !== false) continue;
      ctx.fillStyle = clusterColor(b.cluster);
      ctx.beginPath();
      ctx.arc(toX(b.x), toY(b.y), Math.max(2, base * 0.16), 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const lone = lit?.size === 1 ? [...lit][0] : -1;
    const front = (i) => (lone === i ? 4 : lit?.has(i) ? 3 : i === selected ? 2 : i === hovered ? 1 : 0);
    const order = books.map((_, i) => i).filter((i) => books[i].on !== false)
      .sort((a, b) => front(a) - front(b) || books[a].y - books[b].y);
    rects = [];
    const drawBook = (i) => {
      const b = books[i];
      const big = i === lone || i === hovered;
      const size = base * (i === lone ? Math.max(1, 6.8 / grown) : i === hovered ? 3.8 : i === selected ? 1.9 : 0.5);
      const c = b.cover;
      // Shape: a sheet crop knows its size; a plain image once it has loaded.
      const small = c && image(c.small ?? c.src);
      const [cx, cy, cw, ch] = c?.crop ?? [0, 0, small?.naturalWidth ?? 3, small?.naturalHeight ?? 4];
      let h = size * 1.32;
      let w = (h * cw) / ch;
      if (w > size * 1.9) { h *= (size * 1.9) / w; w = size * 1.9; }
      const rest = (base * 0.5) / size, w0 = w, h0 = h;
      if (big) {
        // Zoomed far in, stop at half the map.
        const fit = Math.min(1, (H * 0.5) / h, (W * 0.5) / w);
        h *= fit;
        w *= fit;
      }
      let x = toX(b.x) - w / 2, y = toY(b.y) - h / 2;
      // A lone highlight zoomed out of sight shows at the nearest edge instead.
      if (i !== lone && (x > W || y > H || x + w < 0 || y + h < 0)) return;
      const rw = w0 * rest + 4, rh = h0 * rest + 4;
      rects.push([i, toX(b.x) - rw / 2, toY(b.y) - rh / 2, rw, rh]);
      if (big) {
        // Enlarged, so keep it whole at the edges.
        x = Math.max(5, Math.min(W - w - 5, x));
        y = Math.max(5, Math.min(H - h - 5, y));
      }
      const alpha = lit && !lit.has(i) ? 0.22 : 1;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = clusterColor(b.cluster);
      ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
      if (small) {
        const im = (c.small && h * dpr > ch * 0.55 && image(c.src)) || small;
        const k = im.naturalWidth / (c.sheet?.[0] ?? cw);
        ctx.drawImage(im, cx * k, cy * k, cw * k, ch * k, x, y, w, h);
      } else {
        ctx.globalAlpha = 0.35 * alpha;
        ctx.fillStyle = bg;
        ctx.fillRect(x, y, w, h);
      }
      ctx.globalAlpha = 1;
      if (i === selected || i === lone) {
        ctx.strokeStyle = fg;
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
      }
      return [x, y, w, h];
    };
    // A lone highlight sorts last, so it lands on top. A hovered cover waits
    // until the names are drawn, to sit above them.
    let loneAt;
    for (const i of order) {
      if (i === hovered && i !== lone) continue;
      const at = drawBook(i);
      if (i === lone) loneAt = at;
    }

    // Cluster names, nudged up or down where two would overlap.
    const fs = Math.round(Math.min(17, Math.max(W < 500 ? 10 : 12, W / 70)));
    const lh = fs * 1.8;
    ctx.font = `600 ${fs}px ${getComputedStyle(document.body).fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const placed = [];
    // A highlight inside one cluster needs only that cluster's name.
    const within = new Set(lit && [...lit].map((i) => books[i].cluster));
    const labeled = within.size === 1 ? within : litClusters();
    clusters.forEach((c, k) => {
      if (labeled.size && !labeled.has(k)) return;
      let x = toX(c.x), y0 = toY(c.y);
      if (loneAt) {
        // Under the enlarged cover, or over it near the bottom edge.
        const [, ry, , rh] = loneAt;
        const gap = rh / 2 + lh * 0.7;
        x = toX(books[lone].x);
        y0 = ry + rh / 2;
        y0 += y0 + gap + lh / 2 > H ? -gap : gap;
      }
      if (x < -80 || x > W + 80 || y0 < -20 || y0 > H + 20) return;
      const w = ctx.measureText(c.name).width + 20;
      const cx = T.s === 1 ? Math.min(W - w / 2 - 4, Math.max(w / 2 + 4, x)) : x;
      const free = (y) => !placed.some((p) => Math.abs(p[0] - cx) < (p[2] + w) / 2 && Math.abs(p[1] - y) < lh);
      const y = [0, 1, -1, 2, -2, 3, -3, 4, -4].map((o) => y0 + o * lh).find(free) ?? y0;
      placed.push([cx, y, w]);
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = bg;
      ctx.fillRect(cx - w / 2, y - lh / 2 + 1, w, lh - 2);
      ctx.globalAlpha = 1;
      ctx.fillStyle = clusterColor(k);
      ctx.fillRect(cx - w / 2, y - lh / 2 + 1, 4, lh - 2);
      ctx.fillStyle = fg;
      ctx.fillText(c.name, cx + 2, y + 1);
    });

    if (hovered < 0) return;
    const at = hovered === lone ? loneAt : books[hovered].on !== false && drawBook(hovered);
    if (!at) return;
    // Its title goes under the cover, or over it near the bottom edge.
    const [x, y, w, h] = at;
    const below = y + h + 8 + tip.offsetHeight < H;
    tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth - 2, x + w / 2 - tip.offsetWidth / 2)) + 'px';
    tip.style.top = Math.max(0, below ? y + h + 8 : y - 8 - tip.offsetHeight) + 'px';
  }

  function resize() {
    const r = stage.getBoundingClientRect();
    if (!r.width) return;
    // Keep the same spot in view when the map changes size.
    if (W) { T.x *= r.width / W; T.y *= r.height / H; }
    dpr = window.devicePixelRatio || 1;
    W = r.width;
    H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    draw();
  }
  new ResizeObserver(resize).observe(stage);
  new MutationObserver(redraw).observe(document.documentElement, { attributeFilter: ['data-theme'] });

  function hit(x, y) {
    for (let k = rects.length - 1; k >= 0; k--) {
      const [i, rx, ry, w, h] = rects[k];
      if (x >= rx && x <= rx + w && y >= ry && y <= ry + h) return i;
    }
    // Covers are small at rest, so a near miss counts.
    let best = -1, reach = 12;
    for (const [i, rx, ry, w, h] of rects) {
      const d = Math.hypot(x - rx - w / 2, y - ry - h / 2);
      if (d < reach) { best = i; reach = d; }
    }
    return best;
  }
  // Scale 1 is the whole map, the farthest out it goes; never past its edges.
  function moveTo(s, x, y) {
    T = { s, x: Math.min(0, Math.max(W - W * s, x)), y: Math.min(0, Math.max(H - H * s, y)) };
  }
  function zoomAt(x, y, by) {
    const s = Math.min(14, Math.max(1, T.s * by));
    const k = s / T.s;
    moveTo(s, x - (x - T.x) * k, y - (y - T.y) * k);
    redraw();
  }
  function centerOn(i) {
    const s = Math.max(T.s, 2.6);
    moveTo(s, W / 2 - baseX(books[i].x) * s, H / 2 - baseY(books[i].y) * s);
  }

  function hover(i) {
    if (i === hovered) return;
    hovered = i;
    tip.hidden = i < 0;
    if (i >= 0) tip.textContent = books[i].title;
    redraw(); // places the title
  }

  // Pointer events: drag to pan, pinch to zoom, tap to pick.
  const pointers = new Map();
  let drag = null, pinch = null, moved = 0;
  canvas.addEventListener('pointerdown', (ev) => {
    canvas.setPointerCapture(ev.pointerId);
    pointers.set(ev.pointerId, { x: ev.offsetX, y: ev.offsetY });
    if (pointers.size === 1) {
      moved = 0;
      drag = { x: ev.offsetX, y: ev.offsetY, tx: T.x, ty: T.y };
    } else {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: T.s };
      drag = null;
      moved = 99;
    }
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, { x: ev.offsetX, y: ev.offsetY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, (pinch.s * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d / T.s);
    } else if (drag) {
      const dx = ev.offsetX - drag.x, dy = ev.offsetY - drag.y;
      moved = Math.max(moved, Math.hypot(dx, dy));
      if (moved > 4) { moveTo(T.s, drag.tx + dx, drag.ty + dy); hover(-1); redraw(); }
    } else if (ev.pointerType === 'mouse') {
      hover(hit(ev.offsetX, ev.offsetY));
    }
  });
  function release(ev) {
    pointers.delete(ev.pointerId);
    if (pointers.size < 2) pinch = null;
    if (ev.type === 'pointerup' && drag && moved <= 4) {
      const i = hit(ev.offsetX, ev.offsetY);
      if (i >= 0) paneled ? select(i) : onPick?.(i);
    }
    const [p] = [...pointers.values()];
    drag = p ? { x: p.x, y: p.y, tx: T.x, ty: T.y } : null;
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => hover(-1));
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    zoomAt(ev.offsetX, ev.offsetY, Math.exp(-ev.deltaY * 0.0018));
  }, { passive: false });
  q('.zoom-in').addEventListener('click', () => zoomAt(W / 2, H / 2, 1.5));
  q('.zoom-out').addEventListener('click', () => zoomAt(W / 2, H / 2, 1 / 1.5));
  q('.zoom-fit').addEventListener('click', () => { T = { s: 1, x: 0, y: 0 }; redraw(); });

  function select(i, center) {
    selected = i;
    const b = books[i];
    const near = document.createElement('div');
    near.className = 'near';
    books.map((o, j) => [j, (o.x - b.x) ** 2 + (o.y - b.y) ** 2])
      .filter(([j]) => j !== i)
      .sort((a, c) => a[1] - c[1])
      .slice(0, 8)
      .forEach(([j]) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.title = btn.ariaLabel = books[j].title;
        btn.append(coverEl(books[j].cover, 62, 84));
        btn.addEventListener('click', () => select(j, true));
        near.append(btn);
      });
    const heading = document.createElement('h2');
    heading.textContent = 'Nearest on the map';
    q('.detail').replaceChildren(coverEl(b.cover, 180, 240, true), ...describe(b, i), heading, near);
    panel.classList.add('open');
    panel.scrollTop = 0;
    if (center) centerOn(i);
    redraw();
  }
  function close() {
    selected = -1;
    panel.classList.remove('open');
    q('.detail').replaceChildren(...intro);
    redraw();
  }
  q('.close').addEventListener('click', close);

  function setPanel(on) {
    if (on === paneled) return;
    paneled = on;
    T = { s: 1, x: 0, y: 0 };
    close();
  }
  function highlight(indexes) {
    lit = indexes?.length ? new Set(indexes) : null;
    redraw();
  }

  return { redraw, resize, select, setPanel, highlight };
}
