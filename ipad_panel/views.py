import json
from dataclasses import asdict
from html import escape
from pathlib import Path
from string import Template
from zoneinfo import ZoneInfo

from appearance import DEFAULT_PALETTE, PALETTES
from climate import TARGETS
from selection import CELLS, COLUMNS, MAX_ENTITIES

TEMPLATE = Template(Path(__file__).with_name('panel.html').read_text(encoding='utf-8'))
PANEL_VERSION = next(line.partition(':')[2].strip().strip('"\'')
                     for line in Path(__file__).with_name('config.yaml').read_text(encoding='utf-8').splitlines()
                     if line.startswith('version:'))
CONTROL_DOMAINS = {'light', 'switch'}
WEATHER_ICONS = {'Sunny': '☀', 'Clear night': '☾', 'Partly cloudy': '⛅', 'Cloudy': '☁',
                 'Rainy': '☂', 'Pouring': '☂', 'Snowy': '❄', 'Sleet': '❄', 'Thunderstorms': 'ϟ'}
ICONS = {
    'light': 'M8 15c0-2-3-3-3-7a7 7 0 0 1 14 0c0 4-3 5-3 7 M9 18h6 M10 21h4',
    'switch': 'M9 3v5 M15 3v5 M7 8h10v3a5 5 0 0 1-5 5v5 M17 11a5 5 0 0 1-5 5',
    'script': 'M8 5l12 7-12 7z',
    'humidifier': 'M12 3c-3 5-7 9-7 13a7 7 0 0 0 14 0c0-4-4-8-7-13z',
    'temperature': 'M10 14V6a2 2 0 0 1 4 0v8a4 4 0 1 1-4 0z M12 11v6',
    'binary_sensor': 'M5 21h14 M7 21V3h10v18 M14 12h.1',
    'sensor': 'M3 12h4l3-7 4 14 3-7h4',
}


def glyph(kind):
    path = ICONS.get(kind, ICONS['sensor'])
    return (f'<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
            f'<path d="{path}"></path></svg>')


def page(title, content, refresh=None, navigation='', theme='dark', script='', palette=DEFAULT_PALETTE):
    refresh_tag = f'<noscript><meta http-equiv="refresh" content="{refresh}"></noscript>' if refresh else ''
    return TEMPLATE.substitute(title=escape(title), content=content, refresh=refresh_tag, navigation=navigation,
                               theme=theme, palette=palette, page_name=script,
                               script=f'<script src="/{script}.js" defer></script>' if script else '')


def fields(csrf, entity_id=None):
    result = f'<input type="hidden" name="csrf" value="{escape(csrf)}">'
    if entity_id is not None:
        result += f'<input type="hidden" name="id" value="{escape(entity_id)}">'
    return result


def navigation(csrf, settings=False):
    path, label = ('/', 'Dashboard') if settings else ('/edit', 'Settings')
    links = (f'<a href="{path}">{label}</a><form method="post" action="/logout">'
             f'{fields(csrf)}<button type="submit">Sign out</button></form>')
    if settings:
        return f'<nav>{links}</nav>'
    return ('<nav class="panel-nav"><details id="panel-menu"><summary aria-label="Panel menu">⋯</summary>'
            f'<div class="panel-menu-links">{links}</div></details></nav>')


