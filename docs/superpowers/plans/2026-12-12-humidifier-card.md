# Direct humidifier controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Toggle power and step the humidity target directly on the existing tile.

**Architecture:** Derive allowed step values from the latest humidifier state on the server. Use the existing `/humidifier` form submission, validation and confirmation flow; refresh button availability and tint from the response and polling.

**Tech Stack:** Python, server-rendered HTML, CSS, ES5, unittest and Chromium.

**Spec:** [Approved card design](../specs/2026-12-12-humidifier-card-design.md)

## Global Constraints

- Keep 44×44 px controls, 1×1 footprint, 4×3 layout, iOS 9 and non-JS forms.
- Change by one percentage point per tap, within reported limits. Keep exact entry and modes.

## Review Focus

- At either bound, disable only the invalid direction.
- For a target outside the range, return to the nearest limit in the valid direction.
- For absent target, keep power and any supported menu options usable.
- Pending, stale or offline state must not allow duplicate sends or false confirmation.
- Controls must not overlap the heading, feedback or adjacent tiles.

---

### Task 1: Validated step actions

**Files:** `tests/test_humidity.py`, `ipad_panel/humidity.py`

**Interfaces:** `describe(data)` supplies `down` and `up` integer targets or `None`. `command(state, action, value)` accepts `humidity_down` and `humidity_up` without trusting a client-supplied target.

- [ ] Add `test_humidity_steps` covering bounds 30–70: target 50 → (49, 51), 30 → (None, 31), 70 → (69, None), 0 → (None, 30), 90 → (70, None), missing → (None, None). Assert `command(state, 'humidity_up', '65') == ('set_humidity', {'humidity': 51})` at 50 and reject invalid directions and unavailable devices.
- [ ] Run `python3 -m unittest discover -s tests -p test_humidity.py` and verify failure on missing actions.
- [ ] Implement steps in `describe` and `command`, using the next integer in the requested direction for fractional readings. Reuse `set_humidity` confirmation.
- [ ] Repeat tests; expect pass. Commit only those two files.

### Task 2: Compact card and live updates

**Files:** `tests/browser.mjs`, `ipad_panel/views.py`, `ipad_panel/dashboard.js`, `ipad_panel/style.css`, `ipad_panel/appearance.py`, `README.md`, `ipad_panel/config.yaml`, `ipad_panel/CHANGELOG.md`.

**Interfaces:** `humidifier_tile(entity, state, stale, csrf, heading)` renders single-button forms. `updateHumidifier(tile, state, stale)` and `humidifierAvailability(tile, active)` update allowed directions, power and tint. Reuse `humidifierControl(event)`.

- [ ] Extend the demo browser test: assert power changes background both ways, 50 → 51 → 50 with menu closed, controls disabled while busy and offline, + disabled at 70, exact entry and modes still work. Check all touch rectangles are ≥44 px per side, inside the tile and disjoint at 1024×748 and 375×667.
- [ ] Run `node tests/browser.mjs` against the password-protected demo as in `.github/workflows/ci.yaml`; verify failure on missing controls.
- [ ] Render and style the approved arrangement with inline feedback. Keep the options popup anchored to the tile. Use palette-aware active styles without treating the card as a generic power button. Preserve focus and command errors.
- [ ] Document direct controls and bump the panel to 0.3.12. Run `python3 -m unittest discover -s tests`, `npx --yes acorn@8.15.0 --ecma5 ipad_panel/dashboard.js ipad_panel/editor.js >/dev/null`, browser checks and `git diff --check`. Expect success. Inspect a 12-tile preview at 1024×748 and 1024×672.
- [ ] Commit the card, tests, release notes and plan by path. Do not publish without a new request.
