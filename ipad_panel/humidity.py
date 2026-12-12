from math import ceil, floor
import re


def percentage(value):
    return value if type(value) in (float, int) and 0 <= value <= 100 else None


def describe(data):
    attrs = data.get('attributes')
    attrs = attrs if isinstance(attrs, dict) else {}
    current, target = percentage(attrs.get('current_humidity')), percentage(attrs.get('humidity'))
    low, high = percentage(attrs.get('min_humidity')), percentage(attrs.get('max_humidity'))
    bounded = low is not None and high is not None
    low, high = ceil(low) if low is not None else 0, floor(high) if high is not None else 100
    down = up = None
    if target is not None and low < high:
        if target > low:
            down = min(high, ceil(target) - 1)
        if target < high:
            up = max(low, floor(target) + 1)
    modes = attrs.get('available_modes')
    modes = list(dict.fromkeys(mode for mode in modes if isinstance(mode, str) and 0 < len(mode) <= 120)) if isinstance(modes, list) else []
    mode = attrs.get('mode')
    return {'power': data['state'], 'current': current, 'target': target, 'min': low, 'max': high,
            'canSet': low < high and (target is not None or bounded), 'down': down, 'up': up,
            'modes': modes, 'mode': mode if mode in modes else ''}


def command(state, action, value):
    if not state or state['power'] not in {'on', 'off'}:
        return None
    if action in {'turn_on', 'turn_off'}:
        return action, {}
    if action in {'humidity_down', 'humidity_up'}:
        target = state[action.removeprefix('humidity_')]
        return ('set_humidity', {'humidity': target}) if target is not None else None
    if action == 'humidity' and state['canSet'] and re.fullmatch(r'[0-9]{1,3}', value):
        target = int(value)
        if state['min'] <= target <= state['max']:
            return 'set_humidity', {'humidity': target}
    if action == 'mode' and value in state['modes']:
        return 'set_mode', {'mode': value}
    return None


def confirmed(state, service, payload):
    if 'humidity' in payload:
        return state['target'] == payload['humidity']
    if 'mode' in payload:
        return state['mode'] == payload['mode']
    return state['power'] == service.removeprefix('turn_')
