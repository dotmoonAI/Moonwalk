import gi, sys, time
gi.require_version('Gtk', '3.0'); gi.require_version('WebKit2', '4.1')
from gi.repository import Gtk, WebKit2, GLib
w = Gtk.Window(); w.set_default_size(700, 500)
v = WebKit2.WebView(website_policies=WebKit2.WebsitePolicies(autoplay=WebKit2.AutoplayPolicy.ALLOW))
s = v.get_settings(); s.set_enable_media_stream(True); s.set_enable_webaudio(True); s.set_enable_mock_capture_devices(True); s.set_media_playback_requires_user_gesture(False)
v.connect('permission-request', lambda _, r: (r.allow(), True)[1])
start = time.time()
def told(*_):
    t = v.get_title() or ''; print(f'{time.time() - start:6.1f}', t, flush=True)
    if t.startswith('END'): Gtk.main_quit()
v.connect('notify::title', told); w.add(v); w.show_all(); v.load_uri('http://127.0.0.1:8123/index.html#' + sys.argv[1])
GLib.timeout_add_seconds(int(sys.argv[2]), Gtk.main_quit); Gtk.main()
