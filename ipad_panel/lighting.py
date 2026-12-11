import re

COLOR_MODES = {"hs", "xy", "rgb", "rgbw", "rgbww"}
DIM_MODES = COLOR_MODES | {"brightness", "color_temp", "white"}
HEX_COLOR = re.compile(r"#[0-9a-fA-F]{6}")


def describe(data, previous=None):
    attrs = data.get("attributes")
    attrs = attrs if isinstance(attrs, dict) else {}
    modes = attrs.get("supported_color_modes")
    modes = {mode for mode in modes if isinstance(mode, str)} if isinstance(modes, list) else set()
    power, rgb, brightness = data["state"], attrs.get("rgb_color"), attrs.get("brightness")
    rgb_valid = (isinstance(rgb, (list, tuple)) and len(rgb) == 3
                 and all(type(channel) is int and 0 <= channel <= 255 for channel in rgb))
    dim_valid = type(brightness) is int and 1 <= brightness <= 255
    can_color, can_dim = bool(modes & COLOR_MODES), bool(modes & DIM_MODES)
    if not modes:
        features = attrs.get("supported_features")
        features = features if type(features) is int and features >= 0 else 0
        # Older integrations can expose legacy COLOR (16) and BRIGHTNESS (1) flags instead of color modes.
        # Some integrations omit capabilities from individual state updates, especially while switching.
        previous = previous or {}
        can_color = rgb_valid or bool(features & 16) or previous.get("canColor", False)
        can_dim = can_color or dim_valid or bool(features & 1) or previous.get("canDim", False)
    color = "#%02x%02x%02x" % tuple(rgb) if power == "on" and rgb_valid else None
    percent = 0 if power == "off" else max(1, round(100 * brightness / 255)) if power == "on" and dim_valid else None
    return {"power": power, "canColor": can_color, "canDim": can_dim,
            "color": color, "brightness": percent}


def command(state, action, value):
    if not state or state["power"] not in {"on", "off"}:
        return None
    if action in {"turn_on", "turn_off"}:
        return action, {}
    if action == "brightness" and state["canDim"] and re.fullmatch(r"[0-9]{1,3}", value):
        percent = int(value)
        if percent == 0:
            return "turn_off", {}
        if percent <= 100:
            return "turn_on", {"brightness_pct": percent}
    if action == "color" and state["canColor"] and HEX_COLOR.fullmatch(value):
        return "turn_on", {"rgb_color": [int(value[i:i + 2], 16) for i in (1, 3, 5)]}
    return None
