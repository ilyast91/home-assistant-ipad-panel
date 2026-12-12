(function () {
  'use strict';
  var root = document.getElementById('dashboard');
  if (!root || !window.XMLHttpRequest) { return; }
  function setupMenu(menu) {
    if (!menu) { return; }
    var trigger = menu.querySelector('summary'), menuTimer, swipe;
    function closeMenu() {
      var moveFocus = menu.contains(document.activeElement) && document.activeElement !== trigger;
      menu.removeAttribute('open');
      if (moveFocus) { trigger.focus(); }
    }
    function hideLater() {
      window.clearTimeout(menuTimer);
      menuTimer = window.setTimeout(closeMenu, 5000);
    }
    trigger.addEventListener('click', hideLater, false);
    menu.addEventListener('focusin', hideLater, false);
    document.addEventListener('click', function (event) {
      if (!menu.contains(event.target) && menu.hasAttribute('open')) { closeMenu(); }
    }, false);
    document.addEventListener('keydown', function (event) {
      if (event.keyCode === 27 && menu.hasAttribute('open')) { closeMenu(); }
    }, false);
    document.addEventListener('touchstart', function (event) {
      var touch = event.touches[0];
      swipe = event.touches.length === 1 && touch.clientY <= 44 ? touch : null;
    }, false);
    document.addEventListener('touchend', function (event) {
      var touch = event.changedTouches[0];
      if (swipe && touch && touch.clientY - swipe.clientY >= 45 && Math.abs(touch.clientX - swipe.clientX) < 60) {
        menu.setAttribute('open', '');
        hideLater();
      }
      swipe = null;
    }, false);
    document.addEventListener('touchcancel', function () { swipe = null; }, false);
  }
  setupMenu(document.getElementById('panel-menu'));
  var slots = root.querySelectorAll('[data-id]'), pending = {}, serial = 0, applied = 0;
  var interval = Number(root.getAttribute('data-interval')) * 1000;
  var clockEpoch = Number(root.getAttribute('data-clock')), syncedAt = Date.now(), connected = true;
  var weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function text(id, value) { document.getElementById(id).textContent = value; }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function tick() {
    // The server encodes its local wall time as UTC fields for clients without time-zone support.
    var local = new Date(clockEpoch + Date.now() - syncedAt);
    text('clock', pad(local.getUTCHours()) + ':' + pad(local.getUTCMinutes()));
    text('date', weekdays[local.getUTCDay()] + ', ' + pad(local.getUTCDate()) + ' ' + months[local.getUTCMonth()]);
  }
  function request(method, path, body, done) {
    var xhr = new XMLHttpRequest();
    xhr.open(method, path, true);
    xhr.setRequestHeader('Accept', 'application/json');
    if (body) { xhr.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded'); }
    xhr.timeout = 25000;
    xhr.onload = function () {
      var result;
      try { result = JSON.parse(xhr.responseText); } catch (err) { result = {}; }
      done(xhr.status, result);
    };
    xhr.onerror = xhr.ontimeout = function () { done(0, {}); };
    xhr.send(body || null);
  }
  function climateAvailability(slot) {
    var inputs = slot.querySelectorAll('button[data-available]');
    var busy = pending[slot.getAttribute('data-id')];
    for (var i = 0; i < inputs.length; i += 1) {
      inputs[i].disabled = !!busy || !connected || inputs[i].getAttribute('data-available') !== 'yes';
    }
  }
  function updateClimate(slot, state, stale) {
    state = state || { available: false, targets: [], modes: [] };
    var unit = state.unit ? ' ' + state.unit : '', rows = slot.querySelectorAll('[data-target]');
    var targets = {}, i, j, target, buttons, active = state.available && !stale;
    slot.querySelector('.climate-current').textContent = state.current == null ? '—' : state.current + unit;
    var labels = slot.querySelectorAll('.climate-mode');
    for (i = 0; i < labels.length; i += 1) { labels[i].textContent = state.modeLabel || 'Unavailable'; }
    for (i = 0; i < state.targets.length; i += 1) { targets[state.targets[i].key] = state.targets[i]; }
    for (i = 0; i < rows.length; i += 1) {
      target = targets[rows[i].getAttribute('data-target')];
      rows[i].hidden = !target;
      rows[i].querySelector('strong').textContent = target ? target.value + unit : '—';
      buttons = rows[i].querySelectorAll('button');
      for (j = 0; j < buttons.length; j += 1) {
        buttons[j].setAttribute('data-available', active && target && target[buttons[j].getAttribute('data-direction')] ? 'yes' : 'no');
      }
    }
    var form = slot.querySelector('.climate-modes');
    var signature = state.modes.map(function (mode) { return mode.id; }).join(',');
    var disclosure = slot.querySelector('.climate-disclosure');
    disclosure.hidden = !signature && (!targets.target_temp_low || !!slot.querySelector('.climate-console'));
    slot.querySelector('.climate-readonly').hidden = !disclosure.hidden;
    if (disclosure.hidden) { disclosure.removeAttribute('open'); }
    if (form.getAttribute('data-modes') !== signature) {
      var list = form.querySelector('.climate-mode-list');
      list.textContent = '';
      for (i = 0; i < state.modes.length; i += 1) {
        var option = document.createElement('button');
        option.type = 'submit'; option.name = 'value'; option.value = state.modes[i].id;
        option.textContent = state.modes[i].label;
        list.appendChild(option);
      }
      form.setAttribute('data-modes', signature);
    }
    buttons = form.querySelectorAll('button');
    for (i = 0; i < buttons.length; i += 1) {
      buttons[i].setAttribute('data-available', active ? 'yes' : 'no');
      buttons[i].setAttribute('aria-pressed', buttons[i].value === state.mode ? 'true' : 'false');
    }
    climateAvailability(slot);
  }
  function lightAvailability(tile, active) {
    var controls = tile.querySelectorAll('.light-form input[name=value], .light-form button, .control-form button');
    for (var i = 0; i < controls.length; i += 1) {
      controls[i].disabled = !active || controls[i].form.hidden;
    }
  }
  function updateLightInput(tile, action, supported, value) {
    var form = tile.querySelector('.light-form[data-action=' + action + ']'), input = form.elements.value;
    form.hidden = !supported;
    value = String(value);
    if (!input.hasAttribute('data-edited') && document.activeElement !== input) {
      input.value = value;
      if (action === 'brightness') { form.querySelector('.light-draft').textContent = value + '%'; }
    }
  }
  function updateLight(tile, state, stale) {
    state = state || {};
    var active = connected && !stale && (state.power === 'on' || state.power === 'off');
    var on = state.power === 'on', power = tile.querySelector('.light-power'), level = tile.querySelector('.light-level');
    var swatch = tile.querySelector('.light-swatch'), toggle = tile.querySelector('.light-toggle');
    var powerText = active ? (on ? 'On' : 'Off') : 'Unavailable';
    var levelText = active && state.brightness != null ? state.brightness + '%' : '—';
    if (power) {
      if (power.textContent !== powerText) { power.textContent = powerText; }
      if (level.textContent !== levelText) { level.textContent = levelText; }
      if (state.power) { level.hidden = !state.canDim; }
      swatch.hidden = !active || !state.color;
      swatch.style.backgroundColor = state.color || '';
    }
    var disclosure = tile.querySelector('.light-disclosure');
    if (!disclosure) { return; }
    if (state.power) {
      if (toggle) {
        toggle.value = on ? 'turn_off' : 'turn_on';
        toggle.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      disclosure.hidden = !state.canDim && !state.canColor;
      var title = state.canColor ? 'Color / dim' : 'Brightness', summary = disclosure.querySelector('summary');
      if (summary.textContent !== title) { summary.textContent = title; }
      summary.setAttribute('aria-label', state.canColor ? 'Color & brightness' : 'Brightness');
      if (disclosure.hidden) { disclosure.removeAttribute('open'); }
      updateLightInput(tile, 'brightness', state.canDim, state.brightness == null ? 100 : state.brightness);
      updateLightInput(tile, 'color', state.canColor, state.color || '#ffffff');
    }
    tile.setAttribute('data-light-active', active ? 'yes' : 'no');
    lightAvailability(tile, active);
  }
  function humidifierAvailability(tile, active) {
    var controls = tile.querySelectorAll('button, input[name=value], select');
    for (var i = 0; i < controls.length; i += 1) {
      controls[i].disabled = !active || controls[i].form.hidden || controls[i].getAttribute('data-available') === 'no';
    }
  }
  function updateHumidifier(tile, state, stale) {
    state = state || {};
    var active = connected && !stale && (state.power === 'on' || state.power === 'off');
    var on = state.power === 'on', toggle = tile.querySelector('.humidifier-toggle');
    var readings = {
      power: active ? (on ? 'On' : 'Off') : 'Unavailable',
      current: state.current == null ? '—' : state.current + '%',
      target: state.target == null ? '—' : state.target + '%'
    };
    for (var key in readings) {
      if (Object.prototype.hasOwnProperty.call(readings, key)) {
        var label = tile.querySelector('.humidifier-' + key);
        if (label.textContent !== readings[key]) { label.textContent = readings[key]; }
      }
    }
    if (active && on) { tile.classList.add('is-on'); }
    else { tile.classList.remove('is-on'); }
    tile.querySelector('.humidity-stepper').hidden = state.target == null;
    if (!toggle) { return; }
    var steps = tile.querySelectorAll('[data-direction]');
    for (var j = 0; j < steps.length; j += 1) {
      var next = state[steps[j].getAttribute('data-direction')];
      steps[j].setAttribute('data-available', next == null ? 'no' : 'yes');
    }
    if (state.power) {
      toggle.value = on ? 'turn_off' : 'turn_on';
      toggle.setAttribute('aria-pressed', on ? 'true' : 'false');
      var modes = state.modes || [], disclosure = tile.querySelector('.humidifier-disclosure');
      var target = tile.querySelector('[data-action=humidity]'), input = target.elements.value;
      var mode = tile.querySelector('[data-action=mode]'), select = mode.elements.value;
      disclosure.hidden = !state.canSet && !modes.length;
      if (disclosure.hidden) { disclosure.removeAttribute('open'); }
      target.hidden = !state.canSet;
      input.min = state.min; input.max = state.max;
      if (!input.hasAttribute('data-edited') && document.activeElement !== input) {
        input.value = state.target == null ? '' : Math.min(state.max, Math.max(state.min, Math.round(state.target)));
      }
      mode.hidden = !modes.length;
      var signature = JSON.stringify(modes);
      if (select.getAttribute('data-modes') !== signature) {
        var picked = select.value;
        select.textContent = '';
        for (var i = 0; i < modes.length; i += 1) {
          var option = document.createElement('option');
          option.value = option.textContent = modes[i];
          select.appendChild(option);
        }
        if (modes.indexOf(picked) !== -1) { select.value = picked; }
        else { select.removeAttribute('data-edited'); }
        select.setAttribute('data-modes', signature);
      }
      if (!select.hasAttribute('data-edited') && document.activeElement !== select && state.mode) { select.value = state.mode; }
    }
    tile.setAttribute('data-active', active ? 'yes' : 'no');
    humidifierAvailability(tile, active);
  }
  function apply(data, version, only) {
    var i, slot, id, value, button, flag, unit, status, state;
    if ((!only && version < applied) || !data.values) { return; }
    if (!only) {
      applied = version;
      connected = true;
      clockEpoch = data.clockEpoch;
      syncedAt = Date.now();
      tick();
      text('timezone-label', data.zoneLabel);
      text('clock-sync', '');
      text('last-update', data.updated);
      text('connection', data.status);
      document.getElementById('update').className = 'update' + (data.stale ? ' warning' : '');
      document.getElementById('weather-card').hidden = !data.weather;
      if (data.weather) {
        text('weather-value', data.weather.value + ' ' + data.weather.unit);
        text('weather-condition', data.weather.condition);
        text('weather-icon', data.weatherIcon);
      }
    }
    for (i = 0; i < slots.length; i += 1) {
      slot = slots[i];
      id = slot.getAttribute('data-id');
      if (pending[id] || (only && only !== id)) { continue; }
      value = data.values[id] || ['—', ''];
      button = slot.querySelector('button.control');
      status = slot.querySelector('.script-status');
      var light = slot.querySelector('.light-tile'), humidifier = slot.querySelector('.humidifier-tile');
      if (light) { updateLight(light, (data.lights || {})[id], data.stale); }
      if (slot.querySelector('.climate')) {
        updateClimate(slot, (data.climates || {})[id], data.stale);
      } else if (humidifier) {
        updateHumidifier(humidifier, (data.humidifiers || {})[id], data.stale);
      } else if (status) {
        state = 'Unavailable';
        if (connected && !data.stale) {
          if (value[0] === 'on') { state = 'Running'; }
          if (value[0] === 'off') { state = 'Idle'; }
        }
        if (status.textContent !== state) { status.textContent = state; }
        if (button) {
          button.setAttribute('data-available', state === 'Idle' ? 'yes' : 'no');
          button.disabled = state !== 'Idle';
        }
      } else if (button) {
        flag = value[0] === 'on';
        button.className = 'tile control' + (flag ? ' is-on' : '');
        button.value = flag ? 'turn_off' : 'turn_on';
        button.setAttribute('aria-pressed', flag ? 'true' : 'false');
        button.setAttribute('data-available', !data.stale && (value[0] === 'on' || value[0] === 'off') ? 'yes' : 'no');
        button.disabled = !connected || button.getAttribute('data-available') !== 'yes';
        button.querySelector('.tile-value').textContent = flag ? 'On' : (value[0] === 'off' ? 'Off' : 'Unavailable');
      } else if (!light) {
        slot.querySelector('.tile-value').textContent = value[0] === 'unavailable' || value[0] === 'unknown' ? 'Unavailable' : value[0];
        unit = slot.querySelector('.tile-unit');
        if (unit) { unit.textContent = value[1]; }
      }
    }
  }
  function poll() {
    var version = ++serial;
    request('GET', '/data', null, function (code, data) {
      if (code === 401) { window.location.replace('/'); return; }
      if (code === 200 && data.values) { apply(data, version); }
      else if (version >= applied) {
        connected = false;
        text('connection', 'Connection lost');
        text('clock-sync', 'Clock not synchronized');
        document.getElementById('update').className = 'update warning';
        var buttons = root.querySelectorAll('.control, .climate button');
        for (var i = 0; i < buttons.length; i += 1) { buttons[i].disabled = true; }
        var statuses = root.querySelectorAll('.script-status');
        for (i = 0; i < statuses.length; i += 1) {
          if (statuses[i].textContent !== 'Unavailable') { statuses[i].textContent = 'Unavailable'; }
        }
        var lights = root.querySelectorAll('.light-tile');
        for (i = 0; i < lights.length; i += 1) { updateLight(lights[i], null, true); }
        var humidifiers = root.querySelectorAll('.humidifier-tile');
        for (i = 0; i < humidifiers.length; i += 1) { updateHumidifier(humidifiers[i], null, true); }
      }
      window.setTimeout(poll, connected ? interval : Math.min(interval, 5000));
    });
  }
  function control(event) {
    event.preventDefault();
    var form = this, button = form.querySelector('button'), feedback = form.querySelector('.feedback');
    var id = form.elements.id.value, focused = document.activeElement === button, script = button.value === 'run';
    var light = form.parentElement.classList.contains('light-auto') ? form.parentElement : null;
    if (button.disabled || pending[id]) { return; }
    pending[id] = true;
    if (light) { lightAvailability(light, false); }
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    feedback.className = 'feedback';
    feedback.textContent = script ? 'Starting…' : 'Working…';
    request('POST', '/control', 'csrf=' + encodeURIComponent(form.elements.csrf.value) +
      '&id=' + encodeURIComponent(id) + '&action=' + encodeURIComponent(button.value), function (code, result) {
      delete pending[id];
      button.removeAttribute('aria-busy');
      button.disabled = !connected || button.getAttribute('data-available') !== 'yes';
      // Ignore polls started before the command finished; their state may predate confirmation.
      applied = ++serial;
      if (code === 200) { apply(result, applied, id); }
      else if (light) { lightAvailability(light, connected && light.getAttribute('data-light-active') === 'yes'); }
      feedback.className = 'feedback' + (code === 200 ? '' : ' error');
      feedback.textContent = code === 200 ? (script ? 'Run request sent' : 'State confirmed') :
        (result.error || (script ? 'Could not confirm the launch. Check Home Assistant.' : 'Could not confirm. Check the device and try again.'));
      if (focused && document.activeElement === document.body && !button.disabled) { button.focus(); }
    });
  }
  function climateControl(event) {
    event.preventDefault();
    var form = this, id = form.elements.id.value, mode = form.elements.action.value === 'mode';
    var button = mode ? (event.submitter || form._picked) : form.querySelector('button');
    form._picked = null;
    var slot = form.parentNode;
    while (slot && slot.getAttribute('data-id') !== id) { slot = slot.parentElement; }
    if (!slot || !button || button.disabled || pending[id]) { return; }
    var feedback = slot.querySelector('.feedback');
    var value = mode ? button.value : '', focused = document.activeElement === button;
    pending[id] = true;
    climateAvailability(slot);
    slot.setAttribute('aria-busy', 'true');
    feedback.className = 'feedback'; feedback.textContent = 'Working…';
    request('POST', '/climate', 'csrf=' + encodeURIComponent(form.elements.csrf.value) +
      '&id=' + encodeURIComponent(id) + '&action=' + encodeURIComponent(form.elements.action.value) +
      '&value=' + encodeURIComponent(value), function (code, result) {
      delete pending[id]; slot.removeAttribute('aria-busy');
      applied = ++serial;
      if (code === 200) {
        apply(result, applied, id);
        if (mode) {
          var disclosure = slot.querySelector('.climate-disclosure');
          disclosure.removeAttribute('open');
          if (focused) { disclosure.querySelector('summary').focus(); }
        }
      }
      climateAvailability(slot);
      feedback.className = 'feedback' + (code === 200 ? '' : ' error');
      feedback.textContent = code === 200 ? 'State confirmed' : (result.error || 'Could not confirm. Check the device and try again.');
      if (focused && !(mode && code === 200) && document.activeElement === document.body && !button.disabled) { button.focus(); }
    });
  }
  function lightControl(event) {
    event.preventDefault();
    var form = this, tile = form.parentNode, id = form.elements.id.value;
    while (tile && !tile.classList.contains('light-tile')) { tile = tile.parentElement; }
    var button = form.querySelector('button'), input = form.elements.value;
    if (!tile || button.disabled || pending[id]) { return; }
    var action = input ? form.elements.action.value : button.value;
    var feedback = input ? tile.querySelector('.light-feedback') : tile.querySelector('.feedback');
    var feedbackClass = input ? 'feedback light-feedback' : 'feedback';
    if (action === 'color' && !/^#[0-9a-f]{6}$/i.test(input.value)) {
      feedback.className = feedbackClass + ' error'; feedback.textContent = 'Enter a color like #ffa657.';
      input.focus();
      return;
    }
    var focused = document.activeElement === button || document.activeElement === input;
    pending[id] = true;
    lightAvailability(tile, false);
    tile.setAttribute('aria-busy', 'true');
    feedback.className = feedbackClass; feedback.textContent = 'Working…';
    request('POST', '/light', 'csrf=' + encodeURIComponent(form.elements.csrf.value) +
      '&id=' + encodeURIComponent(id) + '&action=' + encodeURIComponent(action) +
      '&value=' + encodeURIComponent(input ? input.value : ''), function (code, result) {
      delete pending[id]; tile.removeAttribute('aria-busy');
      applied = ++serial;
      if (code === 200) {
        if (input) { input.removeAttribute('data-edited'); }
        apply(result, applied, id);
      } else {
        lightAvailability(tile, connected && tile.getAttribute('data-light-active') === 'yes');
      }
      feedback.className = feedbackClass + (code === 200 ? '' : ' error');
      feedback.textContent = code === 200 ? (input ? 'Settings sent' : 'State confirmed') :
        (result.error || 'Could not update the light. Check Home Assistant.');
      if (focused && document.activeElement === document.body && !button.disabled) { button.focus(); }
    });
  }
  var lightForms = root.querySelectorAll('.light-form');
  function lightInput(event) {
    if (event.target.name !== 'value') { return; }
    event.target.setAttribute('data-edited', '');
    var draft = this.querySelector('.light-draft');
    if (draft) { draft.textContent = event.target.value + '%'; }
  }
  for (var i = 0; i < lightForms.length; i += 1) {
    var form = lightForms[i];
    form.addEventListener('submit', lightControl, false);
    form.addEventListener('input', lightInput, false);
    form.addEventListener('change', lightInput, false);
    var enhancement = form.querySelector('.light-presets, .light-draft');
    if (enhancement) { enhancement.hidden = false; }
  }
  var swatches = root.querySelectorAll('.light-options [data-rgb]');
  for (i = 0; i < swatches.length; i += 1) {
    swatches[i].addEventListener('click', function () {
      var input = this.form.elements.value;
      input.value = this.getAttribute('data-rgb');
      input.setAttribute('data-edited', '');
    }, false);
  }
  function humidifierControl(event) {
    event.preventDefault();
    var form = this, tile = form.parentElement, id = form.elements.id.value;
    while (tile && !tile.classList.contains('humidifier-tile')) { tile = tile.parentElement; }
    var button = form.querySelector('button'), input = form.elements.value;
    if (!tile || button.disabled || pending[id]) { return; }
    var action = input ? form.elements.action.value : button.value;
    var feedback = tile.querySelector(input ? '.humidifier-feedback' : '.humidifier-power-feedback');
    var focused = document.activeElement === button || document.activeElement === input;
    pending[id] = true;
    humidifierAvailability(tile, false);
    tile.setAttribute('aria-busy', 'true');
    feedback.classList.remove('error'); feedback.textContent = 'Working…';
    request('POST', '/humidifier', 'csrf=' + encodeURIComponent(form.elements.csrf.value) +
      '&id=' + encodeURIComponent(id) + '&action=' + encodeURIComponent(action) +
      '&value=' + encodeURIComponent(input ? input.value : ''), function (code, result) {
      delete pending[id]; tile.removeAttribute('aria-busy');
      applied = ++serial;
      if (code === 200) {
        if (input) { input.removeAttribute('data-edited'); }
        apply(result, applied, id);
      } else {
        humidifierAvailability(tile, connected && tile.getAttribute('data-active') === 'yes');
        feedback.classList.add('error');
      }
      feedback.textContent = code === 200 ? 'State confirmed' : (result.error || 'Could not update the humidifier.');
      if (!input && code !== 200) {
        feedback.title = feedback.textContent;
        feedback.textContent = 'Not confirmed';
      } else { feedback.removeAttribute('title'); }
      if (focused && document.activeElement === document.body && !button.disabled) { button.focus(); }
    });
  }
  function humidifierInput(event) {
    if (event.target.name === 'value') { event.target.setAttribute('data-edited', ''); }
  }
  var humidifierForms = root.querySelectorAll('.humidifier-form');
  for (i = 0; i < humidifierForms.length; i += 1) {
    humidifierForms[i].addEventListener('submit', humidifierControl, false);
    humidifierForms[i].addEventListener('input', humidifierInput, false);
    humidifierForms[i].addEventListener('change', humidifierInput, false);
  }
  var forms = root.querySelectorAll('.control-form');
  for (var j = 0; j < forms.length; j += 1) { forms[j].addEventListener('submit', control, false); }
  var climates = root.querySelectorAll('.climate-form');
  for (var k = 0; k < climates.length; k += 1) {
    climates[k].addEventListener('submit', climateControl, false);
    climates[k].addEventListener('click', function (event) {
      if (event.target.name === 'value') { this._picked = event.target; }
    }, false);
  }
  var disclosureSelector = '.climate-disclosure, .light-disclosure, .humidifier-disclosure';
  var openDisclosureSelector = '.climate-disclosure[open], .light-disclosure[open], .humidifier-disclosure[open]';
  var disclosures = root.querySelectorAll(disclosureSelector);
  function closeOthers(keep) {
    for (var i = 0; i < disclosures.length; i += 1) {
      if (disclosures[i] !== keep) { disclosures[i].removeAttribute('open'); }
    }
  }
  function placeMenu(disclosure) {
    var menu = disclosure.querySelector('.climate-options, .light-options, .humidifier-options');
    var anchor = disclosure.classList.contains('climate-disclosure') ? disclosure.querySelector('summary') : disclosure.parentElement;
    var box = anchor.getBoundingClientRect();
    var above = Math.max(0, box.top - 8), below = Math.max(0, window.innerHeight - box.bottom - 8);
    var height = Math.min(menu.scrollHeight + 2, window.innerHeight / 2);
    var upward = below < height && above > below;
    if (upward) { disclosure.classList.add('opens-up'); }
    else { disclosure.classList.remove('opens-up'); }
    menu.style.maxHeight = Math.min(window.innerHeight / 2, upward ? above : below) + 'px';
  }
  function placeOpenMenu() {
    var open = root.querySelector(openDisclosureSelector);
    if (open) { placeMenu(open); }
  }
  root.addEventListener('click', function (event) {
    var node = event.target;
    while (node && node !== root && Array.prototype.indexOf.call(disclosures, node) === -1) { node = node.parentElement; }
    closeOthers(node);
    if (node && node !== root) { window.setTimeout(placeOpenMenu, 0); }
  }, false);
  window.addEventListener('resize', placeOpenMenu, false);
  window.addEventListener('scroll', placeOpenMenu, false);
  root.addEventListener('keydown', function (event) {
    if (event.keyCode !== 27) { return; }
    var open = root.querySelector(openDisclosureSelector);
    if (open) { closeOthers(null); open.querySelector('summary').focus(); }
  }, false);
  window.setInterval(tick, 1000);
  window.setTimeout(poll, interval);
}());