def dashboard_data(settings, snapshot, now, weather_id, zone=None, zone_label=None):
    updated = snapshot.updated_at
    stale = snapshot.stale or bool(updated and (now - updated).total_seconds() > settings.refresh_seconds * 2 + 5)
    zone = zone or settings.zone or ZoneInfo('UTC')
    local = now.astimezone(zone)
    weather = snapshot.weather if snapshot.weather and weather_id in ('auto', snapshot.weather['id']) else None
    if weather_id not in ('', 'auto') and not weather:
        weather = {'id': weather_id, 'condition': 'Unavailable', 'value': '—', 'unit': ''}
    return {
        'values': {e.id: value for e, value in zip(snapshot.entities, snapshot.values)},
        'climates': snapshot.climates, 'lights': snapshot.lights, 'humidifiers': snapshot.humidifiers,
        'clock': local.strftime('%H:%M'), 'date': local.strftime('%A, %d %B'),
        'clockEpoch': int(local.replace(tzinfo=ZoneInfo('UTC')).timestamp() * 1000),
        'updated': updated.astimezone(zone).strftime('%Y-%m-%d %H:%M:%S') if updated else '—',
        'zoneLabel': zone_label or zone.key,
        'stale': stale, 'weather': {key: weather[key] for key in ('id', 'condition', 'value', 'unit')} if weather else None,
        'weatherIcon': WEATHER_ICONS.get(weather['condition'], '☁') if weather else '',
        'status': ('Stale data' if updated else 'Home Assistant unavailable') if stale else
                  ('Waiting for data' if not updated else ('Demo' if settings.demo else 'Live')),
    }


def climate_tile(entity, state, stale, csrf, heading):
    state = state or {}
    console = entity.width == entity.height == 2
    active = state.get('available') and not stale
    label = escape(entity.label)
    unit = state.get('unit', '')
    current = state.get('current')
    current_text = '—' if current is None else f'{current:g} {escape(unit)}'.strip()
    targets = {target['key']: target for target in state.get('targets', [])}
    contents = (f'{heading}<div class="climate-overview"><p class="climate-reading" aria-label="Current temperature">'
                f'<span class="climate-caption">Current</span><strong class="climate-current">{current_text}</strong></p>')
    for key, name in TARGETS.items():
        target = targets.get(key)
        value = f'{target["value"]:g} {escape(unit)}'.strip() if target else '—'
        if key == 'target_temp_low' and not console:
            contents += '</div>'
            if csrf:
                hidden = '' if state.get('modes') or 'target_temp_low' in targets else ' hidden'
                contents += (f'<details class="climate-disclosure"{hidden}><summary aria-label="Climate mode and settings">'
                             f'<span class="climate-mode">{escape(state.get("modeLabel", "Waiting for data"))}</span></summary>'
                             '<div class="climate-options">')
            else:
                contents += f'<p class="climate-mode">{escape(state.get("modeLabel", "Waiting for data"))}</p>'
        contents += (f'<div class="climate-target" data-target="{key}"' + ('' if target else ' hidden') + '>'
                     f'<div><span class="climate-caption">{name}</span><strong>{value}</strong></div>')
        if csrf:
            contents += '<div class="climate-stepper">'
            for direction, symbol, verb in [('down', '−', 'Decrease'), ('up', '+', 'Increase')]:
                allowed = bool(active and target and target[direction])
                available = 'yes' if allowed else 'no'
                contents += (f'<form class="climate-form" method="post" action="/climate">{fields(csrf, entity.id)}'
                             f'<input type="hidden" name="action" value="{key}_{direction}">'
                             f'<button type="submit" data-direction="{direction}" data-available="{available}" '
                             f'aria-label="{verb} {label} {name.lower()}" {"" if allowed else "disabled"}>{symbol}</button></form>')
            contents += '</div>'
        contents += '</div>'
    if console:
        contents += '</div>'
        if csrf:
            hidden = '' if state.get('modes') else ' hidden'
            contents += (f'<details class="climate-disclosure"{hidden}><summary aria-label="Climate mode and settings">'
                         f'<span class="climate-mode">{escape(state.get("modeLabel", "Waiting for data"))}</span></summary>'
                         '<div class="climate-options">')
        else:
            contents += f'<p class="climate-mode">{escape(state.get("modeLabel", "Waiting for data"))}</p>'
    if csrf:
        modes = state.get('modes', [])
        mode_enabled = bool(active and modes)
        disabled = '' if mode_enabled else ' disabled'
        signature = escape(','.join(mode['id'] for mode in modes))
        options = ''.join(f'<button type="submit" name="value" value="{mode["id"]}" '
                          f'aria-pressed="{str(mode["id"] == state.get("mode")).lower()}" '
                          f'data-available="{"yes" if mode_enabled else "no"}"{disabled}>{escape(mode["label"])}</button>'
                          for mode in modes)
        contents += (f'<form class="climate-form climate-modes" method="post" action="/climate" data-modes="{signature}">'
                     f'{fields(csrf, entity.id)}<input type="hidden" name="action" value="mode">'
                     f'<div class="climate-mode-list">{options}</div></form></div></details>'
                     f'<p class="climate-mode climate-readonly"{" hidden" if modes or (not console and "target_temp_low" in targets) else ""}>'
                     f'{escape(state.get("modeLabel", "Waiting for data"))}</p><span class="feedback" role="status"></span>')
    return f'<div class="tile climate{" climate-console" if console else ""}">{contents}</div>'


