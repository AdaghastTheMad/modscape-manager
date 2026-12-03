// Prevents an extra console window on Windows release builds (harmless elsewhere).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Linux (WebKitGTK): GTK's overlay scrollbars float over the page and cover the
    // buttons at the right edge of lists. Classic scrollbars take their own space.
    // Set before GTK starts; a value the user set themselves wins.
    #[cfg(target_os = "linux")]
    if std::env::var_os("GTK_OVERLAY_SCROLLING").is_none() {
        // Nothing else runs yet (one thread, before any library starts).
        std::env::set_var("GTK_OVERLAY_SCROLLING", "0");
    }
    modscape_manager_lib::run()
}
