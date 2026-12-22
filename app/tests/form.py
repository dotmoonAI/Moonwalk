"""The window that the test on Linux works in. The same one as on Windows."""
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk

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
window.connect("destroy", Gtk.main_quit)
window.show_all()
Gtk.main()
