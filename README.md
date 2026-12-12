# Home Assistant iPad Panel

A password-protected wall dashboard for Home Assistant, designed for an iPad 2 on iOS 9. It shows a clock, optional weather, and a customizable widget grid. Tap the whole light or switch tile to toggle it, use climate widgets to adjust a thermostat, or run Home Assistant scripts from the panel. The server renders plain HTML and CSS, with small ES5 scripts for live updates and the visual editor. No Lovelace, HACS, or native app required.

> The two launch paths are tested against a simulated Home Assistant. A physical iPad 2 and a real HAOS installation still need testing.

## Home Assistant OS

1. In Home Assistant, open **Settings → Apps → App store → ⋮ → Repositories** (**Add-ons** on older releases). Add `https://github.com/ilyast91/home-assistant-ipad-panel` and install **iPad Panel**.
2. Start the App in demo mode. Open its **Log** tab and copy the first-start `Generated panel password` value. Alternatively, set `panel_password` in **Configuration** to your own password (at least 6 characters) and restart.
3. Click **Open Web UI** or open **`http://<HAOS-LAN-IP>:8090/`** in Safari. Port **8090** is enabled on new installations. If the link times out after an upgrade, open the App's **Network** tab, enter `8090` next to `8090/tcp`, save and restart. If `8090` is in use, choose a free host port and use it in the URL.
4. For your own devices, set `demo: false`, save, and restart. The App uses the Supervisor-provided token, so no separate HA token is required. In the panel, sign in and open **Settings** to add devices.

Use the panel URL directly, not HA Ingress. Hostnames are unrestricted when `allowed_hosts: []`. To keep a hostname allowlist, enter names explicitly. Existing installations with a saved list keep that list until you clear it. App builds are available on `amd64` and `aarch64` servers regardless of the iPad's processor.

## Home Assistant Container / Docker Compose

Docker Compose pulls `ghcr.io/ilyast91/home-assistant-ipad-panel:latest`. Docker selects `linux/amd64` or `linux/arm64` automatically based on the server architecture, not the iPad.

```sh
git clone https://github.com/ilyast91/home-assistant-ipad-panel.git
cd home-assistant-ipad-panel
cp .env.example .env
cp panel.example.json panel.json
```