def light_tile(entity, state, stale, csrf, heading):
    state = state or {}
    power, color, brightness = state.get('power'), state.get('color'), state.get('brightness')
    on = power == 'on'
    active = power in {'on', 'off'} and not stale
    level = '—' if brightness is None or stale else f'{brightness}%'
    dim_hidden = '' if state.get('canDim') else ' hidden'
    swatch = f' style="background:{color}"' if color else ''
    label = escape(entity.label)
    contents = (f'{heading}<div class="light-reading" role="status"><span class="light-swatch" aria-hidden="true"'
                f'{swatch}{"" if color and not stale else " hidden"}></span>'
                f'<strong class="light-power">{("On" if on else "Off") if active else "Unavailable"}</strong>'
                f'<span class="light-level"{dim_hidden}>{level}</span></div>')
    if csrf:
        fields_html = fields(csrf, entity.id)
        contents += (f'<form class="light-form" method="post" action="/light">{fields_html}'
                     f'<button type="submit" class="light-toggle" name="action" value="{"turn_off" if on else "turn_on"}" '
                     f'aria-label="{label} power" aria-pressed="{str(on).lower()}"{"" if active else " disabled"}>'
                     'Power</button></form>')
        contents += light_adjustments(entity.id, state, active, csrf)
        contents += '<span class="feedback" role="status"></span>'
    return f'<div class="tile light-tile" data-light-active="{"yes" if active else "no"}">{contents}</div>'


def light_adjustments(entity_id, state, active, csrf):
    can_color, can_dim = state.get('canColor'), state.get('canDim')
    brightness = state.get('brightness')
    fields_html = fields(csrf, entity_id)
    title = 'Color & brightness' if can_color else 'Brightness'
    contents = (f'<details class="light-disclosure"{"" if can_color or can_dim else " hidden"}>'
                f'<summary aria-label="{escape(title)}">{"Color / dim" if can_color else title}</summary><div class="light-options">')
    for action, supported, title, input_type, value, attrs in (
        ('brightness', can_dim, 'Brightness', 'range', brightness if brightness is not None else 100,
         'min="0" max="100" step="1"'),
        ('color', can_color, 'RGB color (#RRGGBB)', 'text', state.get('color') or '#ffffff',
         'pattern="#[0-9a-fA-F]{6}" maxlength="7" autocapitalize="off" autocorrect="off" '
         'spellcheck="false" title="Hex RGB, for example #ffa657" required'),
    ):
        disabled = '' if active and supported else ' disabled'
        contents += (f'<form class="light-form" data-action="{action}" method="post" action="/light"'
                     f'{"" if supported else " hidden"}>{fields_html}<input type="hidden" name="action" value="{action}">'
                     f'<label>{title}<input type="{input_type}" name="value" value="{value}" {attrs}{disabled}></label>')
        if action == 'brightness':
            contents += f'<span class="light-draft" hidden>{value}%</span> '
        else:
            contents += '<div class="light-presets" hidden>'
            for name, rgb in (('Warm orange', '#ffa657'), ('Warm white', '#ffe1c9'), ('White', '#ffffff'),
                              ('Blue', '#7ea7ff'), ('Purple', '#ce92f6'), ('Red', '#ff6850')):
                contents += (f'<button type="button" data-rgb="{rgb}" aria-label="{name}"{disabled}>'
                             f'<span class="light-swatch" style="background:{rgb}"></span></button> ')
            contents += '</div>'
        contents += f'<button type="submit"{disabled}>Apply</button></form>'
    return contents + '<span class="feedback light-feedback" role="status"></span></div></details>'


