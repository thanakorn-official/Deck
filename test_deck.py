"""Run: python -m unittest test_deck   (no real key is pressed, no app is opened)"""
import http.client
import json
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import deck


class ConfigTest(unittest.TestCase):
    def write(self, text, encoding="utf-8"):
        p = Path(self.enterContext(tempfile.TemporaryDirectory())) / "c.json"
        p.write_text(text, encoding=encoding)
        return p

    def test_shipped_config_is_valid(self):
        self.assertEqual(len(deck.load_config()["buttons"]), 12)

    def test_notepad_bom_is_accepted(self):
        self.assertEqual(deck.load_config(self.write('{"buttons": []}', "utf-8-sig"))["buttons"], [])

    def test_bad_configs_are_rejected(self):
        lock = {"id": "a", "label": "a", "action": {"type": "lock"}}
        for buttons in ([lock, lock],
                        [{**lock, "action": {"type": "shell"}}],
                        [{**lock, "action": {"type": "keys", "keys": "ctrl+nope"}}]):
            with self.subTest(buttons), self.assertRaises(ValueError):
                deck.load_config(self.write(json.dumps({"buttons": buttons})))

    def test_key_names(self):
        self.assertEqual(deck.parse_keys("Ctrl + shift+m"), [0x11, 0x10, 0x4D])
        self.assertEqual(deck.parse_keys("f13"), [0x7C])

    def test_input_struct_size(self):
        self.assertEqual(deck.ctypes.sizeof(deck.INPUT), 40)  # 64-bit Windows


class NoahTest(unittest.TestCase):
    def ask(self, text):
        p = Path(self.enterContext(tempfile.TemporaryDirectory())) / "service.json"
        p.write_text(text, encoding="utf-8")
        return deck.ask_noah(p)

    def test_asks_with_the_pass_and_only_on_this_pc(self):
        seen = []

        class Noah(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                seen.append((self.path, self.headers["Authorization"]))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"providers": [{"id": "codex"}]}')

        server = HTTPServer(("127.0.0.1", 0), Noah)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        port = server.server_address[1]
        self.assertEqual(self.ask(json.dumps({"url": f"http://127.0.0.1:{port}/v1", "token": "t"})), [{"id": "codex"}])
        self.assertEqual(seen, [("/v1/usage", "Bearer t")])
        self.assertIsNone(self.ask(json.dumps({"url": f"http://localhost:{port}/v1", "token": "t"})))
        self.assertEqual(len(seen), 1)

    def test_noah_not_there(self):
        self.assertIsNone(deck.ask_noah(Path("nowhere.json")))
        self.assertIsNone(self.ask("[]"))
        self.assertIsNone(self.ask('{"url": "http://127.0.0.1:9/v1", "token": "t"}'))


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.calls = calls = []

        class H(deck.Handler):
            actions = {k: calls.append for k in deck.ACTIONS}

        self.server = deck.Server(("127.0.0.1", 0), H)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def request(self, method, path, body=None, **headers):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        self.addCleanup(c.close)
        c.request(method, path, body, {k.replace("_", "-"): v for k, v in headers.items()})
        r = c.getresponse()
        return r.status, r.read().decode("utf-8")

    def press(self, button_id, **headers):
        return self.request("POST", "/api/press", json.dumps({"id": button_id}), **{"X_Deck": "1", **headers})[0]

    def test_press_runs_only_that_button(self):
        self.assertEqual(self.press("mic"), 200)
        self.assertEqual(self.calls, [{"type": "keys", "keys": "alt+shift+v"}])

    def test_unknown_button(self):
        self.assertEqual(self.press("nope"), 404)
        self.assertEqual(self.calls, [])

    def test_other_websites_cannot_press(self):
        self.assertEqual(self.press("lock", X_Deck="0"), 403)
        self.assertEqual(self.press("lock", Origin="https://evil.example"), 403)
        self.assertEqual(self.press("lock", Host="evil.example"), 403)
        self.assertEqual(self.press("lock", Origin=f"http://localhost:{self.port}"), 200)
        self.assertEqual(len(self.calls), 1)

    def test_phone_never_sees_commands(self):
        status, body = self.request("GET", "/api/buttons")
        self.assertEqual(status, 200)
        for secret in ("action", "Code.exe", "LOCALAPPDATA"):
            self.assertNotIn(secret, body)

    def test_state_reports_real_audio(self):
        status, body = self.request("GET", "/api/state")
        self.assertEqual(status, 200)
        state = json.loads(body)
        self.assertEqual(set(state), {"volume", "sound_muted", "mic_muted"})
        self.assertIn(type(state["mic_muted"]), (bool, type(None)))
        if state["volume"] is not None:
            self.assertTrue(0 <= state["volume"] <= 100)

    def test_state_survives_repeated_polling(self):
        for _ in range(200):
            deck.audio_state()

    def test_usage_is_answered_at_once_and_never_shows_noahs_pass(self):
        go = threading.Event()

        def ask():
            go.wait(5)
            return [{"id": "claude", "name": "Claude Code", "limits": []}]

        self.server.RequestHandlerClass.usage = deck.Usage(ask)
        self.assertEqual(json.loads(self.request("GET", "/api/usage")[1]), {"providers": None})
        go.set()
        for _ in range(50):
            status, body = self.request("GET", "/api/usage")
            if "claude" in body:
                break
            time.sleep(.05)
        self.assertEqual((status, json.loads(body)["providers"][0]["id"]), (200, "claude"))
        self.assertEqual(self.request("GET", "/api/usage", Origin="https://evil.example")[0], 403)

    def test_other_websites_cannot_read_state(self):
        self.assertEqual(self.request("GET", "/api/state", Origin="https://evil.example")[0], 403)

    def test_static_and_traversal(self):
        self.assertEqual(self.request("GET", "/")[0], 200)
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        self.addCleanup(c.close)
        c.request("GET", "/font.ttf")
        self.assertEqual(c.getresponse().read(4), b"\x00\x01\x00\x00")
        self.assertEqual(self.request("GET", "/../config.json")[0], 404)
        self.assertEqual(self.request("GET", "/config.json")[0], 404)

    def test_second_copy_cannot_take_the_port(self):
        with self.assertRaises(OSError):
            deck.Server(("127.0.0.1", self.port), deck.Handler)


if __name__ == "__main__":
    unittest.main()