1. Leave `PANEL_PASSWORD` empty to generate a password or set your own (6+ characters) in `.env`. The example publishes port `8090` on the LAN. For tighter binding set `PANEL_BIND_IP` to the Docker host's LAN address, or `127.0.0.1` for local testing only. An existing `.env` may still use `127.0.0.1`; change it if the iPad cannot connect.
2. Run `docker compose up -d`. If you did not set a password, find `Generated panel password` in `docker compose logs ipad-panel`. Open **`http://<Docker-host-LAN-IP>:8090/`** on the iPad and sign in. The example starts in demo mode.
3. For real devices, set `HA_URL` (the base URL **reachable from the panel container**, e.g. `http://192.168.1.10:8123`, without `/api`) and `HA_TOKEN` (a [long-lived access token](https://www.home-assistant.io/docs/authentication/#long-lived-access-token) from a separate non-admin HA user when possible). Set `"demo": false` in `panel.json`, then run `docker compose up -d --force-recreate`.

`localhost` inside the panel container is not the HA container. If both containers share an explicit Docker network, you can use the HA service name instead. The dashboard selection lives in the `panel-data` volume; do not remove it with `docker compose down -v` unless you want to reset the saved selection.

To update an existing Compose installation, run `docker compose pull && docker compose up -d`. This keeps your configuration and saved dashboard.

To build from source instead (including before the GHCR package is public), use `docker compose -f compose.yaml -f compose.build.yaml up -d --build`. Use the same `-f` flags for subsequent Compose commands on that installation.

## Add and control devices

- Go to **Settings → Add a widget**. Search by name or entity ID, filter by type, and pick an item to preview and name it. Results show which devices are already on the panel. Add up to 24 widgets.
- Select a tile to rename or resize it (**1 × 1**, **2 × 1**, **1 × 2**, or **2 × 2**, width × height). Drag its **Move** handle by touch (the page scrolls near the edges), or tap **Move**, scroll if necessary, and tap a free cell. You can also use the arrow buttons. Use **Save layout** to apply changes or **Discard draft** to discard them. The **Dashboard** link asks before leaving an unsaved layout. Existing tiles keep their positions and start one row high. A resize that overlaps another item is rejected; the editor never pushes other tiles. Narrow screens repack the saved layout into two columns without changing it.
- In **Settings**, choose **Light** or **Dark** and one of eight color palettes. Both save immediately and apply to the whole panel. Under **Weather next to the clock**, the default **Automatic — Home Assistant** detects a `weather.*` entity and shows current temperature and conditions. You can choose another entity or hide the card. Weather changes save with the layout.
- Tap anywhere on a `light.*` or `switch.*` tile. The tile keeps its last confirmed state until HA reports the change; pending or failed requests appear below the tile. Unavailable or stale controls cannot be pressed. Demo controls only simulate changes.
- Existing `light.*` tiles show **Color / dim** or **Brightness** automatically if Home Assistant reports support. Tap it to set brightness (0–100%) or choose a color preset / enter a `#RRGGBB` color, then tap **Apply**. Brightness at 0% turns the light off; applying color or nonzero brightness can turn it on. No native color picker is needed. The optional **RGB light** card type adds a separate **Power** button and displays the current brightness and color. The installed panel version appears below the dashboard grid.
- To run a Home Assistant script, add a `script.*` entity with the **Scripts** filter. Tap **Run** to start it without arguments. The tile shows **Running**, **Idle**, or **Unavailable** and updates with the panel's refresh interval. **Idle** means the script is not running, not that it completed successfully. **Run** is disabled while the script is running or its state is unavailable.
- To control a thermostat or AC, add a `climate.*` entity with the **Climate** filter. Use **− / +** on the tile to adjust the target. Open the current mode to see supported modes and, for Heat / cool, both temperature limits. Tap a mode to send it immediately; the chooser does not move other tiles. The controls follow HA capabilities and temperature limits. Use **2 × 2** for a full-size console with larger controls and visible target limits; choose **2 × 1** for the compact wide version. Fan speed, swing and presets are not included.
- Under **Settings → Time zone**, use the Home Assistant time zone or search for a city/region and select a manual zone. This applies to the clock and the last update time; downtime does not erase the last detected zone. Existing deployment time zones are preserved until you override them here.
- Add a `humidifier.*` entity via **Humidifiers** to control a humidifier or dehumidifier. Tap **⏻** to toggle power. The tile lights up when the device is on. Tap **−** or **+** to change the target humidity by one percentage point without opening a menu. If Home Assistant reports a target outside the device limits, the first step returns it to the nearest limit. Use **Adjust** to enter an exact target or select a supported mode.
- The dashboard hides **Settings** and **Sign out** until you tap **⋯** in the top-right corner or swipe down from the top of the page. The menu closes after five seconds of inactivity or a tap outside it. To hide Safari’s own browser bars on iPad, use **Share → Add to Home Screen** and open the panel from the new icon.
- If JavaScript is disabled, tap **⋯** to open the menu manually. The dashboard still refreshes and can submit control forms; the visual editor links to basic device settings. The last successful update is shown with its date and time; it stays unchanged during a connection outage. With JavaScript enabled, the clock keeps ticking independently and is marked unsynchronized when the panel server cannot be reached.

## Network and password

An automatically generated password is logged only the first time it is created and kept in the App data directory or the Compose `panel-data` volume. Do not share the log line. If you lose the password, set your own in App configuration or `.env` and restart or recreate the container; no device settings need to be reset. Sign-in sessions last up to seven days and are cleared when the panel restarts. The HA token stays on the server. **Plain HTTP is for a trusted LAN only**: it does not encrypt either the password or the session. Do not forward the port to the internet. `secure_cookie` defaults to `false` in both HAOS and Compose so login works over direct HTTP. An existing `true` setting is preserved on upgrades: switch it to `false` and restart if you use an `http://` URL. Enable it only if you serve the panel through a trusted HTTPS reverse proxy, and preserve the original `Host` header. Do not reuse your HA password as the panel password.

## Development

Python 3.12, standard library only. Run `python3 -m unittest discover -s tests -v` for unit tests, or `./tests/smoke-docker.sh` to build and check both launch paths against a simulated HA instance. GitHub Actions builds and smoke-tests the image on native `linux/amd64` and `linux/arm64` runners. On `main`, after all tests pass, it publishes both platforms under a single `latest` tag in GHCR. After the first publish, a maintainer must set the package visibility to **Public** in GitHub package settings to enable anonymous pulls. To test an image already in the local daemon, run `./tests/smoke-docker.sh <image:tag>`. A standalone local demo can be started with `PANEL_PASSWORD='your-test-password' python3 ipad_panel/panel.py` (listens on all interfaces on port 8090).
