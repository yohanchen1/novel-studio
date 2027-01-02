'use strict';

// A bounded window for fixed-height catalog rows. The full item list stays available
// for filtering and keyboard navigation. Grid windows always begin on a full row.
const WINDOW_THRESHOLD = 150;
const BUFFER_ROWS = 6;

function columnsFor(width) {
  return Math.max(1, Math.floor((Math.max(0, width) + 14) / 224));
}

function windowRange(length, columns, top, height, rowHeight, gap, buffer = BUFFER_ROWS) {
  const total = Math.ceil(length / columns);
  const pitch = rowHeight + gap;
  const first = Math.max(0, Math.min(total, Math.floor(Math.max(0, top) / pitch)) - buffer);
  const end = Math.min(total, Math.max(first + 1, Math.ceil((Math.max(0, top) + Math.max(1, height)) / pitch) + buffer));
  return { first, end, start: first * columns, stop: Math.min(length, end * columns), total };
}

function catalogWindow({ host, scroller, rowHeight, gap = 0, grid = false, renderItem, updateItem,
  keyOf = item => item.rel_path, focusTarget, horizontal = false }) {
  const win = host.ownerDocument.defaultView;
  let items = [], nodes = new Map(), columns = 1, virtual = false, range = null, disposed = false, retained = null;
  let pendingCenter = null;
  const size = () => Math.min(scroller.clientHeight || 640, win?.innerHeight || 800);
  const origin = () => scroller === host ? 0 :
    host.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - (scroller.clientTop || 0);
  const localTop = () => scroller === host ? scroller.scrollTop : Math.max(0, scroller.scrollTop - origin());
  const measureColumns = () => grid ? columnsFor(host.clientWidth || 0) : 1;

  function paint(force = false) {
    if (disposed) return;
    const cols = virtual ? measureColumns() : (grid ? measureColumns() : 1);
    const next = virtual ? windowRange(items.length, cols, localTop(), size(), rowHeight, gap) :
      { first: 0, end: Math.ceil(items.length / cols), start: 0, stop: items.length, total: Math.ceil(items.length / cols) };
    const same = range && range.start === next.start && range.stop === next.stop && columns === cols;
    columns = cols;
    if (same && !force) return;
    if (virtual) {
      const before = next.first * (rowHeight + gap) + 'px';
      const after = (next.total - next.end) * (rowHeight + gap) + 'px';
      if (host === scroller) {
        host.style.setProperty('--ns-catalog-before', before);
        host.style.setProperty('--ns-catalog-after', after);
      } else {
        host.style.paddingTop = before;
        host.style.paddingBottom = after;
      }
      if (grid) host.style.gridTemplateColumns = 'repeat(' + columns + ', minmax(0, 1fr))';
    }
    const kept = new Map();
    let cursor = host.firstElementChild;
    for (let i = next.start; i < next.stop; i++) {
      const item = items[i], key = keyOf(item);
      let rec = nodes.get(key);
      if (!rec) rec = { el: renderItem(item, i), item, index: i };
      else if (rec.item !== item || rec.index !== i || force) {
        updateItem?.(rec.el, item, i, rec.item);
        rec.item = item; rec.index = i;
      }
      if (rec.el.hidden) rec.el.hidden = false;
      rec.el.dataset.catalogIndex = String(i);
      if (rec.el !== cursor) host.insertBefore(rec.el, cursor);
      cursor = rec.el.nextElementSibling;
      kept.set(key, rec);
    }
    for (const [key, rec] of nodes) {
      if (kept.has(key)) continue;
      if (rec.el.contains(host.ownerDocument.activeElement)) {
        host.tabIndex = -1;
        host.focus({ preventScroll: true });
      }
      rec.el.remove();
    }
    nodes = kept; range = next;
  }

  function center(index, focus = false) {
    if (index < 0 || index >= items.length || disposed) return;
    if (!scroller.clientHeight) pendingCenter = { key: keyOf(items[index]), focus };
    else pendingCenter = null;
    if (virtual) {
      // Update the full scroll extent before jumping, including after a resize.
      paint();
      scroller.scrollTop = Math.max(0, origin() + Math.floor(index / columns) * (rowHeight + gap) - (size() - rowHeight) / 2);
      paint();
    } else {
      const row = nodes.get(keyOf(items[index]))?.el;
      if (row) {
        const rect = row.getBoundingClientRect(), viewport = scroller.getBoundingClientRect();
        scroller.scrollTop += rect.top - viewport.top - (scroller.clientTop || 0) - (size() - rect.height) / 2;
      }
    }
    if (focus) {
      const row = nodes.get(keyOf(items[index]))?.el;
      (focusTarget ? row?.querySelector(focusTarget) : row)?.focus({ preventScroll: true });
    }
  }

  function onKey(event) {
    if (event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (focusTarget && target !== host && !target.closest?.(focusTarget)) return;
    const row = target.closest?.('[data-catalog-index]');
    if (!row && target !== host) return;
    if (grid && !virtual) columns = measureColumns();
    const index = row ? Number(row.dataset.catalogIndex) : (range?.start || 0);
    let next;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key === 'ArrowDown') next = index + columns;
    else if (event.key === 'ArrowUp') next = index - columns;
    else if (horizontal && event.key === 'ArrowRight') next = index + 1;
    else if (horizontal && event.key === 'ArrowLeft') next = index - 1;
    else return;
    if (!items.length) return;
    event.preventDefault(); event.stopPropagation();
    center(Math.max(0, Math.min(items.length - 1, next)), true);
  }
  const onScroll = () => { if (virtual) paint(); };
  const onResize = () => {
    if (disposed) return;
    if (virtual) {
      const oldColumns = columns, top = localTop(), pitch = rowHeight + gap;
      paint();
      if (grid && oldColumns !== columns && top > 0) {
        const anchor = Math.floor(top / pitch) * oldColumns;
        scroller.scrollTop = Math.max(0, origin() + Math.floor(anchor / columns) * pitch + top % pitch);
        paint();
      }
    }
    if (pendingCenter && scroller.clientHeight) {
      const { key, focus } = pendingCenter;
      pendingCenter = null; center(items.findIndex(item => keyOf(item) === key), focus);
    }
  };
  scroller.addEventListener('scroll', onScroll, { passive: true });
  host.addEventListener('keydown', onKey);
  const observer = win?.ResizeObserver ? new win.ResizeObserver(onResize) : null;
  observer?.observe(scroller);
  if (host !== scroller) observer?.observe(host);

  function setItems(next, { reset = false } = {}) {
    if (disposed) return;
    retained = null;
    items = next; range = null;
    const wasVirtual = virtual;
    virtual = items.length > WINDOW_THRESHOLD;
    host.classList.toggle('is-catalog-window', virtual);
    if (wasVirtual && !virtual) {
      host.style.removeProperty('padding-top'); host.style.removeProperty('padding-bottom');
      host.style.removeProperty('grid-template-columns');
      host.style.removeProperty('--ns-catalog-before'); host.style.removeProperty('--ns-catalog-after');
    }
    if (reset) {
      pendingCenter = null;
      if (scroller === host) scroller.scrollTop = 0;
      else if (scroller.scrollTop > origin()) scroller.scrollTop = Math.max(0, origin());
    }
    paint(true);
  }

  // Keep small catalogs mounted while filtering. Keyboard positions refer to
  // the visible items, and clearing the filter does not recreate their rows.
  function filterItems(all, matches, { reset = false } = {}) {
    if (disposed) return;
    if (retained !== all) {
      setItems(all);
      retained = all;
    }
    items = matches;
    const positions = new Map(matches.map((item, index) => [keyOf(item), index]));
    for (const [key, rec] of nodes) {
      const index = positions.get(key), hidden = index === undefined;
      if (rec.el.hidden !== hidden) rec.el.hidden = hidden;
      if (!hidden && rec.el.dataset.catalogIndex !== String(index)) rec.el.dataset.catalogIndex = String(index);
    }
    if (reset) scroller.scrollTop = 0;
  }
  function updateKey(key) {
    const rec = nodes.get(key);
    if (rec) updateItem?.(rec.el, rec.item, rec.index, rec.item);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    scroller.removeEventListener('scroll', onScroll);
    host.removeEventListener('keydown', onKey);
    nodes.clear(); items = [];
  }
  return { setItems, filterItems, center, updateKey, dispose, element: key => nodes.get(key)?.el,
    isVisible: key => nodes.has(key) };
}

module.exports = { catalogWindow, columnsFor, windowRange, WINDOW_THRESHOLD };
