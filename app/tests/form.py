"""The window that the test on Linux works in. The same one as on Windows."""
import gi
gi.require_version("Gdk", "3.0")
gi.require_version("Gtk", "3.0")
from gi.repository import Gdk, Gtk

window = Gtk.Window(title="Moonwalk test", default_width=420, default_height=300)
grid = Gtk.Grid(column_spacing=12, row_spacing=12, margin=20)
window.add(grid)


def box(name, row, **more):
    label, entry = Gtk.Label(label=name), Gtk.Entry(**more)
    label.set_mnemonic_widget(entry)
    grid.attach(label, 0, row, 1, 1)
    grid.attach(entry, 1, row, 1, 1)
    return entry


name = box("Name", 0)
pin = box("Pin", 1, visibility=False, text="hunter2")
pin.set_input_purpose(Gtk.InputPurpose.PASSWORD)
tick, go, out = Gtk.CheckButton(label="Loud"), Gtk.Button(label="Greet"), Gtk.Label(label="waiting")
notes = Gtk.TextView(height_request=60, width_request=200)
notes.get_accessible().set_name("Notes")
for row, thing in enumerate((tick, go, out, notes), 2):
    grid.attach(thing, 1, row, 1, 1)
go.connect("clicked", lambda _: out.set_text(f"Hello {name.get_text()} {tick.get_active()}"))
# Something to draw on.
pad, drawn, line = Gtk.DrawingArea(width_request=120, height_request=90), Gtk.Label(label="blank"), {"lines": 0}
pad.set_events(Gdk.EventMask.BUTTON_PRESS_MASK | Gdk.EventMask.BUTTON_RELEASE_MASK | Gdk.EventMask.BUTTON1_MOTION_MASK)


def up(_, e):
    line["lines"] += 1
    drawn.set_text(f"Drew {line['lines']}: {round(e.x - line['x'])},{round(e.y - line['y'])}{'' if line['moves'] > 2 else ' in a jump'}")


pad.connect("button-press-event", lambda _, e: line.update(x=e.x, y=e.y, moves=0))
pad.connect("motion-notify-event", lambda _, e: line.update(moves=line["moves"] + 1))
pad.connect("button-release-event", up)
grid.attach(pad, 2, 0, 1, 3)
grid.attach(drawn, 2, 3, 1, 1)
window.connect("destroy", Gtk.main_quit)
window.show_all()
Gtk.main()
