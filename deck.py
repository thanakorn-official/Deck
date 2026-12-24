"""Phone Deck: turns a phone on USB into a button panel for this PC.

Listens on 127.0.0.1 only. The phone reaches it through `adb reverse`, so
nothing is exposed to the network. The phone can only send a button id; what
each button does is read from config.json on this PC.
"""
import ctypes
import json
import logging
import os
import subprocess
import sys
import threading
import time
import urllib.request
from ctypes import wintypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONFIG = HERE / "config.json"
CREATE_NO_WINDOW = 0x08000000
log = logging.getLogger("deck")

# ---------- keyboard ----------

VK = {
    "ctrl": 0x11, "shift": 0x10, "alt": 0x12, "win": 0x5B,
    "enter": 0x0D, "esc": 0x1B, "tab": 0x09, "space": 0x20,
    "backspace": 0x08, "delete": 0x2E, "insert": 0x2D,
    "home": 0x24, "end": 0x23, "pageup": 0x21, "pagedown": 0x22,
    "left": 0x25, "up": 0x26, "right": 0x27, "down": 0x28,
    "printscreen": 0x2C,
    "volumemute": 0xAD, "volumedown": 0xAE, "volumeup": 0xAF,
    "nexttrack": 0xB0, "prevtrack": 0xB1, "playpause": 0xB3,
}
VK.update({f"f{n}": 0x6F + n for n in range(1, 25)})
VK.update({c: ord(c.upper()) for c in "abcdefghijklmnopqrstuvwxyz0123456789"})
EXTENDED = {VK[k] for k in (
    "win", "delete", "insert", "home", "end", "pageup", "pagedown", "left",
    "up", "right", "down", "printscreen", "volumemute", "volumedown",
    "volumeup", "nexttrack", "prevtrack", "playpause")}


class MOUSEINPUT(ctypes.Structure):  # only here to give the union its real size
    _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG),
                ("mouseData", wintypes.DWORD), ("dwFlags", wintypes.DWORD),
                ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD),
                ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD),
                ("dwExtraInfo", ctypes.c_size_t)]


class _INPUTUNION(ctypes.Union):
    _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT)]


class INPUT(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("u", _INPUTUNION)]


def parse_keys(combo):
    """'ctrl+shift+m' -> [0x11, 0x10, 0x4D]"""
    keys = [k.strip().lower() for k in combo.split("+")]
    unknown = [k for k in keys if k not in VK]
    if unknown:
        raise ValueError(f"ไม่รู้จักปุ่ม: {', '.join(unknown)}")
    return [VK[k] for k in keys]


def send_keys(combo):
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    vks = parse_keys(combo)
    events = [(vk, 0) for vk in vks] + [(vk, 2) for vk in reversed(vks)]
    arr = (INPUT * len(events))()
    for slot, (vk, up) in zip(arr, events):
        slot.type = 1
        flags = up | (1 if vk in EXTENDED else 0)
        slot.u.ki = KEYBDINPUT(vk, user32.MapVirtualKeyW(vk, 0), flags, 0, 0)
    sent = user32.SendInput(len(arr), arr, ctypes.sizeof(INPUT))
    if sent != len(arr):
        raise OSError(f"Windows ไม่รับคีย์ (ส่งได้ {sent}/{len(arr)})")


# ---------- sound and mic state (read only) ----------

class GUID(ctypes.Structure):
    _fields_ = [("a", wintypes.DWORD), ("b", wintypes.WORD), ("c", wintypes.WORD),
                ("d", ctypes.c_ubyte * 8)]

    @classmethod
    def of(cls, text):
        g = cls()
        if ctypes.windll.ole32.CLSIDFromString(ctypes.c_wchar_p(text), ctypes.byref(g)):
            raise ValueError(text)
        return g


def com_call(obj, index, argtypes, *args):
    """Call method number `index` of a COM object; True when it succeeded."""
    table = ctypes.cast(obj, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p)))[0]
    method = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, *argtypes)(table[index])
    return method(obj, *args) >= 0


def endpoint_state(enumerator, flow):
    """(volume percent, muted) of the default speaker (0) or mic (1), else (None, None)."""
    device, control = ctypes.c_void_p(), ctypes.c_void_p()
    try:
        if not com_call(enumerator, 4, [ctypes.c_int, ctypes.c_int, ctypes.c_void_p],
                        flow, 0, ctypes.byref(device)):
            return None, None
        iid = GUID.of("{5CDF2C82-841E-4546-9722-0CF74078229A}")  # IAudioEndpointVolume
        if not com_call(device, 3, [ctypes.c_void_p, wintypes.DWORD, ctypes.c_void_p, ctypes.c_void_p],
                        ctypes.byref(iid), 23, None, ctypes.byref(control)):
            return None, None
        level, muted = ctypes.c_float(), wintypes.BOOL()
        if not (com_call(control, 9, [ctypes.c_void_p], ctypes.byref(level))
                and com_call(control, 15, [ctypes.c_void_p], ctypes.byref(muted))):
            return None, None
        return round(level.value * 100), bool(muted.value)
    finally:
        for obj in (control, device):
            if obj:
                com_call(obj, 2, [])


