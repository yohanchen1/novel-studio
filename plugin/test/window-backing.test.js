'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { bindWindowBacking } = require('../src/window-backing');

function fixture(translucent=true) {
  const win = { getComputedStyle: () => ({ getPropertyValue: () => '#f5efdf' }) };
  const doc = Object.assign(new EventTarget(), { hidden:false, defaultView:win, documentElement:{} });
  const controller = new AbortController();
  const native = {
    color:'#EFE9D9', material:'mica',
    getBackgroundColor() { return this.color.toUpperCase(); },
    setBackgroundColor(value) { this.color=value; },
    setBackgroundMaterial(value) { this.material=value; this.color="#000000"; },
  };
  const vault = { getConfig: () => translucent };
  bindWindowBacking(doc,vault,controller.signal,native);
  return { native, vault, controller,
    hide(hidden) { doc.hidden=hidden; doc.dispatchEvent(new Event('visibilitychange')); },
  };
}

test('keeps backing across hidden and visible states and restores it on cancellation', () => {
  const f=fixture();
  assert.equal(f.native.material,'none');
  assert.equal(f.native.color,'#f5efdf');
  f.hide(true);
  f.hide(false);
  assert.equal(f.native.material,'none');
  f.controller.abort();
  assert.equal(f.native.color,'#EFE9D9');
  assert.equal(f.native.material,'mica');
  f.hide(true);
  assert.equal(f.native.color,'#EFE9D9');
});

test('a host color change takes precedence on disposal', () => {
  const f=fixture();
  f.native.color='#393939';
  f.controller.abort();
  assert.equal(f.native.color,'#393939');
});

test('leaves a non-translucent window material alone', () => {
  const f=fixture(false);
  f.native.material='auto';
  f.hide(true);
  assert.equal(f.native.material,'auto');
  f.controller.abort();
  assert.equal(f.native.material,'auto');
});
