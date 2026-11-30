"""Native macOS app for offline Wikipedia. Closing the window stops everything."""
import os
import socket
import subprocess
import sys
import threading

# Never do network lookups at startup (would hang with no internet).
socket.getfqdn = lambda name="": name or "localhost"

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import webview  # noqa: E402
from werkzeug.serving import make_server  # noqa: E402

import app as wiki  # noqa: E402


def ask_for_zim():
    """Native macOS file picker (works offline). Returns a path or None."""
    script = ('POSIX path of (choose file with prompt "Where is your Wikipedia .zim file?" '
              'of type {"zim", "org.openzim.zim", "public.data"})')
    r = subprocess.run(["osascript", "-e", script], capture_output=True, text=True)
    p = r.stdout.strip()
    return p if p.endswith(".zim") else None


zim_path = wiki.find_zim()
if not zim_path:
    zim_path = ask_for_zim()
    if not zim_path:
        sys.exit(0)
    wiki.remember_zim(zim_path)
wiki.load(zim_path)

server = make_server("127.0.0.1", 0, wiki.app, threaded=True)  # any free port
port = server.socket.getsockname()[1]
threading.Thread(target=server.serve_forever, daemon=True).start()
wiki.start_llama()

window = webview.create_window(
    "Omniscience", f"http://127.0.0.1:{port}/",
    width=1200, height=860, min_size=(420, 500), background_color="#F4ECDC",
    text_select=True)


def shutdown():
    if wiki.llama_proc:
        wiki.llama_proc.terminate()


window.events.closed += shutdown
webview.start()
shutdown()
os._exit(0)
