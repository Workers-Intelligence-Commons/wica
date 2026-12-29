# The parts of a desktop the application speaks to, on the session bus of a virtual screen: the tray
# that shows icons, and the service that shows notifications. It answers one command per line on its
# standard input with one line of JSON, so that a test sees and presses what a person would.

import json
import sys

import dbus
import dbus.mainloop.glib
import dbus.service
from gi.repository import GLib

ITEM = "org.kde.StatusNotifierItem"
MENU = "com.canonical.dbusmenu"
WATCHER = "org.kde.StatusNotifierWatcher"
NOTIFICATIONS = "org.freedesktop.Notifications"

dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
items = []
shown = {}
gone = []


class Watcher(dbus.service.Object):
    @dbus.service.method(WATCHER, in_signature="s", sender_keyword="sender")
    def RegisterStatusNotifierItem(self, service, sender=None):
        name, path = (sender, service) if service.startswith("/") else (service, "/StatusNotifierItem")
        items.append((name, path))
        self.StatusNotifierItemRegistered(name + path)

    @dbus.service.method(WATCHER, in_signature="s")
    def RegisterStatusNotifierHost(self, service):
        pass

    @dbus.service.signal(WATCHER, signature="s")
    def StatusNotifierItemRegistered(self, service):
        pass

    @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature="ss", out_signature="v")
    def Get(self, interface, name):
        return self.GetAll(interface)[name]

    @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature="s", out_signature="a{sv}")
    def GetAll(self, interface):
        return {
            "IsStatusNotifierHostRegistered": True,
            "ProtocolVersion": dbus.Int32(0),
            "RegisteredStatusNotifierItems": dbus.Array([n + p for n, p in items], signature="s"),
        }


class Notifications(dbus.service.Object):
    last = 0

    @dbus.service.method(NOTIFICATIONS, in_signature="susssasa{sv}i", out_signature="u")
    def Notify(self, app, replaces, icon, title, body, actions, hints, timeout):
        if not replaces:
            Notifications.last += 1
            replaces = Notifications.last
        shown[int(replaces)] = {"title": str(title), "body": str(body)}
        return dbus.UInt32(replaces)

    @dbus.service.method(NOTIFICATIONS, in_signature="u")
    def CloseNotification(self, number):
        if shown.pop(int(number), None) is not None:
            gone.append(int(number))
        self.NotificationClosed(number, 3)

    @dbus.service.method(NOTIFICATIONS, out_signature="as")
    def GetCapabilities(self):
        return ["body", "actions", "persistence"]

    @dbus.service.method(NOTIFICATIONS, out_signature="ssss")
    def GetServerInformation(self):
        return ("wica-test", "wica", "1", "1.2")

    @dbus.service.signal(NOTIFICATIONS, signature="uu")
    def NotificationClosed(self, number, reason):
        pass

    @dbus.service.signal(NOTIFICATIONS, signature="us")
    def ActionInvoked(self, number, action):
        pass


watcher_name = dbus.service.BusName(WATCHER, bus)
watcher = Watcher(bus, "/StatusNotifierWatcher")
notifications_name = dbus.service.BusName(NOTIFICATIONS, bus)
notifications = Notifications(bus, "/org/freedesktop/Notifications")


def tray():
    """The icon that is there now: those of an application that stopped are gone from the bus."""
    for name, path in reversed(items):
        if bus.name_has_owner(name):
            return bus.get_object(name, path, introspect=False)
    return None


def menu(item):
    path = item.Get(ITEM, "Menu", dbus_interface=dbus.PROPERTIES_IFACE)
    return bus.get_object(item.bus_name, path, introspect=False)


def entries(item):
    _, (_, _, children) = menu(item).GetLayout(0, -1, ["label", "enabled"], dbus_interface=MENU)
    return [(int(i), str(p.get("label", "")), bool(p.get("enabled", True))) for i, p, _ in children]


def answer(command):
    name, _, rest = command.partition(" ")
    if name == "notifications":
        return list(shown.values())
    if name == "notification-click":
        number = next(n for n, it in shown.items() if it["title"] == rest)
        notifications.ActionInvoked(number, "default")
        return True
    item = tray()
    if name == "tray":
        return None if item is None else [label for _, label, _ in entries(item) if label]
    if name == "tray-click":
        item.Activate(0, 0, dbus_interface=ITEM)
        return True
    if name == "tray-choose":
        number = next(i for i, label, _ in entries(item) if label == rest)
        menu(item).Event(number, "clicked", dbus.Int32(0, variant_level=1), dbus.UInt32(0), dbus_interface=MENU)
        return True
    raise ValueError(command)


def heard(source, condition):
    line = sys.stdin.readline()
    if not line:
        loop.quit()
        return False
    try:
        said = {"ok": answer(line.strip())}
    except Exception as error:
        said = {"error": f"{type(error).__name__}: {error}"}
    print(json.dumps(said), flush=True)
    return True


loop = GLib.MainLoop()
GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, heard)
print(json.dumps({"ok": "ready"}), flush=True)
loop.run()
