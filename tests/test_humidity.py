import json
import unittest
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, build_opener
from unittest.mock import patch

from test_panel import serve
from test_controls import post
from test_first_run import form_token
from humidity import command, describe
from panel import Panel, Settings, handler


class HumidityTests(unittest.TestCase):
    def test_validate_target_ranges_modes_and_unavailable_state(self):
        attrs = {'humidity': 55, 'min_humidity': 37.5, 'max_humidity': 69.5, 'available_modes': ['auto', 'sleep']}
        state = describe({'state': 'on', 'attributes': attrs})
        self.assertEqual((state['min'], state['max']), (38, 69))
        for action, value in (('humidity', '37'), ('humidity', '70'), ('humidity', '55.5'), ('mode', 'eco')):
            self.assertIsNone(command(state, action, value))
        self.assertEqual(command(state, 'mode', 'sleep'), ('set_mode', {'mode': 'sleep'}))
        self.assertIsNone(command(describe({'state': 'unavailable', 'attributes': attrs}), 'turn_on', ''))

    def test_humidity_steps(self):
        for target, down, up in [(50, 49, 51), (50.5, 50, 51), (30, None, 31), (70, 69, None),
                                 (0, None, 30), (90, 70, None), (None, None, None)]:
            with self.subTest(target=target):
                attrs = {'humidity': target, 'min_humidity': 30, 'max_humidity': 70}
                state = describe({'state': 'on', 'attributes': attrs})
                for direction, expected in [('down', down), ('up', up)]:
                    result = command(state, 'humidity_' + direction, '65')
                    self.assertEqual(result, None if expected is None else ('set_humidity', {'humidity': expected}))
                    self.assertEqual(state[direction], expected)
        unavailable = describe({'state': 'unavailable', 'attributes': {'humidity': 50}})
        self.assertIsNone(command(unavailable, 'humidity_up', ''))

    def test_http_forms_confirm_power_target_and_mode(self):
        entity = 'humidifier.room'
        widgets = [{'id': entity}]
        panel = Panel(Settings.from_options({'demo': False, 'timezone': 'UTC', 'entities': widgets},
                                            'http://ha/api', 'token', password='humidity-test'))
        panel.selection.save(widgets, '')
        device = {'state': 'off', 'attributes': {'current_humidity': 42, 'humidity': 50, 'min_humidity': 30,
                                                'max_humidity': 70, 'mode': 'auto', 'available_modes': ['auto', 'sleep']}}

        def api(path, payload=None):
            if path == '/states/' + entity:
                return device
            if path.endswith('/turn_on'):
                device['state'] = 'on'
            else:
                device['attributes'].update({key: value for key, value in payload.items() if key != 'entity_id'})
            return []

        with patch.object(panel, 'request', side_effect=api) as request, serve(handler(panel)) as url:
            panel.poll()
            client = build_opener(HTTPCookieProcessor(CookieJar()))
            form = {'id': entity, 'action': 'humidity', 'value': '60'}
            with self.assertRaises(HTTPError) as anonymous:
                post(client, url + '/humidifier', form)
            self.assertEqual(anonymous.exception.code, 401)
            proof = form_token(client, url)
            with post(client, url + '/login', {'csrf': proof, 'password': 'humidity-test'}) as reply:
                page = reply.read().decode()
            self.assertIn('id="panel-menu"><summary', page)
            self.assertIn('class="humidifier-current">42%', page)
            self.assertIn('name="value" type="number" min="30" max="70"', page)
            csrf = form_token(client, url)
            request.reset_mock()
            for invalid in ({**form, 'csrf': 'bad'}, {**form, 'csrf': csrf, 'id': 'humidifier.other'},
                            {**form, 'csrf': csrf, 'value': '95'}):
                with self.assertRaises(HTTPError) as rejected:
                    post(client, url + '/humidifier', invalid)
                self.assertEqual(rejected.exception.code, 403)
            request.assert_not_called()
            for action, value, service, payload in [('turn_on', '', 'turn_on', {}),
                                                     ('humidity', '60', 'set_humidity', {'humidity': 60}),
                                                     ('mode', 'sleep', 'set_mode', {'mode': 'sleep'})]:
                with post(client, url + '/humidifier', {**form, 'csrf': csrf, 'action': action, 'value': value}) as reply:
                    self.assertIn(b'State confirmed', reply.read())
                request.assert_any_call('/services/humidifier/' + service, {'entity_id': entity, **payload})
            with client.open(url + '/data') as reply:
                data = json.load(reply)
            state = data['humidifiers'][entity]
            self.assertEqual((state['power'], state['target'], state['mode']), ('on', 60, 'sleep'))
            self.assertEqual(data['values'][entity], ['on', ''])
