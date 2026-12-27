'use strict';
const { tr } = require('./i18n');
const { digest } = require('./core');
const { cardSections } = require('./layout');

const safeName = value => typeof value === 'string' && !!value && !(value in Object.prototype);
const allFields = ['custom', ...cardSections];
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const changedMessage = '此版本之后已有改动，为避免覆盖，未执行还原';

// Corrupt, ambiguous or future layouts are still eligible for exact whole-snapshot undo.
function cards(layout) {
  if (!object(layout) || (layout.custom !== undefined && !Array.isArray(layout.custom))) return null;
  const map = new Map();
  for (const widget of layout.custom || []) {
    if (!safeName(widget?.name) || map.has(widget.name)) return null;
    map.set(widget.name, { custom:widget });
  }
  for (const key of cardSections) {
    if (layout[key] === undefined) continue;
    if (!object(layout[key])) return null;
    for (const [name, value] of Object.entries(layout[key])) {
      if (!safeName(name)) return null;
      if (!map.has(name)) map.set(name,{});
      map.get(name)[key] = value;
    }
  }
  return map;
}
function signature(card, fields) {
  return digest(JSON.stringify(fields.map(key => [key, Object.hasOwn(card,key), card[key]])));
}
function layoutChanges(old, next) {
  const before = cards(old), after = cards(next);
  if (!before || !after) return null;
  const extra = layout => Object.fromEntries(Object.entries(layout)
    .filter(([key]) => key !== 'priority' && !allFields.includes(key)));
  if (!equal(extra(old),extra(next))) return null;
  const changes = [];
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(name) || {}, b = after.get(name) || {};
    const keys = allFields.filter(key => !equal(a[key],b[key]));
    if (!keys.length) continue;
    // Removing, renaming or changing a card must never lose newly entered text.
    // Single-field edits can coexist with a later move, resize or collapse.
    const fields = keys.includes('custom') ? allFields : ['custom', ...keys];
    changes.push({ name, keys, expected:signature(b,fields) });
  }
  if (!changes.length) return null;
  const redefined = new Set(changes.filter(c => c.keys.includes('custom')).map(c => c.name));
  const others = layout => (layout.custom || []).map(w=>w.name).filter(name=>!redefined.has(name));
  if (!equal(others(old), others(next))) return null;
  const delta = { version:1, changes };
  if (old.priority !== next.priority) delta.priority = next.priority ?? null;
  return delta;
}

function restoreOrder(old, current, names) {
  const order = old.custom || [];
  const updated = (current.custom || []).filter(w => !names.has(w.name));
  let previous = -1;
  for (const widget of order) {
    if (names.has(widget.name)) updated.splice(++previous,0,widget);
    else {
      const at = updated.findIndex(w => w.name === widget.name);
      if (at >= 0) previous = at;
    }
  }
  if (updated.length || old.custom) current.custom = updated;
  else delete current.custom;
}
function restoreLayout(entry, raw) {
  if (digest(raw) === entry.afterHash) return entry.before;
  const delta = entry.layoutChanges;
  if (delta?.version !== 1 || !Array.isArray(delta.changes) || !delta.changes.length) throw Error(tr(changedMessage));
  const old = JSON.parse(entry.before), current = JSON.parse(raw);
  const before = cards(old), now = cards(current);
  if (!before || !now) throw Error(tr(changedMessage));
  const redefined = new Set(), seen = new Set();
  for (const { name, keys, expected } of delta.changes) {
    if (!safeName(name) || seen.has(name) || !Array.isArray(keys) || !keys.length ||
        keys.some(key=>!allFields.includes(key))) throw Error(tr('快照内的组件信息无效'));
    seen.add(name);
    const changedType = keys.includes('custom');
    const fields = changedType ? allFields : ['custom', ...keys];
    if (signature(now.get(name) || {},fields) !== expected) throw Error('「' + name + '」' + changedMessage);
    if (changedType) redefined.add(name);
    for (const key of keys) {
      if (key === 'custom') continue;
      const original = before.get(name) || {};
      if (Object.hasOwn(original,key)) (current[key] ||= {})[name] = original[key];
      else if (current[key]) {
        delete current[key][name];
        if (!Object.keys(current[key]).length && !old[key]) delete current[key];
      }
    }
  }
  if (redefined.size) restoreOrder(old,current,redefined);
  if (Object.hasOwn(delta,'priority') && (current.priority ?? null) === delta.priority) {
    if (old.priority === undefined) delete current.priority;
    else current.priority = old.priority;
  }
  return JSON.stringify(current);
}
module.exports = { layoutChanges, restoreLayout };