def audio_state():
    ole32 = ctypes.windll.ole32
    initialised = ole32.CoInitializeEx(None, 0) >= 0
    enumerator = ctypes.c_void_p()
    try:
        clsid = GUID.of("{BCDE0395-E52F-467C-8E3D-C4579291692E}")
        iid = GUID.of("{A95664D2-9614-4F35-A746-DE8DB63617E6}")
        if ole32.CoCreateInstance(ctypes.byref(clsid), None, 23, ctypes.byref(iid),
                                  ctypes.byref(enumerator)) < 0:
            return {"volume": None, "sound_muted": None, "mic_muted": None}
        volume, sound_muted = endpoint_state(enumerator, 0)
        _, mic_muted = endpoint_state(enumerator, 1)
        return {"volume": volume, "sound_muted": sound_muted, "mic_muted": mic_muted}
    finally:
        if enumerator:
            com_call(enumerator, 2, [])
        if initialised:
            ole32.CoUninitialize()


# ---------- AI usage, from NOAH ----------

NOAH = Path(os.path.expandvars(r"%LOCALAPPDATA%\app.noah.hub\service.json"))


def ask_noah(path=NOAH):
    """How much of each AI plan is used, or None while NOAH is not running."""
    try:
        door = json.loads(Path(path).read_text(encoding="utf-8"))
        if not door["url"].startswith("http://127.0.0.1:"):
            return None
        request = urllib.request.Request(door["url"] + "/usage",
                                         headers={"Authorization": f"Bearer {door['token']}"})
        # The first answer takes a while: NOAH asks each AI program.
        with urllib.request.urlopen(request, timeout=90) as answer:
            return json.load(answer)["providers"]
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return None


class Usage:
    """Answers at once with what is known, and asks NOAH again in the background."""

    def __init__(self, ask=ask_noah, age=30):
        self.ask, self.age = ask, age
        self.known, self.asked, self.lock = None, None, threading.Lock()

    def read(self):
        if self.asked is None or time.monotonic() - self.asked > self.age:
            if self.lock.acquire(blocking=False):
                threading.Thread(target=self.refresh, daemon=True).start()
        return {"providers": self.known}

    def refresh(self):
        try:
            self.known = self.ask()
            self.asked = time.monotonic()
        finally:
            self.lock.release()


# ---------- actions ----------

def clean_env():
    # Started from a VS Code terminal, these would make apps misbehave.
    return {k: v for k, v in os.environ.items()
            if not k.upper().startswith(("ELECTRON_", "VSCODE_"))}


def launch(action):
    path = os.path.expandvars(action["path"])
    if not os.path.isfile(path):
        raise FileNotFoundError(f"ไม่เจอโปรแกรม: {path}")
    subprocess.Popen([path, *action.get("args", [])], env=clean_env(),
                     cwd=os.path.dirname(path), close_fds=True,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL)


def open_url(action):
    url = action["url"]
    if not url.lower().startswith(("http://", "https://")):
        raise ValueError("url ต้องขึ้นต้นด้วย http:// หรือ https://")
    os.startfile(url)


def lock_pc(_action):
    if not ctypes.windll.user32.LockWorkStation():
        raise OSError("ล็อกคอมไม่สำเร็จ")


ACTIONS = {
    "keys": lambda a: send_keys(a["keys"]),
    "launch": launch,
    "url": open_url,
    "lock": lock_pc,
}


# ---------- config ----------

def load_config(path=CONFIG):
    # utf-8-sig: Notepad may add a BOM
    cfg = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    seen = set()
    for b in cfg["buttons"]:
        if b["id"] in seen:
            raise ValueError(f"id ซ้ำ: {b['id']}")
        seen.add(b["id"])
        action = b["action"]
        if action.get("type") not in ACTIONS:
            raise ValueError(f"ปุ่ม {b['id']}: ไม่รู้จัก type {action.get('type')}")
        if action["type"] == "keys":
            parse_keys(action["keys"])
    return cfg


def public_buttons(cfg):
    """What the phone sees: looks only, never paths or commands."""
    return [{k: b[k] for k in ("id", "group", "label", "icon", "color", "repeat", "shows") if k in b}
            for b in cfg["buttons"]]


