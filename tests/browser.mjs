// Browser-level interaction check. Run against a password-protected demo server.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const dir = await mkdtemp(join(tmpdir(), 'ipad-browser-'));
const chrome = spawn(process.env.CHROME || 'google-chrome', [
  '--headless', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0',
  '--user-data-dir=' + dir, '--window-size=1024,768', 'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });
let socket, stderr = '', launchError;
const closed = new Promise(resolve => chrome.once('close', resolve));
chrome.once('error', error => { launchError = error; });
chrome.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-6000); });
try {
  let port;
  for (let i = 0; i < 100; i++) {
    if (launchError) { throw launchError; }
    if (chrome.exitCode !== null || chrome.signalCode !== null) { break; }
    try {
      const endpoint = await readFile(join(dir, 'DevToolsActivePort'), 'utf8');
      port = endpoint.match(/^(\d+)\r?\n/)?.[1];
      if (port) { break; }
    } catch (error) {
      if (error.code !== 'ENOENT') { throw error; }
    }
    await sleep(100);
  }
  if (!port) { throw Error(`Chromium debugger not ready (exit ${chrome.exitCode ?? chrome.signalCode ?? 'none'}):\n${stderr}`); }
  const [tab] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let serial = 0;
  const awaiting = new Map();
  socket.onmessage = ({ data }) => {
    const reply = JSON.parse(data), callback = awaiting.get(reply.id);
    if (callback) { awaiting.delete(reply.id); callback(reply); }
  };
  function command(method, params = {}) {
    const id = ++serial;
    return new Promise((resolve, reject) => {
      awaiting.set(id, reply => reply.error ? reject(Error(reply.error.message)) : resolve(reply.result));
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function js(expression) {
    const reply = await command('Runtime.evaluate', { expression, returnByValue: true });
    if (reply.exceptionDetails) { throw Error(reply.exceptionDetails.exception.description); }
    return reply.result.value;
  }
  const wait = async (expression, attempts = 50) => {
    for (let i = 0; i < attempts; i++) {
      if (await js(expression)) { return; }
      await sleep(100);
    }
    throw Error(expression + ' was not satisfied');
  };
  await command('Page.navigate', { url: process.env.PANEL_URL || 'http://127.0.0.1:8090/' });
  await wait('document.querySelector("[name=password]")');
  await js(`document.querySelector('[name=password]').value = ${JSON.stringify(process.env.PANEL_PASSWORD)}; document.querySelector('form').submit()`);
  await wait('document.querySelector("#dashboard button[aria-pressed=true]")');
  assert.equal(await js('document.querySelector("#weather-value").textContent.trim()'), '4 °C');
  assert.notEqual(await js('document.querySelector("#last-update").textContent'), '—');
  assert.match(await js('document.getElementById("panel-version").textContent'), /^iPad Panel v\d+\.\d+\.\d+$/);
  await js('document.querySelector("#dashboard button[aria-pressed=true]").click()');
  await wait('document.querySelector(".control-form .feedback").textContent === "State confirmed"');
  assert.equal(await js('document.querySelector("button.control").getAttribute("aria-pressed")'), 'false');
  const clock = await js('document.getElementById("clock").textContent');
  await js('var realNow = Date.now; Date.now = function () { return realNow() + 61000; }');
  await wait(`document.getElementById('clock').textContent !== ${JSON.stringify(clock)}`);
  await js('Date.now = realNow');
  assert.equal(await js(`document.getElementById('panel-menu').open`), false);
  await command('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 100, y: 20 }] });
  await command('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 100, y: 95 }] });
  await command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await wait(`document.getElementById('panel-menu').open`);
  await wait(`!document.getElementById('panel-menu').open`, 70);
  await js(`document.querySelector('#panel-menu summary').click()`);
  await wait(`document.getElementById('panel-menu').open`);
  await js(`document.querySelector('a[href="/edit"]').click()`);
  await wait('document.querySelector("#board [data-widget]")');
  await wait('document.getElementById("zone-choice").options.length > 0');
  await js(`document.getElementById('timezone-settings').open = true;
    var search = document.getElementById('zone-query'); search.value = 'Moscow'; search.dispatchEvent(new Event('input'));
    if (!document.getElementById('save-zone').disabled) { throw Error('First search match must not be selected'); }
    var choice = document.getElementById('zone-choice'); choice.value = 'Europe/Moscow'; choice.dispatchEvent(new Event('change'));
    document.getElementById('save-zone').click()`);
  await wait('document.getElementById("current-zone").textContent === "Current: Europe/Moscow"');
  assert.equal(await js(`(function () {
    document.querySelector('[data-theme-choice="light"]').click();
    return Array.prototype.every.call(document.querySelectorAll('[data-theme-choice], [data-palette-choice]'), function (choice) { return choice.disabled; });
  }())`), true, 'Appearance choices should be visibly disabled while saving');
  await wait('document.getElementById("appearance-note").textContent === "Appearance saved."');
  await js(`document.querySelector('[data-palette-choice="ocean"]').click()`);
  await wait('document.documentElement.getAttribute("data-palette") === "ocean" && document.getElementById("appearance-note").textContent === "Appearance saved."');
  await js(`(function () {
    var sensor = '[data-widget="sensor.demo_temperature"]';
    document.querySelector(sensor).click();
    var destination = document.querySelector('[data-cell="11"]'); destination.scrollIntoView({block:'center'});
    var rect = destination.getBoundingClientRect();
    var handle = document.querySelector('[data-grip="light.demo_living"]');
    var touch = { clientX: rect.left + 5, clientY: rect.top + 5 };
    handle.dispatchEvent(Object.assign(new Event('touchstart', { bubbles:true, cancelable:true }), { touches:[touch] }));
    handle.dispatchEvent(Object.assign(new Event('touchend', { bubbles:true, cancelable:true }), { changedTouches:[touch] }));
    if (document.getElementById('selected-id').textContent !== 'sensor.demo_temperature') { throw Error('Invalid drop changed selection'); }
    var free = document.querySelector('[data-cell="8"]'); free.focus(); free.click();
    if (document.activeElement.getAttribute('data-widget') !== 'sensor.demo_temperature') { throw Error('Move lost focus'); }
    document.querySelector('[data-width="2"][data-height="1"]').click();
    window.confirm = function () { return false; };
    document.querySelector('nav a[href="/"]').click();
  }())`);
  assert.equal(await js('location.pathname'), '/edit');
  assert.match(await js(`document.querySelector('[data-widget="sensor.demo_temperature"]').textContent`), /2 × 1/);
  await js(`document.getElementById('save-layout').click()`);
  await wait(`document.querySelector('#dashboard [data-id="sensor.demo_temperature"]')`);
  // iPad 2 in landscape: full screen, status bar, and Safari toolbars.
  for (const height of [768, 748, 704, 672]) {
    await command('Emulation.setDeviceMetricsOverride', { width: 1024, height, deviceScaleFactor: 1, mobile: true });
    const bounds = await js(`({
      page: document.documentElement.scrollHeight,
      top: document.querySelector('.eyebrow').getBoundingClientRect().top,
      bottom: document.querySelector('[data-id="sensor.demo_temperature"] .tile').getBoundingClientRect().bottom,
      version: document.getElementById('panel-version').getBoundingClientRect().bottom
    })`);
    assert.ok(bounds.top >= 0 && bounds.bottom < bounds.version && bounds.version <= height && bounds.page <= height,
      'Three dashboard rows must fit at 1024×' + height + ': ' + JSON.stringify(bounds));
  }
  await command('Emulation.clearDeviceMetricsOverride');
  await js(`document.querySelector('a[href="/edit"]').click()`);
  await wait('document.querySelector("#board [data-widget]")');
  await js(`(function () {
    var handle = document.querySelector('[data-grip="sensor.demo_humidity"]');
    var destination = document.querySelector('[data-cell="10"]'); destination.scrollIntoView({block:'center'});
    var cell = destination.getBoundingClientRect();
    var touch = { clientX: cell.left + 10, clientY: cell.top + 10 };
    handle.dispatchEvent(Object.assign(new Event('touchstart', { bubbles:true, cancelable:true }), { touches:[touch] }));
    handle.dispatchEvent(Object.assign(new Event('touchmove', { bubbles:true, cancelable:true }), { touches:[touch] }));
    handle.dispatchEvent(Object.assign(new Event('touchend', { bubbles:true, cancelable:true }), { changedTouches:[touch] }));
  }())`);
  await wait(`document.querySelectorAll('.board-row')[2].querySelector('[data-widget="sensor.demo_humidity"]')`);
  await js(`var label = document.getElementById('widget-label'); label.value = 'Терморегулятор гостиная Дельта температуры'; label.dispatchEvent(new Event('input'))`);
  await js(`document.querySelector('[data-widget="sensor.demo_temperature"]').click();
    document.querySelector('[data-width="2"][data-height="2"]').click()`);
  assert.match(await js(`document.querySelector('[data-widget="sensor.demo_temperature"]').textContent`), /2 × 2/);
  assert.equal(await js(`document.querySelector('[data-cell="12"]') === null`), true);
  await js(`document.querySelector('[data-widget="binary_sensor.demo_door"]').click();
    document.querySelector('[data-width="1"][data-height="2"]').click()`);
  assert.match(await js(`document.getElementById('edit-note').textContent`), /occupied/);
  assert.match(await js(`document.querySelector('[data-widget="binary_sensor.demo_door"]').textContent`), /1 × 1/);
  await js(`document.querySelector('[data-cell="11"]').click();
    document.querySelector('[data-width="1"][data-height="2"]').click()`);
  assert.match(await js(`document.querySelector('[data-widget="binary_sensor.demo_door"]').textContent`), /1 × 2/);
  assert.equal(await js(`document.querySelector('[data-cell="15"]') === null`), true);
  await js('document.querySelector("#device-search input").value="outdoor"; document.querySelector("#device-search button").click()');
  await wait('document.querySelector("#results button") && /Outdoor temperature/.test(document.querySelector("#results").textContent)');
  await js(`document.querySelector('#results button').click();
    var type = document.querySelector('#device-search select'); type.value = 'weather'; type.dispatchEvent(new Event('change'));`);
  assert.equal(await js('document.getElementById("add-widget").disabled'), true);
  await js(`var type = document.querySelector('#device-search select'); type.value = 'all'; type.dispatchEvent(new Event('change'));`);
  await wait('document.querySelector("#results button") && /Outdoor temperature/.test(document.querySelector("#results").textContent)');
  await js('document.querySelector("#results button").click(); document.getElementById("add-widget").click()');
  await js(`var type = document.querySelector('#device-search select'); type.value = 'climate';
    document.querySelector('#device-search input').value = ''; document.querySelector('#device-search button').click()`);
  await wait('document.querySelector("#results button") && /Hall thermostat/.test(document.querySelector("#results").textContent)');
  await js(`document.querySelector('#results button').click(); document.getElementById('add-label').value = 'Терморегулятор гостиная Кондиционер'; document.getElementById('add-widget').click();
    document.querySelector('[data-cell="16"]').click(); document.querySelector('[data-width="2"][data-height="2"]').click()`);
  assert.match(await js(`document.querySelector('[data-widget="climate.demo_hall"]').textContent`), /2 × 2/);
  await js(`var type = document.querySelector('#device-search select'); type.value = 'script'; type.dispatchEvent(new Event('change'));`);
  await wait(`document.querySelector('#results button') && /Demo routine/.test(document.querySelector('#results').textContent)`);
  await js(`document.querySelector('#results button').click()`);
  assert.match(await js(`document.getElementById('preview').textContent`), /Run \/ status/);
  await js(`document.getElementById('add-widget').click();
    var type = document.querySelector('#device-search select'); type.value = 'light'; type.dispatchEvent(new Event('change'));`);
  await wait(`Array.prototype.some.call(document.querySelectorAll('#results button'), function (button) { return /Demo color light/.test(button.textContent); })`);
  await js(`Array.prototype.find.call(document.querySelectorAll('#results button'), function (button) {
      return /Demo color light/.test(button.textContent);
    }).click(); document.getElementById('add-widget').click();
    var type = document.querySelector('#device-search select'); type.value = 'humidifier'; type.dispatchEvent(new Event('change'));`);
  await wait(`document.querySelector('#results button') && /Demo humidifier/.test(document.querySelector('#results').textContent)`);
  await js(`document.querySelector('#results button').click(); document.getElementById('add-widget').click();
    document.getElementById('save-layout').click()`);
  await wait(`document.querySelector('#dashboard [data-id="sensor.demo_outside"]')`);
  assert.equal(await js('document.documentElement.getAttribute("data-theme")'), 'light');
  assert.equal(await js('document.documentElement.getAttribute("data-palette")'), 'ocean');
  assert.equal(await js('!!document.querySelector(".climate-console")'), true);
  assert.equal(await js('document.getElementById("timezone-label").textContent'), 'Europe/Moscow');
  await wait(`document.querySelector('.climate [data-target="temperature"] button[data-direction="up"]:not(:disabled)')`);
  await js(`document.querySelector('.climate [data-target="temperature"] button[data-direction="up"]').click()`);
  await wait(`document.querySelector('.climate [data-target="temperature"] strong').textContent === '22.5 °C'`);
  const geometry = `JSON.stringify(Array.prototype.map.call(document.querySelectorAll('.widget-grid > .slot'), function(slot) {
    var rect = slot.getBoundingClientRect(); return [rect.left, rect.top, rect.width, rect.height];
  }))`;
  const beforeMode = await js(geometry);
  assert.equal(await js(`(function () {
    var wide = document.querySelector('[data-id="sensor.demo_temperature"]').getBoundingClientRect();
    var normal = document.querySelector('[data-id="sensor.demo_humidity"]').getBoundingClientRect();
    return wide.top === normal.top && wide.height === normal.height * 2 && wide.right <= normal.left;
  }())`), true);
  await js(`document.querySelector('.climate-disclosure summary').click()`);
  await wait(`document.querySelector('.climate-disclosure').open`);
  assert.equal(await js(geometry), beforeMode);
  await js(`(function () {
    var trigger = document.querySelector('.climate-disclosure summary');
    window.scrollBy(0, trigger.getBoundingClientRect().bottom - window.innerHeight + 12);
  }())`);
  await wait(`document.querySelector('.climate-disclosure').classList.contains('opens-up')`);
  assert.equal(await js(`(function () {
    var menu = document.querySelector('.climate-options').getBoundingClientRect();
    var off = document.querySelector('.climate-modes button[value="off"]').getBoundingClientRect();
    return menu.top >= 0 && menu.bottom <= window.innerHeight && off.width >= 44 && off.height >= 44;
  }())`), true, 'Mode menu and touch targets must fit the viewport');
  await js(`document.querySelector('.climate-modes button[value="cool"]').click()`);
  await wait(`document.querySelector('.climate-mode').textContent === 'Cooling'`);
  assert.equal(await js(`document.querySelector('.climate-disclosure').open`), false);
  assert.equal(await js(`document.querySelector('[data-id="sensor.demo_temperature"]').getAttribute('data-size')`), '2x2');
  assert.equal(await js(`document.querySelector('[data-id="binary_sensor.demo_door"]').getAttribute('data-size')`), '1x2');
  for (const [width, height] of [[1024, 768], [768, 1024], [375, 667]]) {
    await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    assert.equal(await js('document.documentElement.scrollWidth <= window.innerWidth'), true);
    const space = await js(`(function () {
      var tile = document.querySelector('.climate').getBoundingClientRect();
      var summary = document.querySelector('.climate-disclosure summary').getBoundingClientRect();
      var stepper = document.querySelector('.climate-overview .climate-stepper').getBoundingClientRect();
      var heading = document.querySelector('.climate .tile-label').getBoundingClientRect();
      return { bottom: tile.bottom - Math.max(summary.bottom, stepper.bottom), right: tile.right - Math.max(summary.right, stepper.right),
               headingGap: summary.left - heading.right, controlsGap: stepper.top - summary.bottom };
    }())`);
    assert.ok(Object.values(space).every(gap => gap >= 0), 'Climate controls overlap or overflow the ' + width + 'px tile: ' + JSON.stringify(space));
    const sensor = await js(`(function () {
      var tile = document.querySelector('[data-id="sensor.demo_humidity"]');
      var label = tile.querySelector('.tile-label');
      var value = tile.querySelector('.tile-value'), unit = tile.querySelector('.tile-unit');
      var text = label.querySelector('.tile-name');
      var vb = value.getBoundingClientRect(), ub = unit.getBoundingClientRect();
      return {wrap: !!text && getComputedStyle(text).whiteSpace === 'normal',
              lines: !!text && text.clientHeight <= 36 && text.clientHeight > 18,
              aligned: ub.left >= vb.right && ub.top < vb.bottom && ub.bottom < vb.bottom};
    }())`);
    assert.deepEqual(sensor, {wrap: true, lines: true, aligned: true}, 'Bad sensor text layout at ' + width + 'px');
  }
  await js(`var lamp = document.querySelector('[data-id="light.demo_color"]');`);
  await wait(`lamp.querySelector('.control:not(:disabled)')`);
  assert.equal(await js(`lamp.querySelector('.light-disclosure').hidden`), false);
  assert.equal(await js(`document.querySelector('[data-id="light.demo_living"] .light-disclosure').hidden`), true);
  await js(`lamp.querySelector('.control').click()`);
  await wait(`lamp.querySelector('.tile-value').textContent === 'Off'`);
  const point = await js(`(function () {
    var summary = lamp.querySelector('summary'); summary.scrollIntoView();
    var box = summary.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  }())`);
  assert.equal(await js(`lamp.querySelector('summary').contains(document.elementFromPoint(${point.x}, ${point.y}))`), true,
    'The full-tile power button must not cover the light settings button');
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  await wait(`lamp.querySelector('.light-disclosure').open`);
  await wait(`(function () {
    var menu = lamp.querySelector('.light-options').getBoundingClientRect();
    return menu.top >= 0 && menu.bottom <= window.innerHeight && menu.left >= 0 && menu.right <= window.innerWidth;
  }())`);
  await js(`var range = lamp.querySelector('input[type=range]'); range.value = '37'; range.dispatchEvent(new Event('input', { bubbles: true }))`);
  assert.equal(await js(`lamp.querySelector('.light-draft').textContent`), '37%');
  assert.equal(await js(`!!lamp.querySelector('.light-feedback')`), true);
  await js(`lamp.querySelector('[data-action=brightness] button').click()`);
  await wait(`lamp.querySelector('.tile-value').textContent === 'On' && lamp.querySelector('.light-feedback').textContent === 'Settings sent'`);
  await js(`lamp.querySelector('[data-rgb="#7ea7ff"]').click()`);
  assert.equal(await js(`lamp.querySelector('[data-action=color] input[name=value]').value`), '#7ea7ff');
  await js(`lamp.querySelector('[data-action=color] button[type=submit]').click()`);
  await wait(`lamp.querySelector('.light-feedback').textContent === 'Settings sent'`);
  await js(`var rgb = lamp.querySelector('[data-action=color] input[name=value]');
    rgb.value = '#ee33aa'; rgb.dispatchEvent(new Event('input', { bubbles: true }));
    lamp.querySelector('[data-action=color] button[type=submit]').click()`);
  await wait(`lamp.querySelector('.light-feedback').textContent === 'Settings sent'`);
  assert.equal(await js(`range.value`), '37');
  await js(`lamp.querySelector('summary').click()`);
  await wait(`!lamp.querySelector('.light-disclosure').open`);
  await js(`var humidifier = document.querySelector('.humidifier-tile')`);
  await wait(`humidifier.querySelector('.humidifier-toggle:not(:disabled)')`);
  assert.equal(await js(`humidifier.querySelector('.humidifier-current').textContent`), '42%');
  await js(`var power = humidifier.querySelector('.humidifier-toggle'),
    minus = humidifier.querySelector('[value=humidity_down]'), plus = humidifier.querySelector('[value=humidity_up]'),
    level = humidifier.querySelector('.humidifier-target'), offColor = getComputedStyle(humidifier).backgroundColor`);
  assert.equal(await js(`!!(minus && plus)`), true, 'Humidity steps must be on the card');
  assert.match(await js(`plus.getAttribute('aria-label')`), /Demo humidifier/);
  await js('power.click()');
  await wait(`humidifier.querySelector('.humidifier-power').textContent === 'On'`);
  assert.notEqual(await js('getComputedStyle(humidifier).backgroundColor'), await js('offColor'));
  assert.equal(await js(`plus.click(); power.disabled && plus.disabled && minus.disabled`), true);
  await wait(`level.textContent === '51%'`);
  await js('minus.click()');
  await wait(`level.textContent === '50%'`);
  assert.equal(await js(`humidifier.querySelector('details').open`), false);
  for (const [width, height] of [[1024, 748], [375, 667]]) {
    await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    assert.equal(await js(`(function () {
      var box = humidifier.getBoundingClientRect();
      var controls = [power, minus, plus, humidifier.querySelector('summary')];
      var elements = controls.concat([level, humidifier.querySelector('.tile-label'),
        humidifier.querySelector('.humidifier-current'), humidifier.querySelector('.humidifier-power-feedback')]);
      return elements.every(function (element, i) {
        var r = element.getBoundingClientRect();
        return (i >= controls.length || (r.width >= 44 && r.height >= 44)) &&
          r.top >= box.top && r.bottom <= box.bottom && r.left >= box.left && r.right <= box.right &&
          elements.slice(0, i).every(function (other) {
            var b = other.getBoundingClientRect();
            return r.bottom <= b.top || r.top >= b.bottom || r.left >= b.right || r.right <= b.left;
          });
      });
    }())`), true, 'Humidifier controls and readings must fit at ' + width + 'px');
  }
  await js(`var humidityMenu = humidifier.querySelector('summary'); humidityMenu.scrollIntoView(); humidityMenu.click()`);
  await wait(`humidifier.querySelector('details').open`);
  await js(`var target = humidifier.querySelector('input[type=number]'); target.value = '70';
    target.dispatchEvent(new Event('input', { bubbles: true })); target.form.querySelector('button').click()`);
  await wait(`level.textContent === '70%' && !minus.disabled`);
  assert.equal(await js('plus.disabled'), true);
  await js(`var mode = humidifier.querySelector('select'); mode.value = 'sleep';
    mode.dispatchEvent(new Event('change', { bubbles: true })); mode.form.querySelector('button').click()`);
  await wait(`humidifier.querySelector('.humidifier-feedback').textContent === 'State confirmed' && mode.value === 'sleep'`);
  await js(`humidityMenu.click(); power.click()`);
  await wait(`power.getAttribute('aria-pressed') === 'false' && !power.disabled`);
  assert.equal(await js('getComputedStyle(humidifier).backgroundColor'), await js('offColor'));
  assert.equal(await js('plus.disabled'), true);
  const palettes = ['sage', 'graphite', 'ocean', 'teal', 'indigo', 'lavender', 'amber', 'terracotta'];
  for (const theme of ['dark', 'light']) {
    const backgrounds = new Set();
    for (const palette of palettes) {
      const result = await js(`(function () {
        document.documentElement.setAttribute('data-theme', '${theme}');
        document.documentElement.setAttribute('data-palette', '${palette}');
        function colors(selector) { return getComputedStyle(document.querySelector(selector)); }
        function luminance(rgb) {
          return rgb.match(/\\d+/g).slice(0, 3).map(function (n) { var c = Number(n) / 255;
            return c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4);
          }).reduce(function (n, c, i) { return n + c * [.2126, .7152, .0722][i]; }, .05);
        }
        function contrast(fg, bg) { var a = luminance(fg), b = luminance(bg); return Math.max(a, b) / Math.min(a, b); }
        var tile = colors('.climate-console'), body = colors('body'), controls = colors('.climate-console .climate-stepper button');
        return {bg: body.backgroundColor, clock: contrast(colors('#clock').color, body.backgroundColor),
          label: contrast(colors('.climate-console .tile-label').color, tile.backgroundColor),
          unit: contrast(colors('[data-id="sensor.demo_temperature"] .tile-unit').color, colors('[data-id="sensor.demo_temperature"] .tile').backgroundColor),
          link: contrast(colors('nav a').color, body.backgroundColor),
          buttons: contrast(controls.color, controls.backgroundColor)};
      }())`);
      backgrounds.add(result.bg);
      for (const [key, score] of Object.entries(result)) {
        if (key !== 'bg') assert.ok(score >= 4.5, `${palette}/${theme} ${key} contrast: ${score}`);
      }
    }
    assert.equal(backgrounds.size, 8, `All ${theme} palettes must have distinct backgrounds`);
  }
  await wait(`document.querySelector('.script-tile button:not(:disabled)')`);
  assert.equal(await js(`document.querySelector('.script-status').textContent`), 'Idle');
  await js(`document.querySelector('.script-tile button').click()`);
  await wait(`document.querySelector('.script-status').textContent === 'Running'`);
  assert.equal(await js(`document.querySelector('.script-tile button').disabled`), true);
  // HA polling and dashboard polling can be out of phase.
  const interval = await js(`Number(document.getElementById('dashboard').getAttribute('data-interval'))`);
  await wait(`document.querySelector('.script-status').textContent === 'Idle' && !document.querySelector('.script-tile button').disabled`, (2 * interval + 5) * 10);
  await command('Page.enable');
  await command('Page.addScriptToEvaluateOnNewDocument', { source: `(function () {
    var RealXHR = window.XMLHttpRequest, realTimeout = window.setTimeout;
    window.setTimeout = function (fn, delay) { return realTimeout(fn, Math.min(delay, 650)); };
    window.XMLHttpRequest = function () {
      var native = new RealXHR(), path, method, fake = this;
      this.open = function (verb, url) { method = verb; path = url; native.open(verb, url, true); };
      this.setRequestHeader = function (key, value) { native.setRequestHeader(key, value); };
      this.send = function (body) {
        if (path === '/data' || (path === '/control' && method === 'POST')) {
          realTimeout(function () { fake.status = path === '/data' ? 503 : 502; fake.responseText = '{}'; fake.onload(); }, path === '/data' ? 15 : 1000);
        } else { native.onload = function () { fake.status = native.status; fake.responseText = native.responseText; fake.onload(); }; native.send(body); }
      };
    };
  }());` });
  await command('Page.reload');
  await wait('document.readyState === "complete" && typeof realNow === "undefined" && document.querySelector("#dashboard .control:not(:disabled)")');
  await js('document.querySelector("#dashboard .control:not(:disabled)").click()');
  await wait('document.getElementById("connection").textContent === "Connection lost"');
  await wait('document.querySelector(".feedback.error")');
  assert.equal(await js('Array.prototype.every.call(document.querySelectorAll(".control"), function (button) { return button.disabled; })'), true);
  assert.equal(await js('document.getElementById("clock-sync").textContent'), 'Clock not synchronized');
  assert.equal(await js('Array.prototype.every.call(document.querySelectorAll(".climate button, .climate select"), function (input) { return input.disabled; })'), true);
  assert.equal(await js(`document.querySelector('.script-status').textContent`), 'Unavailable');
  assert.equal(await js(`document.querySelector('[data-id="light.demo_color"] .control').disabled`), true);
  assert.equal(await js(`Array.prototype.every.call(document.querySelectorAll('.light-form button, .light-form input[name=value]'), function (input) { return input.disabled; })`), true);
  assert.equal(await js(`!!document.querySelector('.humidifier-tile button:enabled')`), false);
  console.log('Browser smoke passed: hidden menu, light, RGB light, climate, humidifier and script controls (including outage), clock, weather, themes, grid, focus, draft protection, catalogue and time zone.');
} finally {
  if (socket) { socket.close(); }
  chrome.kill();
  await closed;
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
