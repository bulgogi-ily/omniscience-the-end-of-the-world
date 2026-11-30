import glob
import os
B = os.path.dirname(os.path.abspath(__file__))
from setuptools import setup
HERE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "app"))
setup(
    name="Omniscience",
    app=[os.path.join(HERE, "desktop.py")],
    data_files=[("templates", [os.path.join(HERE, "templates", f) for f in os.listdir(os.path.join(HERE, "templates"))])]
    + [(os.path.relpath(d, HERE), [os.path.join(d, f) for f in fs])
       for d, _, fs in os.walk(os.path.join(HERE, "static")) if fs]
    + [("llama", [os.path.join(B, "llama", f) for f in os.listdir(os.path.join(B, "llama"))]),
       ("models", glob.glob(os.path.join(B, "..", "models", "*.gguf")))],
    options={"py2app": {
        "iconfile": os.path.join(os.path.dirname(os.path.abspath(__file__)), "icon.icns"),
        "packages": ["flask", "jinja2", "werkzeug", "lxml", "requests", "webview", "certifi"],
        "includes": ["app", "libzim"],
        "plist": {
            "CFBundleName": "Omniscience",
            "CFBundleDisplayName": "Omniscience",
            "CFBundleIdentifier": "local.omniscience",
            "CFBundleShortVersionString": "1.0",
            "NSHighResolutionCapable": True,
            "LSMinimumSystemVersion": "13.0",
            "NSAppTransportSecurity": {"NSAllowsLocalNetworking": True},
        },
    }},
)