def humidifier_tile(entity, state, stale, csrf, heading):
    state = state or {}
    power, current, target = (state.get(key) for key in ('power', 'current', 'target'))
    active = not stale and power in {'on', 'off'}
    on = power == 'on'
    low, high = state.get('min', 0), state.get('max', 100)
    modes = state.get('modes', [])
    value = min(high, max(low, round(target))) if target is not None else ''
    contents = heading
    if csrf:
        fields_html = fields(csrf, entity.id)
        label = escape(entity.label)
        contents += (f'<form class="humidifier-form" method="post" action="/humidifier">{fields_html}'
                     f'<button type="submit" class="humidifier-toggle" name="action" value="{"turn_off" if on else "turn_on"}" '
                     f'aria-label="{label} power" aria-pressed="{str(on).lower()}"{"" if active else " disabled"}>'
                     '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
                     '<path d="M12 2v10 M7 5a9 9 0 1 0 10 0"/></svg></button></form>')
    contents += (f'<div class="humidifier-readings" role="status">'
                 f'<span class="humidifier-power">{("On" if on else "Off") if active else "Unavailable"}</span>'
                 f'<span class="humidifier-current">{"—" if current is None else f"{current:g}%"}</span></div>')
    if csrf:
        contents += (f'<details class="humidifier-disclosure"{"" if state.get("canSet") or modes else " hidden"}>'
                     '<summary>Adjust</summary><div class="humidifier-options">')
        for action, supported, field_label, input_html in (
            ('humidity', state.get('canSet'), 'Target humidity (%)',
             f'<input name="value" type="number" min="{low}" max="{high}" step="1" value="{value}" required'
             f'{"" if active and state.get("canSet") else " disabled"}>'),
            ('mode', modes, 'Mode', '<select name="value"' + ('' if active and modes else ' disabled') + '>'
             + ''.join(f'<option value="{escape(mode)}"{" selected" if mode == state.get("mode") else ""}>'
                       f'{escape(mode)}</option>' for mode in modes) + '</select>'),
        ):
            contents += (f'<form class="humidifier-form" data-action="{action}" method="post" action="/humidifier"'
                         f'{"" if supported else " hidden"}>{fields_html}<input type="hidden" name="action" value="{action}">'
                         f'<label>{field_label}{input_html}</label><button type="submit"{"" if active and supported else " disabled"}>Apply</button></form>')
        contents += '<span class="feedback humidifier-feedback" role="status"></span></div></details>'
    contents += (f'<div class="humidity-stepper"{" hidden" if target is None else ""}>'
                 f'<strong class="humidifier-target" role="status">{"—" if target is None else f"{target:g}%"}</strong>Target')
    if csrf:
        for direction, symbol, verb in [('down', '−', 'Decrease'), ('up', '+', 'Increase')]:
            available = state.get(direction) is not None
            contents += (f'<form class="humidifier-form" method="post" action="/humidifier">{fields_html}'
                         f'<button type="submit" name="action" value="humidity_{direction}" data-direction="{direction}" '
                         f'aria-label="{verb} {label} target humidity" data-available="{"yes" if available else "no"}"'
                         f'{"" if active and available else " disabled"}>{symbol}</button></form>')
    contents += '</div><span class="feedback humidifier-power-feedback" role="status"></span>'
    return (f'<div class="tile humidifier-tile{" is-on" if active and on else ""}" '
            f'data-active="{"yes" if active else "no"}">{contents}</div>')


