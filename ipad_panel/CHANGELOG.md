# Changelog

## 0.3.12

- Toggle humidifier power and adjust target humidity in one-point steps directly on the tile. The tile highlights when on; exact entry and modes remain under Adjust.

## 0.3.11

- Fit three rows of widgets and the version label on a landscape iPad 2 without shrinking touch controls.

## 0.3.10

- Hide dashboard navigation by default; open it with the corner button or a downward swipe and let it close automatically.
- Add humidifier and dehumidifier cards with power, humidity readings, target humidity and supported modes.

## 0.3.9

- Keep color and brightness controls above the power tile so they stay visible and tappable.
- Keep known light capabilities when a Home Assistant state update temporarily omits them.

## 0.3.8

- Show color and brightness controls on existing light tiles when the device supports them, without changing the saved layout.
- Show the installed panel version below the dashboard grid.

## 0.3.7

- Add an optional RGB light card with on/off, brightness, and RGB color controls. Keep the existing light switch card as the default.

## 0.3.6

- Add a Scripts widget with a Run button and live running, idle, or unavailable status.

## 0.3.5

- Use a full climate console on 2×2 tiles, with larger current temperature and dedicated target controls.
- Raise sensor units alongside the reading and add eight selectable color palettes for both light and dark themes.

## 0.3.4

- Align sensor values and units on one line and allow up to two lines for widget names without changing the saved grid.
- Keep climate controls clear of wrapped names on tablet and mobile layouts.

## 0.3.3

- Add four widget sizes and preserve placements. Tall widgets span two rows without stretching their neighbours.
- Compact climate controls: temperature steppers on the tile, modes and temperature ranges in a popover that does not reflow the grid.

## 0.3.2

- Add climate widgets with current and target temperatures, thermostat modes, and confirmed temperature changes.
- Show supported controls only; enforce device limits and support heating/cooling target ranges.

## 0.3.1

- Use the Home Assistant time zone by default on new installations, with a searchable manual override in Settings. Keep the last detected zone across restarts.
- Detect HA weather entities automatically and show current conditions next to the clock. Existing explicit weather sources are preserved.
- Keep the dashboard clock moving between refreshes and during an outage, clearly marking loss of synchronization. Keep unavailable controls locked after failed commands.
- Protect unsaved layouts, preserve selection and keyboard focus while moving tiles, add edge scrolling, and clear device previews when filters change.

## 0.3.0

- Redesigned dashboard with light/dark themes, full-tile controls, weather, and a visible last-success timestamp.
- On-device four-column editor with touch handles, keyboard alternatives, and two tile sizes.
- Searchable widget catalogue with type filters, preview, and draft layout changes.

## 0.2.1

- Check container readiness within a few seconds, without waiting for HA data.
- Support sign-in from legacy Safari with an opaque or missing Origin while keeping one-time form protection.
- Accept all hostnames by default; allow an explicit hostname list.
- Accept custom passwords from six characters, or generate and save a password on first start.

## 0.2.0

- Publish HAOS port 8090 by default for new installs; existing installs may retain their previous Network override.
- Require a panel password for dashboard, settings, and controls.
- Find, add, rename, or remove Home Assistant entities in Settings. Existing configured tiles are imported once.
- Control selected lights and switches using explicit On and Off actions.

## 0.1.0

Initial read-only dashboard: demo mode, HA REST polling, stale-data status, and a JavaScript-free interface.
