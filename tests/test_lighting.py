import json
import unittest
from http.cookiejar import CookieJar
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, build_opener
from unittest.mock import patch

from test_panel import serve
from test_controls import post
from test_first_run import form_token
from lighting import command, describe
from panel import Panel, Settings, handler
from selection import Selection, parse_entities
from views import PANEL_VERSION


class LightingTests(unittest.TestCase):
    def test_variant_is_opt_in_and_persists(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'layout.json'
            selection = Selection((), path)
            selection.save([{'id': 'light.simple'}, {'id': 'light.color', 'variant': 'light_rgb'}], '')
            self.assertEqual([e.variant for e in Selection((), path).entities], ['default', 'light_rgb'])
        for widget in ({'id': 'switch.color', 'variant': 'light_rgb'}, {'id': 'light.color', 'variant': 'invalid'}):
            with self.assertRaises(ValueError):
                parse_entities([widget])

    def test_capabilities_and_input_validation(self):
        for mode in ('hs', 'xy', 'rgb', 'rgbw', 'rgbww'):
            state = describe({'state': 'on', 'attributes': {'supported_color_modes': [mode], 'brightness': 128,
                                                           'rgb_color': [255, 166, 87]}})
            self.assertEqual((state['brightness'], state['color']), (50, '#ffa657'))
            self.assertEqual(command(state, 'brightness', '0'), ('turn_off', {}))
            self.assertEqual(command(state, 'color', '#Aa0055'), ('turn_on', {'rgb_color': [170, 0, 85]}))
            for action, value in (('brightness', '101'), ('brightness', '-1'), ('color', '#fff'), ('color', 'red')):
                self.assertIsNone(command(state, action, value))
        for mode, can_dim in (('onoff', False), ('brightness', True), ('color_temp', True)):
            state = describe({'state': 'off', 'attributes': {'supported_color_modes': [mode]}})
            self.assertEqual(state['canDim'], can_dim)
            self.assertEqual(state['brightness'], 0)
            self.assertIsNone(command(state, 'color', '#abcdef'))
        bad = describe({'state': 'on', 'attributes': {'supported_color_modes': [None, []], 'brightness': True,
                                                     'rgb_color': [1, 2, 256]}})
        self.assertIsNone(bad['brightness'])
        self.assertIsNone(bad['color'])
        legacy = describe({'state': 'off', 'attributes': {'supported_features': 16}})
        self.assertTrue(legacy['canColor'] and legacy['canDim'])
        dimmer = describe({'state': 'off', 'attributes': {'supported_features': 1}})
        self.assertTrue(dimmer['canDim'])
        self.assertFalse(dimmer['canColor'])

    def test_missing_attributes_do_not_hide_known_controls_or_invent_readings(self):
        widget = {'id': 'light.floor_lamp'}
        panel = Panel(Settings.from_options({'demo': False, 'timezone': 'UTC', 'entities': [widget]},
                                            'http://ha/api', 'token'))
        panel.selection.save([widget], '')
        with patch.object(panel, 'request', side_effect=[
            {'state': 'on', 'attributes': {'supported_color_modes': ['color_temp', 'xy'], 'color_mode': 'unknown'}},
            {'state': 'off'}, {'state': 'unavailable'}, {'state': 'on', 'attributes': {'supported_color_modes': ['onoff']}},
        ]):
            for power in ('on', 'off', 'unavailable'):
                panel.poll()
                state = panel.snapshot.lights[widget['id']]
                self.assertEqual(state['power'], power)
                self.assertTrue(state['canColor'] and state['canDim'])
                self.assertIsNone(state['color'])
                self.assertEqual(state['brightness'], 0 if power == 'off' else None)
                if power == 'unavailable':
                    self.assertIsNone(command(state, 'color', '#abcdef'))
            panel.poll()
            state = panel.snapshot.lights[widget['id']]
            self.assertFalse(state['canColor'] or state['canDim'])

    def test_forms_require_auth_and_send_only_supported_commands(self):
        rgb, simple = 'light.color', 'light.simple'
        widgets = [{'id': rgb}, {'id': simple}]
        panel = Panel(Settings.from_options({'demo': False, 'timezone': 'UTC', 'entities': widgets},
                                            'http://ha/api', 'token', password='light-test-only'))
        panel.selection.save(widgets, '')
        light = {'state': 'off', 'attributes': {'supported_color_modes': ['hs']}}

        def fake_api(path, payload=None):
            if path == '/states/' + rgb:
                return light
            if path == '/states/' + simple:
                return {'state': 'off'}
            light['state'] = 'on' if path.endswith('/turn_on') else 'off'
            # Report the device's converted color and quantized brightness, not the requested values.
            light['attributes'].update({'brightness': 130, 'rgb_color': [103, 158, 241]})
            return []

        with patch.object(panel, 'request', side_effect=fake_api) as api, serve(handler(panel)) as url:
            panel.poll()
            api.reset_mock()
            client = build_opener(HTTPCookieProcessor(CookieJar()))
            form = {'id': rgb, 'action': 'color', 'value': '#6699ee'}
            with self.assertRaises(HTTPError) as anonymous:
                post(client, url + '/light', form)
            self.assertEqual(anonymous.exception.code, 401)
            proof = form_token(client, url)
            with post(client, url + '/login', {'csrf': proof, 'password': 'light-test-only'}) as reply:
                html = reply.read().decode()
            self.assertEqual(panel.entities[0].variant, 'default')
            self.assertIn(f'id="panel-version">iPad Panel v{PANEL_VERSION}', html)
            self.assertIn('<summary aria-label="Color &amp; brightness">Color / dim</summary>', html)
            self.assertIn('class="light-disclosure" hidden', html)
            self.assertIn('type="range" name="value"', html)
            self.assertIn('type="text" name="value"', html)
            self.assertNotIn('type="color"', html)
            csrf = form_token(client, url)
            for invalid in ({**form, 'csrf': 'wrong'}, {**form, 'csrf': csrf, 'id': simple},
                            {**form, 'csrf': csrf, 'id': 'light.unselected'}, {**form, 'csrf': csrf, 'value': '#bad'}):
                with self.assertRaises(HTTPError) as rejected:
                    post(client, url + '/light', invalid)
                self.assertEqual(rejected.exception.code, 403)
            api.assert_not_called()
            form['csrf'] = csrf
            with post(client, url + '/light', form) as reply:
                self.assertIn(b'value="#679ef1"', reply.read())
            api.assert_any_call('/services/light/turn_on', {'entity_id': rgb, 'rgb_color': [102, 153, 238]})
            with post(client, url + '/light', {**form, 'action': 'brightness', 'value': '50'}) as reply:
                self.assertIn(b'51%', reply.read())
            api.assert_any_call('/services/light/turn_on', {'entity_id': rgb, 'brightness_pct': 50})
            with post(client, url + '/light', {**form, 'action': 'brightness', 'value': '0'}):
                pass
            api.assert_any_call('/services/light/turn_off', {'entity_id': rgb})
            with client.open(url + '/data') as reply:
                data = json.load(reply)
            self.assertEqual(data['lights'][rgb]['power'], 'off')
            self.assertEqual(data['values'][rgb], ['off', ''])
            api.side_effect = OSError()
            panel.poll()
            api.reset_mock()
            self.assertFalse(panel.confirm_light(rgb, 'turn_on', ''))
            api.assert_not_called()