def render(settings, snapshot, now, entities, csrf='', notice='', theme='dark', weather_id=None, status=None, palette=DEFAULT_PALETTE):
    status = status or dashboard_data(settings, snapshot, now, ('weather.demo' if settings.demo else '') if weather_id is None else weather_id)
    parts, narrow_positions, row_count, narrow_row_count, narrow_occupied = [], [], 0, 0, set()
    for entity in entities:
        value, unit = status['values'].get(entity.id, ('—', ''))
        domain = entity.id.partition('.')[0]
        controlled = domain in CONTROL_DOMAINS
        label = escape(entity.label)
        kind = 'temperature' if domain == 'climate' or (domain == 'sensor' and unit in {'°C', '°F'}) else domain
        label_html = f'<span class="tile-label">{glyph(kind)}<span class="tile-name">{label}</span></span>'
        light = status['lights'].get(entity.id, {}) if domain == 'light' else {}
        if domain == 'climate':
            inner = climate_tile(entity, status['climates'].get(entity.id), status['stale'], csrf, label_html)
        elif domain == 'humidifier':
            inner = humidifier_tile(entity, status['humidifiers'].get(entity.id), status['stale'], csrf, label_html)
        elif entity.variant == 'light_rgb':
            inner = light_tile(entity, light, status['stale'], csrf, label_html)
        elif domain == 'script':
            if status['stale']:
                value = 'unavailable'
            state = {'on': 'Running', 'off': 'Idle'}.get(value, 'Unavailable')
            available = value == 'off'
            button = (f'<button class="control" type="submit" name="action" value="run" aria-label="Run {label}" '
                      f'data-available="{"yes" if available else "no"}"{"" if available else " disabled"}>Run</button>')
            content = (f'{label_html}<span class="script-status tile-value" role="status">{state}</span>')
            inner = (f'<form method="post" action="/control" class="tile script-tile control-form">{fields(csrf, entity.id)}'
                     f'{content}{button}<span class="feedback" role="status"></span></form>' if csrf
                     else f'<div class="tile script-tile">{content}</div>')
        elif controlled and csrf:
            available = value in {'on', 'off'} and not status['stale']
            state = {'on': 'On', 'off': 'Off'}.get(value, 'Unavailable')
            inner = (f'<form method="post" action="/control" class="control-form">{fields(csrf, entity.id)}'
                     f'<button class="tile control{" is-on" if value == "on" else ""}" type="submit" name="action" '
                     f'value="{"turn_off" if value == "on" else "turn_on"}" aria-label="{label} power" '
                     f'aria-pressed="{str(value == "on").lower()}" {"" if available else "disabled"} data-available="{"yes" if available else "no"}">'
                     f'{label_html}<span class="power" aria-hidden="true">⏻</span><strong class="tile-value">{state}</strong></button>'
                     '<span class="feedback" role="status"></span></form>')
            if domain == 'light':
                adjust = light_adjustments(entity.id, light, available, csrf)
                inner = f'<div class="light-tile light-auto" data-light-active="{"yes" if available else "no"}">{adjust}{inner}</div>'
        else:
            text = 'Unavailable' if value in {'unavailable', 'unknown'} else value
            inner = (f'<div class="tile">{label_html}<div class="tile-reading">'
                     f'<strong class="tile-value">{escape(text)}</strong> '
                     f'<span class="tile-unit">{escape(unit)}</span></div></div>')
        row, column = divmod(entity.cell, COLUMNS)
        row_count = max(row_count, row + entity.height)
        size = f'{entity.width}x{entity.height}'
        # Small screens pack the same tiles into two columns without editing the saved grid.
        for cell in range(len(entities) * 4):
            narrow_row, narrow_column = divmod(cell, 2)
            if narrow_column + entity.width > 2:
                continue
            footprint = {cell + r * 2 + c for r in range(entity.height) for c in range(entity.width)}
            if not narrow_occupied & footprint:
                narrow_occupied.update(footprint)
                break
        narrow_row_count = max(narrow_row_count, narrow_row + entity.height)
        index = len(parts)
        narrow_positions.append(f'#widget-{index}{{left:{narrow_column * 50}%!important;top:{narrow_row * 11}rem!important}}')
        parts.append(f'<li id="widget-{index}" class="slot w{entity.width} h{entity.height}" data-size="{size}" '
                     f'data-id="{escape(entity.id)}" title="{label}" style="left:{column * 25}%;top:{row * 11}rem">{inner}</li>')
    grid = ''
    if parts:
        narrow_positions.append(f'.widget-grid{{height:{narrow_row_count * 11}rem!important}}')
        grid = (f'<style>@media (max-width:740px){{{"".join(narrow_positions)}}}</style>'
                f'<ul class="widget-grid" style="height:{row_count * 11}rem">{"".join(parts)}</ul>')
    weather = status['weather'] or {'value': '', 'unit': '', 'condition': ''}
    weather_html = (
        f'<div class="weather" id="weather-card" {"" if status["weather"] else "hidden"}><span id="weather-icon" aria-hidden="true">{status["weatherIcon"]}</span><div><strong id="weather-value">'
        f'{escape(weather["value"])} {escape(weather["unit"])}</strong>'
        f'<span id="weather-condition">{escape(weather["condition"])}</span></div></div>')
    body = (f'<div id="dashboard" data-interval="{settings.refresh_seconds}" data-clock="{status["clockEpoch"]}"><header class="overview">'
            f'<div><p class="eyebrow">{escape(settings.title)}</p><h1 class="clock" id="clock">{status["clock"]}</h1>'
            f'<p id="date">{status["date"]}</p><p class="hint" id="timezone-label">{escape(status["zoneLabel"])}</p><p class="warning" id="clock-sync" role="status"></p></div><div class="conditions">{weather_html}'
            f'<p class="update{" warning" if status["stale"] else ""}" id="update"><span id="connection">{status["status"]}</span> '
            f'· Last update <time id="last-update">{status["updated"]}</time></p></div></header>')
    if notice:
        body += f'<p class="notice" role="status">{escape(notice)}</p>'
    body += grid or '<p class="empty">No widgets yet. <a href="/edit">Add your first widget</a>.</p>'
    body += f'<footer class="hint panel-version" id="panel-version">iPad Panel v{escape(PANEL_VERSION)}</footer></div>'
    return page(settings.title, body, f'{settings.refresh_seconds};url=/' if notice else settings.refresh_seconds,
                navigation(csrf) if csrf else '', theme, 'dashboard' if csrf else '', palette)


