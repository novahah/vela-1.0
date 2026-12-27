"""Vela's Wayland status badge. stdin carries only status and counts from the launcher."""
import os
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("GdkPixbuf", "2.0")
gi.require_version("GtkLayerShell", "0.1")
from gi.repository import GdkPixbuf, GLib, Gtk, GtkLayerShell as Layer


class Badge:
    def __init__(self, icon):
        window = self.window = Gtk.Window()
        window.set_visual(window.get_screen().get_rgba_visual())
        window.set_accept_focus(False)
        window.set_decorated(False)
        window.set_resizable(False)
        window.connect("realize", lambda w: w.get_window().set_pass_through(True))
        Layer.init_for_window(window)
        Layer.set_namespace(window, "vela-thinking")
        Layer.set_layer(window, Layer.Layer.OVERLAY)
        Layer.set_keyboard_mode(window, Layer.KeyboardMode.NONE)
        for edge in (Layer.Edge.RIGHT, Layer.Edge.BOTTOM):
            Layer.set_anchor(window, edge, True)
            Layer.set_margin(window, edge, 22)

        style = Gtk.CssProvider()
        style.load_from_data(b"""
            window { background: transparent; }
            #badge { background: rgba(34, 27, 44, .95); border-radius: 11px;
                     border: 1px solid rgba(235, 212, 248, .17); padding: 9px 13px; }
            label { color: #dcd4e4; font: 14px sans-serif; }
            #tokens { color: #efd3ed; font-weight: 600; font-size: 13px;
                      padding-left: 10px; border-left: 1px solid rgba(235, 212, 248, .22); }
            spinner { color: #c5b5d2; }
        """)
        Gtk.StyleContext.add_provider_for_screen(window.get_screen(), style, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
        row = Gtk.Box(spacing=8)
        row.set_name("badge")
        logo = GdkPixbuf.Pixbuf.new_from_file_at_scale(icon, 18, 18, True)
        self.logo = Gtk.Image.new_from_pixbuf(logo)
        self.logo.set_no_show_all(True)
        row.add(self.logo)
        self.label = Gtk.Label()
        row.add(self.label)
        self.tokens = Gtk.Label()
        self.tokens.set_name("tokens")
        row.add(self.tokens)
        self.spinner = Gtk.Spinner()
        self.spinner.set_no_show_all(True)
        row.add(self.spinner)
        window.add(row)
        self.timer = None

    def show(self):
        self.timer = None
        self.window.show_all()
        return GLib.SOURCE_REMOVE

    def hide(self):
        self.timer = None
        self.window.hide()
        return GLib.SOURCE_REMOVE

    def update(self, line):
        fields = line.split()
        if len(fields) != 4:
            return
        phase, raw, estimated, requests = fields
        names = {b"waiting": "Đang chờ…", b"thinking": "Đang suy nghĩ…",
                 b"answering": "Đang trả lời…", b"end": "Đã dùng"}
        if phase not in names or not requests.isdigit():
            return
        done = phase == b"end"
        if self.timer and (phase != b"waiting" or self.window.get_visible()):
            GLib.source_remove(self.timer)
            self.timer = None
        self.logo.set_visible(phase == b"thinking")
        self.spinner.set_visible(not done)
        if done:
            self.spinner.stop()
            if not raw.isdigit():
                self.hide()
                return
        else:
            self.spinner.start()
        count = int(requests)
        prefix = f"{count} lượt" if count > 1 else "Vela"
        self.label.set_text(f"{prefix} · {names[phase]}")
        number = f"{int(raw):,}".replace(",", ".") if raw.isdigit() else "—"
        self.tokens.set_text(("≈ " if estimated == b"1" else "") + number + " token")
        if phase == b"waiting" and not self.window.get_visible():
            if not self.timer:
                self.timer = GLib.timeout_add(250, self.show)
        else:
            self.show()
            if done:
                self.timer = GLib.timeout_add(3000, self.hide)


def main():
    if not Gtk.init_check()[0] or not Layer.is_supported():
        return
    badge = Badge(sys.argv[1])
    pending = b""

    def read_status(fd, condition):
        nonlocal pending
        data = os.read(fd, 4096)
        if not data:
            Gtk.main_quit()
            return GLib.SOURCE_REMOVE
        lines = (pending + data).split(b"\n")
        pending = lines.pop()
        for phase in lines:
            badge.update(phase)
        return GLib.SOURCE_CONTINUE

    GLib.io_add_watch(sys.stdin.fileno(), GLib.PRIORITY_DEFAULT, GLib.IO_IN | GLib.IO_HUP, read_status)
    Gtk.main()


if __name__ == "__main__":
    main()
