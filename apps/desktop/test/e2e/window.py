# A small application with a field and a button, for a virtual screen: it writes what its field holds
# in a file when its button is pressed. Its title and the file come on the command line.

import sys

import gi

gi.require_version("Gtk", "3.0")
from gi.repository import Gtk

title, kept = sys.argv[1:]
window = Gtk.Window(title=title)
box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
field = Gtk.Entry()
button = Gtk.Button(label="Keep")
window.add(box)
box.add(field)
box.add(button)


def keep(_):
    with open(kept, "a") as file:
        file.write(f"{title}:{field.get_text()}\n")


button.connect("clicked", keep)
window.set_default_size(300, 200)
window.show_all()
Gtk.main()