def editor_page(panel, csrf):
    layout = panel.selection.layout
    widgets = panel.entities if panel.settings.demo else layout.entities
    model = {'entities': [asdict(e) for e in widgets], 'weather': panel.weather_source,
             'theme': layout.theme, 'demo': panel.settings.demo, 'cells': CELLS, 'limit': MAX_ENTITIES,
             'timezone': panel.timezone_mode, 'palette': layout.palette}
    palette_buttons = ''.join(
        f'<button class="palette-choice" type="button" data-palette-choice="{key}" '
        f'aria-pressed="{str(key == layout.palette).lower()}"><span class="swatch" style="background:{swatch}" '
        f'aria-hidden="true"></span>{label}</button>' for key, (label, _, _, swatch) in PALETTES.items())
    body = (f'<div id="editor" data-layout="{escape(json.dumps(model))}">{fields(csrf)}'
            '<div class="editor-header"><div><p class="eyebrow">Panel settings</p><h1>Arrange widgets</h1>'
            '<p class="hint">Select a widget. Drag its handle, tap a cell, or use the arrows to move it.</p></div>'
            '<div class="toolbar"><a class="button" id="discard-layout" href="/">Discard draft</a> <button type="button" id="save-layout" class="primary" disabled>Save layout</button></div></div>'
            '<section class="appearance" aria-label="Appearance"><div class="theme-row"><strong>Appearance</strong><div class="toolbar" role="group" aria-label="Panel theme">'
            f'<button type="button" data-theme-choice="light" aria-pressed="{str(layout.theme == "light").lower()}">Light</button> '
            f'<button type="button" data-theme-choice="dark" aria-pressed="{str(layout.theme == "dark").lower()}">Dark</button></div></div>'
            f'<div class="palette-choices" role="group" aria-label="Color palette">{palette_buttons}</div>'
            '<p id="appearance-note" class="hint" role="status">Theme and palette save immediately.</p></section>'
            '<div class="editor-columns"><section aria-label="Layout"><div id="board" class="board"></div>'
            '<p id="edit-note" class="notice" role="status"></p></section>'
            '<section class="inspector"><h2>Selected widget</h2><p id="selected-id" class="hint">Select a tile</p>'
            '<label>Label<input type="text" id="widget-label" maxlength="120"></label>'
            '<label id="widget-variant-row" hidden>Card type<select id="widget-variant">'
            '<option value="default">Standard light</option><option value="light_rgb">RGB light</option></select></label>'
            '<p class="hint">Size (width × height)</p><div class="toolbar size-options">'
            + ' '.join(f'<button type="button" data-width="{w}" data-height="{h}">{w} × {h}</button>'
                       for w, h in ((1, 1), (2, 1), (1, 2), (2, 2))) +
            '</div><p class="hint">Position</p><div class="toolbar">'
            '<button type="button" data-move="-1" aria-label="Move left">←</button> '
            '<button type="button" data-move="-4" aria-label="Move up">↑</button> '
            '<button type="button" data-move="4" aria-label="Move down">↓</button> '
            '<button type="button" data-move="1" aria-label="Move right">→</button></div>'
            '<button type="button" id="remove-widget" class="danger">Remove from layout</button></section></div>'
            '<details open id="library"><summary>Add a widget</summary><div class="catalogue">'
            '<form id="device-search" class="search"><label>Find by name or entity ID<input name="q" maxlength="100" placeholder="Living room, sensor…"></label>'
            '<label>Type<select name="type"><option value="all">All</option><option value="light">Lights</option>'
            '<option value="switch">Switches</option><option value="script">Scripts</option><option value="climate">Climate</option>'
            '<option value="humidifier">Humidifiers</option><option value="sensor">Sensors</option><option value="weather">Weather</option></select></label>'
            '<button type="submit">Search</button></form><div class="editor-columns"><section><p id="search-note" role="status" class="hint" tabindex="-1"></p>'
            '<ul id="results" class="results"></ul><div id="pages" class="toolbar"></div></section>'
            '<section class="inspector"><h2>Preview</h2><div id="preview" class="tile"><span class="hint">Choose a result to preview it.</span></div>'
            '<label>Label on panel<input id="add-label" maxlength="120"></label><button id="add-widget" class="primary" type="button" disabled>Add to layout</button></section></div></div></details>'
            '<details id="weather-settings"><summary>Weather next to the clock</summary><div class="catalogue"><label>Weather source<select id="weather-source">'
            '<option value="auto">Automatic — Home Assistant</option><option value="">Hide weather</option></select></label>'
            '<p id="weather-note" role="status" class="hint">Change this with Save layout.</p></div></details>'
            '<details id="timezone-settings"><summary>Time zone</summary><div class="catalogue">'
            f'<p id="current-zone" class="hint">Current: {escape(panel.timezone_display()[1])}</p>'
            '<button type="button" id="auto-zone">Use Home Assistant time zone</button>'
            '<label>Find a city or time zone<input type="search" id="zone-query" placeholder="Moscow, Europe/Berlin, UTC"></label>'
            '<label>Matching time zones<select id="zone-choice"></select></label>'
            '<button type="button" id="save-zone" disabled>Use selected time zone</button><p id="zone-note" role="status" class="hint">Applies immediately.</p></div></details>'
            '<noscript><p>The visual editor requires JavaScript. <a href="/settings">Open basic device settings</a>.</p></noscript></div>')
    return page('Panel settings', body, navigation=navigation(csrf, True), theme=layout.theme, script='editor', palette=layout.palette)
