"""Modal dialogs drawn entirely with Tk widgets, without native alerts."""
import tkinter as tk
from tkinter import ttk


def _show(title, message, *, parent, buttons, dismiss):
    owner = parent.winfo_toplevel()
    previous_focus = owner.focus_get()
    previous_grab = owner.grab_current()
    previous_grab_status = previous_grab.grab_status() if previous_grab else None
    result = dismiss
    dialog = tk.Toplevel(owner)
    dialog.withdraw()
    dialog.title(title)
    dialog.resizable(False, False)
    # A transient of a withdrawn owner may never become visible on some Tk builds.
    if owner.winfo_viewable():
        dialog.transient(owner)

    def finish(value):
        nonlocal result
        result = value
        dialog.destroy()
        return "break"

    frame = ttk.Frame(dialog, padding=20)
    frame.pack(fill="both", expand=True)
    ttk.Label(frame, text=message, wraplength=440, justify="left").pack(
        fill="x", pady=(0, 16))
    row = ttk.Frame(frame)
    row.pack(anchor="e")
    default_button = None
    for label, value in buttons:
        button = ttk.Button(row, text=label, command=lambda v=value: finish(v))
        button.pack(side="left", padx=4)
        if default_button is None:
            default_button = button
            button.configure(default="active")
    dialog.bind("<Return>", lambda event: finish(buttons[0][1]))
    dialog.bind("<Escape>", lambda event: finish(dismiss))
    dialog.protocol("WM_DELETE_WINDOW", lambda: finish(dismiss))

    dialog.update_idletasks()
    width, height = dialog.winfo_reqwidth(), dialog.winfo_reqheight()
    if owner.winfo_viewable():
        x = owner.winfo_rootx() + (owner.winfo_width() - width) // 2
        y = owner.winfo_rooty() + (owner.winfo_height() - height) // 2
    else:
        # Startup failures have a hidden root, so center on the screen instead.
        x = (dialog.winfo_screenwidth() - width) // 2
        y = (dialog.winfo_screenheight() - height) // 2
    dialog.geometry(f"+{max(0, x)}+{max(0, y)}")
    dialog.deiconify()
    try:
        dialog.wait_visibility()
        dialog.grab_set()
        default_button.focus_set()
        dialog.wait_window()
    finally:
        if dialog.winfo_exists():
            dialog.destroy()
        if previous_grab is not None and previous_grab.winfo_exists():
            if previous_grab_status == "global":
                previous_grab.grab_set_global()
            else:
                previous_grab.grab_set()
        if previous_focus is not None and previous_focus.winfo_exists():
            previous_focus.focus_set()
    return result


def showinfo(title, message, *, parent):
    return _show(title, message, parent=parent, buttons=(("好", "ok"),), dismiss="ok")


showwarning = showinfo
showerror = showinfo


def askyesno(title, message, *, parent):
    return _show(title, message, parent=parent,
                 buttons=(("是", True), ("否", False)), dismiss=False)


def askyesnocancel(title, message, *, parent):
    return _show(title, message, parent=parent,
                 buttons=(("是", True), ("否", False), ("取消", None)), dismiss=None)
