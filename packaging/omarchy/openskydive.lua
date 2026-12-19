-- Copy the lines you want into ~/.config/hypr/bindings.lua.
-- Change the chords if your keymap already uses them.
o.bind("SUPER + ALT + O", "Open OpenSkydive", "openskydive")
o.bind("SUPER + ALT + ESCAPE", "Stop OpenSkydive", "openskydive --stop")

hl.window_rule({
    name = "openskydive-bar",
    match = { title = "^OpenSkydive$" },
    float = true,
    pin = true,
    move = { "monitor_w * 0.5 - window_w * 0.5", 40 },
})
hl.window_rule({
    name = "openskydive-annotations",
    match = { title = "^OpenSkydive Overlay$" },
    float = true,
    no_focus = true,
    no_initial_focus = true,
    move = { 0, 0 },
    size = { "monitor_w", "monitor_h" },
})