# ---------- web server ----------

STATIC = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/manifest.webmanifest": ("manifest.webmanifest", "application/manifest+json"),
    "/icon.svg": ("icon.svg", "image/svg+xml"),
    "/font.ttf": ("BaiJamjuree-SemiBold.ttf", "font/ttf"),
}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # keep-alive makes repeated presses faster
    timeout = 60
    config_path = CONFIG
    actions = ACTIONS
    read_state = staticmethod(audio_state)
    usage = Usage()

    def log_message(self, *args):
        pass

    def reply(self, status, body, ctype="application/json; charset=utf-8"):
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Frame-Options", "DENY")
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        """Keep other websites, open in any browser, from pressing buttons."""
        port = self.server.server_address[1]
        hosts = {f"localhost:{port}", f"127.0.0.1:{port}"}
        if self.headers.get("Host") not in hosts:
            return False
        origin = self.headers.get("Origin")
        return origin is None or origin in {f"http://{h}" for h in hosts}

    def do_GET(self):
        if not self.allowed():
            return self.reply(403, {"error": "forbidden"})
        if self.path == "/api/buttons":
            try:
                return self.reply(200, {"buttons": public_buttons(load_config(self.config_path))})
            except Exception as e:
                log.error("config: %s", e)
                return self.reply(500, {"error": f"config.json มีปัญหา: {e}"})
        if self.path == "/api/state":
            try:
                return self.reply(200, self.read_state())
            except Exception as e:
                log.error("state: %s", e)
                return self.reply(500, {"error": str(e)})
        if self.path == "/api/usage":
            return self.reply(200, self.usage.read())
        if self.path in STATIC:
            name, ctype = STATIC[self.path]
            return self.reply(200, (HERE / name).read_bytes(), ctype)
        self.reply(404, {"error": "not found"})

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length > 1024:
            self.close_connection = True
            return self.reply(413, {"error": "too large"})
        raw = self.rfile.read(length)
        # The custom header forces a CORS preflight, which is never granted.
        if not self.allowed() or self.headers.get("X-Deck") != "1":
            return self.reply(403, {"error": "forbidden"})
        if self.path != "/api/press":
            return self.reply(404, {"error": "not found"})
        try:
            button_id = json.loads(raw)["id"]
        except (ValueError, KeyError, TypeError):
            return self.reply(400, {"error": "bad request"})
        try:
            cfg = load_config(self.config_path)
            button = next((b for b in cfg["buttons"] if b["id"] == button_id), None)
            if button is None:
                return self.reply(404, {"error": "ไม่มีปุ่มนี้"})
            self.actions[button["action"]["type"]](button["action"])
        except Exception as e:
            log.error("press %s: %s", button_id, e)
            return self.reply(500, {"error": str(e)})
        log.info("press %s", button_id)
        self.reply(200, {"ok": True})


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows, address reuse would let two copies share the port.
    allow_reuse_address = False


# ---------- phone link ----------

def find_adb(cfg):
    candidates = [cfg.get("adb", ""),
                  r"%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe",
                  r"C:\platform-tools\adb.exe"]
    for c in candidates:
        p = os.path.expandvars(c)
        if c and os.path.isfile(p):
            return p
    return None


def keep_phone_linked(port):
    """Re-create the USB tunnel whenever the phone is plugged back in."""
    last = None
    while True:
        try:
            cfg = load_config()
            adb = find_adb(cfg)
            if not adb:
                state = "ไม่เจอ adb.exe"
            else:
                r = subprocess.run(
                    [adb, "-s", cfg["phone_serial"], "reverse", f"tcp:{port}", f"tcp:{port}"],
                    capture_output=True, text=True, encoding="utf-8", errors="replace",
                    timeout=15, creationflags=CREATE_NO_WINDOW)
                state = "connected" if r.returncode == 0 else r.stderr.strip()
        except Exception as e:
            state = f"error: {e}"
        if state != last:
            log.info("phone: %s", state)
            last = state
        time.sleep(5)


def main():
    logging.basicConfig(filename=HERE / "deck.log", level=logging.INFO,
                        encoding="utf-8", format="%(asctime)s %(levelname)s %(message)s")
    port = load_config().get("port", 8765)
    try:
        server = Server(("127.0.0.1", port), Handler)
    except OSError as e:
        log.error("port %s ใช้ไม่ได้ (อาจเปิด Phone Deck อยู่แล้ว): %s", port, e)
        sys.exit(1)
    threading.Thread(target=keep_phone_linked, args=(port,), daemon=True).start()
    log.info("started on 127.0.0.1:%s pid %s", port, os.getpid())
    server.serve_forever()


if __name__ == "__main__":
    main()
