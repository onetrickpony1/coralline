//! The app window: opens .jasp files and puts APA tables on the clipboard.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::State;

use crate::jasp;
use crate::paths::PageNames;

/// The clipboard is kept for the app's lifetime: on Linux the copied table lives only as long as its owner.
struct Clipboard(Mutex<Option<arboard::Clipboard>>);

/// Files to open that come from outside the page: the command line, a second launch while Coralline runs (Linux and
/// Windows, `second_launch`), and on macOS a file opened from Finder (an open-file event, at start or while the app
/// runs). Until the page asks for its first file (`initial_file`, once
/// its listeners are in place) the newest one waits here; after that each one goes to the page at once.
struct Opening(Mutex<(bool, Option<PathBuf>)>);

/// Sends a file to the page to open, or keeps it until the page is ready
fn open_in_window(app: &tauri::AppHandle, path: PathBuf) {
    use tauri::{Emitter, Manager};
    let state = app.state::<Opening>();
    let Ok(mut opening) = state.0.lock() else { return };
    if opening.0 {
        let _ = app.emit("coralline-open", app.state::<PageNames>().to_page(&path));
    } else {
        opening.1 = Some(path);
    }
}

/// Coralline was started again while it runs (Linux and Windows): that second program hands over its command line and
/// folder and ends, and its file opens here, like one opened from the window, which comes to the front.
#[cfg(any(target_os = "linux", windows))]
fn second_launch(app: &tauri::AppHandle, args: Vec<String>, folder: String) {
    use tauri::Manager;
    if let Some(path) = handed_over_file(&args, &folder) {
        open_in_window(app, path);
    }
    for window in app.webview_windows().into_values() {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The file in a second launch's command line (the program first), made absolute with its folder. The plugin hands
/// both over as text, with bytes that aren't UTF-8 replaced, so `main` sends such a path as `--open-bytes=HEX`.
#[cfg(any(target_os = "linux", windows, test))]
fn handed_over_file(args: &[String], folder: &str) -> Option<PathBuf> {
    let arg = args.iter().skip(1).find(|a| !a.starts_with("-psn_"))?;
    if let Some(hex) = arg.strip_prefix(crate::OPEN_BYTES) {
        // main passes on a full path; a relative one is taken from the second launch's folder, like a plain name
        return crate::from_hex(hex).map(|path| std::path::Path::new(folder).join(path));
    }
    if arg.starts_with('-') {
        return None;
    }
    Some(std::path::Path::new(folder).join(arg))
}

/// The longest the window waits for a file to be read. The largest files Coralline takes are read in well under a
/// minute; a file that takes longer (a network folder that stopped answering) gets a message instead of nothing.
const OPEN_LIMIT: std::time::Duration = std::time::Duration::from_secs(120);

/// Reads a file off the window's thread, so a large one doesn't freeze the window
#[tauri::command]
async fn open_jasp(path: String, names: State<'_, PageNames>) -> Result<jasp::JaspFile, String> {
    let path = names.real_path(&path)?;
    tauri::async_runtime::spawn_blocking(move || {
        // The reading thread is left behind if it never ends; the window gets its answer either way
        let (send, receive) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let _ = send.send(jasp::read_path(&path).map_err(|e| e.to_string()));
        });
        receive.recv_timeout(OPEN_LIMIT).unwrap_or_else(|_| {
            Err(format!("reading the file took more than {} minutes, so Coralline stopped waiting (is it on a folder that stopped answering?)", OPEN_LIMIT.as_secs() / 60))
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Whether plots can be redrawn as APA figures here (JASP installed in a way Coralline can use): true, or the reason
/// they can't (the page shows it where it says the file's plots weren't redrawn)
/// Off the window's thread: finding JASP runs its R once (up to a minute) the first time.
#[tauri::command]
async fn figures_available() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(|| crate::figures::available().map(|()| true)).await.map_err(|e| e.to_string())?
}

/// Reruns the file's analyses in JASP's R and returns its plots as APA figures (see figures.rs). Takes from
/// seconds to minutes, so it runs off the window's thread.
#[tauri::command]
async fn make_figures(path: String, names: State<'_, PageNames>) -> Result<serde_json::Value, String> {
    let path = names.real_path(&path)?;
    tauri::async_runtime::spawn_blocking(move || crate::figures::render(&path).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

/// Puts only a figure's picture on the clipboard, for when pasting the whole figure loses the picture
#[tauri::command]
fn copy_picture(src: String, state: State<Clipboard>) -> Result<(), String> {
    let png = crate::figures::data_uri_bytes(&src).ok_or("the picture isn't a PNG data URI")?;
    let image = tauri::image::Image::from_bytes(&png).map_err(|e| e.to_string())?;
    let data = arboard::ImageData {
        width: image.width() as usize,
        height: image.height() as usize,
        bytes: std::borrow::Cow::Owned(image.rgba().to_vec()),
    };
    with_clipboard(&state, |c| c.set_image(data))
}

#[tauri::command]
fn initial_file(state: State<Opening>, names: State<PageNames>) -> Option<String> {
    let mut opening = state.0.lock().ok()?;
    opening.0 = true;
    opening.1.take().map(|p| names.to_page(&p))
}

/// The open-file dialog. Shown from here rather than from the page: the dialog plugin hands the page the path as
/// JSON text, which fails for a file name that isn't UTF-8 (possible on Linux); PageNames keeps the real path.
#[tauri::command]
async fn pick_file(app: tauri::AppHandle, window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    use tauri::Manager;
    let picked = tauri::async_runtime::spawn_blocking(move || pick_path(window)).await.map_err(|e| e.to_string())??;
    Ok(picked.map(|path| app.state::<PageNames>().to_page(&path)))
}

/// Linux: GTK's file chooser, shown here rather than through the dialog plugin, whose GTK code drops a chosen name
/// that isn't UTF-8 (it returns nothing, as if the dialog was cancelled). Blocks until the dialog closes.
#[cfg(target_os = "linux")]
fn pick_path(window: tauri::WebviewWindow) -> Result<Option<PathBuf>, String> {
    let (send, receive) = std::sync::mpsc::channel();
    let parent = window.clone();
    window
        .run_on_main_thread(move || {
            use gtk::prelude::*;
            let parent = parent.gtk_window().ok();
            let dialog = gtk::FileChooserDialog::with_buttons(
                Some("Open a JASP file"),
                parent.as_ref(),
                gtk::FileChooserAction::Open,
                &[("_Cancel", gtk::ResponseType::Cancel), ("_Open", gtk::ResponseType::Accept)],
            );
            dialog.set_default_response(gtk::ResponseType::Accept);
            dialog.set_modal(true);
            // "All files" too: GTK matches a filter against the name as shown, which for a name that isn't UTF-8
            // ends in "(invalid encoding)", so such a .jasp file is only listed there
            let jasp = gtk::FileFilter::new();
            jasp.set_name(Some("JASP files"));
            jasp.add_pattern("*.jasp");
            jasp.add_pattern("*.JASP");
            dialog.add_filter(jasp);
            let all = gtk::FileFilter::new();
            all.set_name(Some("All files"));
            all.add_pattern("*");
            dialog.add_filter(all);
            dialog.connect_response(move |dialog, response| {
                let path = if response == gtk::ResponseType::Accept { dialog.filename() } else { None };
                let _ = send.send(path);
                dialog.close();
            });
            dialog.show();
        })
        .map_err(|e| e.to_string())?;
    // Closing the window without answering drops the dialog and the sender: the same as Cancel
    Ok(receive.recv().unwrap_or(None))
}

#[cfg(not(target_os = "linux"))]
fn pick_path(window: tauri::WebviewWindow) -> Result<Option<PathBuf>, String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = window.dialog().file().set_parent(&window).add_filter("JASP files", &["jasp"]).blocking_pick_file();
    picked.map(|p| p.into_path().map_err(|e| e.to_string())).transpose()
}

/// Dropped files, sent to the page as `coralline-drop`. Tauri's own drop event carries the paths as JSON text too,
/// and isn't sent at all when one of the names isn't UTF-8.
fn dropped(webview: &tauri::Webview, event: &tauri::WebviewEvent) {
    use tauri::{Emitter, Manager};
    if let tauri::WebviewEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
        let names = webview.state::<PageNames>();
        // Only .jasp files get a name the page can open with; the others only tell the page what was dropped
        let paths: Vec<String> = paths
            .iter()
            .map(|p| if p.extension().is_some_and(|e| e.eq_ignore_ascii_case("jasp")) { names.to_page(p) } else { p.to_string_lossy().into_owned() })
            .collect();
        let _ = webview.emit_to(tauri::EventTarget::webview(webview.label()), "coralline-drop", paths);
    }
}

/// The page's recent files and open file: names of files that need a look-up (`PageNames`) and are no longer among
/// them are forgotten
#[tauri::command]
fn keep_page_names(paths: Vec<String>, names: State<PageNames>) {
    names.keep_only(&paths);
}

/// When the file was last saved (milliseconds), so the window can reload it after JASP saves again.
/// None when the file is gone or unreadable.
#[tauri::command]
fn file_stamp(path: String, names: State<PageNames>) -> Option<u64> {
    let modified = std::fs::metadata(names.real_path(&path).ok()?).ok()?.modified().ok()?;
    Some(modified.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64)
}

fn with_clipboard(state: &State<Clipboard>, f: impl FnOnce(&mut arboard::Clipboard) -> Result<(), arboard::Error>) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|_| "the clipboard is busy".to_string())?;
    if guard.is_none() {
        *guard = Some(arboard::Clipboard::new().map_err(|e| e.to_string())?);
    }
    f(guard.as_mut().expect("set above")).map_err(|e| e.to_string())
}

#[tauri::command]
fn copy_apa(html: String, text: String, state: State<Clipboard>) -> Result<(), String> {
    with_clipboard(&state, |c| c.set_html(html, Some(text)))
}

/// The app icon in each colour: blue (light theme), dark grey (dark theme), pink (pink theme), green (green theme)
fn icon_png(variant: &str) -> &'static [u8] {
    match variant {
        "dark" => include_bytes!("../icons/variants/dark.png"),
        "pink" => include_bytes!("../icons/variants/pink.png"),
        "green" => include_bytes!("../icons/variants/green.png"),
        _ => include_bytes!("../icons/variants/blue.png"),
    }
}

/// Shows the icon in the chosen colour: on the window (taskbars on Windows and X11) and, on Linux, in the
/// app's desktop entry, which is where Wayland taskbars look.
#[tauri::command]
fn set_app_icon(variant: String, window: tauri::Window) -> Result<(), String> {
    let png = icon_png(&variant);
    let image = tauri::image::Image::from_bytes(png).map_err(|e| e.to_string())?;
    window.set_icon(image).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    windows_icon::apply(variant_name(&variant), &window).map_err(|e| format!("couldn't update the Windows icon: {e}"))?;
    #[cfg(target_os = "linux")]
    {
        desktop_entries(&variant).map_err(|e| format!("couldn't update the desktop entry: {e}"))?;
        // Wayland taskbars look the icon up once per app id, so the window switches to the id of the
        // entry with this colour's icon
        let id = format!("coralline-{}", variant_name(&variant));
        let target = window.clone();
        window
            .run_on_main_thread(move || {
                if let Ok(gtk_window) = target.gtk_window() {
                    set_wayland_app_id(&gtk_window, &id);
                }
            })
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn variant_name(variant: &str) -> &'static str {
    match variant {
        "dark" => "dark",
        "pink" => "pink",
        "green" => "green",
        _ => "blue",
    }
}

#[cfg(target_os = "linux")]
fn set_wayland_app_id(window: &gtk::ApplicationWindow, id: &str) {
    use gtk::glib::translate::ToGlibPtr;
    use gtk::prelude::*;
    extern "C" {
        fn gdk_wayland_window_set_application_id(window: *mut gtk::gdk::ffi::GdkWindow, id: *const std::os::raw::c_char);
    }
    let Some(gdk_window) = window.window() else { return };
    // Only Wayland windows have an app id; on X11 the window icon is enough
    if gdk_window.type_().name() != "GdkWaylandToplevel" && gdk_window.type_().name() != "GdkWaylandWindow" {
        return;
    }
    let Ok(id) = std::ffi::CString::new(id) else { return };
    unsafe { gdk_wayland_window_set_application_id(gdk_window.to_glib_none().0, id.as_ptr()) };
}

/// Windows: Tauri's set_icon only sets the small title bar icon. The taskbar shows the big one, and the Start
/// menu and pinned taskbar shortcuts show their own icon, so those follow the theme here.
#[cfg(windows)]
mod windows_icon {
    use std::path::{Path, PathBuf};
    use windows::core::{Interface, HSTRING};
    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, STGM_READWRITE};
    use windows::Win32::UI::Shell::{IShellLinkW, SHChangeNotify, ShellLink, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
    use windows::Win32::UI::WindowsAndMessaging::{LoadImageW, SendMessageW, HICON, ICON_BIG, ICON_SMALL, IMAGE_ICON, LR_LOADFROMFILE, WM_SETICON};

    fn ico(variant: &str) -> &'static [u8] {
        match variant {
            "dark" => include_bytes!("../icons/variants/dark.ico"),
            "pink" => include_bytes!("../icons/variants/pink.ico"),
            "green" => include_bytes!("../icons/variants/green.ico"),
            _ => include_bytes!("../icons/variants/blue.ico"),
        }
    }

    /// The .ico for this colour in %LOCALAPPDATA%\coralline\icons (shortcuts need a file to point at)
    fn icon_file(variant: &str) -> std::io::Result<PathBuf> {
        let base = std::env::var_os("LOCALAPPDATA").ok_or_else(|| std::io::Error::other("no LOCALAPPDATA"))?;
        let dir = PathBuf::from(base).join("coralline").join("icons");
        std::fs::create_dir_all(&dir)?;
        let file = dir.join(format!("coralline-{variant}.ico"));
        super::write_if_changed(&file, ico(variant))?;
        Ok(file)
    }

    pub fn apply(variant: &str, window: &tauri::Window) -> Result<(), String> {
        let file = icon_file(variant).map_err(|e| e.to_string())?;
        let hwnd = HWND(window.hwnd().map_err(|e| e.to_string())?.0 as _);
        set_window_icons(hwnd, &file);
        for link in shortcuts() {
            if link.exists() {
                if let Err(e) = set_shortcut_icon(&link, &file) {
                    eprintln!("shortcut {}: {e}", link.display());
                }
            }
        }
        // Explorer and the taskbar cache shortcut icons: ask them to look again
        unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
        Ok(())
    }

    /// The big icon is the taskbar's, the small one the title bar's (both, so they always match)
    fn set_window_icons(hwnd: HWND, file: &Path) {
        for (kind, size) in [(ICON_BIG, 32), (ICON_SMALL, 16)] {
            let loaded = unsafe { LoadImageW(None, &HSTRING::from(file.as_os_str()), IMAGE_ICON, size, size, LR_LOADFROMFILE) };
            if let Ok(handle) = loaded {
                let icon = HICON(handle.0);
                unsafe { SendMessageW(hwnd, WM_SETICON, Some(WPARAM(kind as usize)), Some(LPARAM(icon.0 as isize))) };
            }
        }
    }

    /// The Start menu shortcut install.ps1 makes, and the taskbar pin if there is one
    fn shortcuts() -> Vec<PathBuf> {
        let mut links = Vec::new();
        if let Some(appdata) = std::env::var_os("APPDATA") {
            let roaming = PathBuf::from(appdata);
            links.push(roaming.join(r"Microsoft\Windows\Start Menu\Programs\Coralline.lnk"));
            links.push(roaming.join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Coralline.lnk"));
        }
        links
    }

    fn set_shortcut_icon(link: &Path, icon: &Path) -> windows::core::Result<()> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let shell: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            let file: IPersistFile = shell.cast()?;
            let path = HSTRING::from(link.as_os_str());
            file.Load(&path, STGM_READWRITE)?;
            shell.SetIconLocation(&HSTRING::from(icon.as_os_str()), 0)?;
            file.Save(&path, true)?;
        }
        Ok(())
    }
}

/// Desktop entries, which is where Wayland taskbars find an app's icon: one per colour (coralline-blue,
/// -dark, -pink, -green, hidden from menus, matched by the window's app id), and the launcher entry coralline with
/// the current colour. Files are only rewritten when they change.
#[cfg(target_os = "linux")]
fn desktop_entries(variant: &str) -> std::io::Result<()> {
    let data = match crate::paths::xdg_dir("XDG_DATA_HOME") {
        Some(dir) => dir,
        None => PathBuf::from(std::env::var_os("HOME").ok_or_else(|| std::io::Error::other("no home folder"))?).join(".local/share"),
    };
    let icons = data.join("coralline");
    let apps = data.join("applications");
    std::fs::create_dir_all(&icons)?;
    std::fs::create_dir_all(&apps)?;
    // The program's own path; after an update replaced it (its path then ends in " (deleted)"), the new program at
    // the plain path; failing both, the Exec line the launcher already has, so it never points at a deleted file
    let launcher = apps.join("coralline.desktop");
    let script = icons.join("coralline-launch");
    let exec = match crate::paths::launcher_program(&std::env::current_exe()?) {
        // a path the Exec line can't hold: started through a small script in Coralline's own folder
        Some(program) if crate::paths::needs_launcher_script(&program) => {
            let path = script.to_str().filter(|p| !crate::paths::needs_launcher_script(p)).ok_or_else(|| {
                std::io::Error::other(format!("the app menu can't start Coralline from {} (a % in the folder names): move it to a folder without one", script.display()))
            })?;
            write_if_changed(&script, crate::paths::launcher_script(&program).as_bytes())?;
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755))?;
            crate::paths::exec_value(path)
        }
        Some(program) => {
            let _ = std::fs::remove_file(&script);
            crate::paths::exec_value(&program)
        }
        None => std::fs::read_to_string(&launcher)
            .ok()
            .and_then(|old| crate::paths::existing_exec(&old))
            .ok_or_else(|| std::io::Error::other("the program file has gone (replaced by an update?)"))?,
    };
    let entry = |id: &str, icon: &Path, hidden: bool| {
        format!(
            "[Desktop Entry]\nType=Application\nName=Coralline\nComment=Copy JASP tables and plots as APA 7 tables and figures\nExec={exec}\nIcon={}\nTerminal=false\nCategories=Education;Science;\nStartupWMClass={id}\n{}",
            crate::paths::entry_string(&icon.to_string_lossy()),
            // the launcher is offered for .jasp files (JASP's own MIME type, so both apps are listed); the hidden
            // entries are only there for the taskbar icon
            if hidden { "NoDisplay=true\n" } else { "MimeType=application/x-jaspstats-jasp;\n" }
        )
    };
    // Icon files are named after their content, so a redesigned icon gets a new path: KDE caches icons by path
    let file_of = |name: &str| {
        use std::hash::{Hash, Hasher};
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        icon_png(name).hash(&mut hasher);
        icons.join(format!("icon-{name}-{:08x}.png", hasher.finish() as u32))
    };
    let current_files: Vec<PathBuf> = ["blue", "dark", "pink", "green"].iter().map(|n| file_of(n)).collect();
    if let Ok(entries) = std::fs::read_dir(&icons) {
        for old in entries.flatten().map(|e| e.path()) {
            if old.extension().is_some_and(|x| x == "png") && !current_files.contains(&old) {
                let _ = std::fs::remove_file(old);
            }
        }
    }
    for name in ["blue", "dark", "pink", "green"] {
        let icon = file_of(name);
        write_if_changed(&icon, icon_png(name))?;
        let id = format!("coralline-{name}");
        write_if_changed(&apps.join(format!("{id}.desktop")), entry(&id, &icon, true).as_bytes())?;
    }
    let current = file_of(variant_name(variant));
    // The file type, as JASP's Flatpak defines it, for systems where only Coralline is installed
    let packages = data.join("mime").join("packages");
    std::fs::create_dir_all(&packages)?;
    let mime_changed = write_if_changed(&packages.join("coralline.xml"), MIME_PACKAGE.as_bytes())?;
    if write_if_changed(&launcher, entry("coralline", &current, false).as_bytes())? || mime_changed {
        refresh_app_menu(&data, mime_changed);
    }
    Ok(())
}

/// The .jasp file type (shared-mime-info), with the name JASP's Flatpak registers
#[cfg(target_os = "linux")]
const MIME_PACKAGE: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
    <mime-type type="application/x-jaspstats-jasp">
        <comment>JASP file</comment>
        <glob pattern="*.jasp" weight="5"/>
    </mime-type>
</mime-info>
"#;

/// Rebuilds the caches that menus and file managers read, in the background: the file types (update-mime-database,
/// when the .jasp type was written), the desktop entries' file types (update-desktop-database), and KDE's cache
/// of the entries (sycoca), which it only rebuilds now and then, so a new launcher icon would show up late.
/// Tools that aren't installed are skipped.
#[cfg(target_os = "linux")]
fn refresh_app_menu(data: &Path, mime_changed: bool) {
    let run = |tool: &str, args: &[&std::ffi::OsStr]| -> bool {
        let started = std::process::Command::new(tool)
            .args(args)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn();
        match started {
            Ok(mut child) => {
                std::thread::spawn(move || child.wait());  // reap it, so it doesn't linger as a zombie
                true
            }
            Err(_) => false,
        }
    };
    if mime_changed {
        run("update-mime-database", &[data.join("mime").as_os_str()]);
    }
    run("update-desktop-database", &[data.join("applications").as_os_str()]);
    for tool in ["kbuildsycoca6", "kbuildsycoca5"] {
        if run(tool, &[]) {
            return;
        }
    }
}

/// For the installer: the launcher entry and icons, before the app has been opened (Linux only; elsewhere a no-op)
pub fn install_desktop_entry() -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        move_old_name();
        desktop_entries("blue").map_err(|e| format!("couldn't write the desktop entry: {e}"))?;
    }
    Ok(())
}

#[cfg(any(target_os = "linux", windows))]
/// Returns whether the file was written
fn write_if_changed(path: &Path, bytes: &[u8]) -> std::io::Result<bool> {
    if std::fs::read(path).map(|old| old == bytes).unwrap_or(false) {
        return Ok(false);
    }
    std::fs::write(path, bytes)?;
    Ok(true)
}

/// Opens one of the app's GitHub pages (the author's profile, a new issue) in the default browser. Only those
/// addresses are allowed, so the page can't ask the system to open anything else.
#[tauri::command]
fn open_link(url: String) -> Result<(), String> {
    if !allowed_link(&url) {
        return Err("not one of the app's links".into());
    }
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut c = std::process::Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", &url]);  // unlike "cmd /c start", keeps the & in the address
        c
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut c = std::process::Command::new("open");
        c.arg(&url);
        c
    };
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let mut command = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&url);
        c
    };
    let mut child = command
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

/// The window only ever shows the app's own page. Markup from a file is cleaned before it is shown, but should a
/// link, form or meta refresh get through anyway, this stops the window from leaving the app.
fn own_page(url: &tauri::Url) -> bool {
    let host = match url.scheme() {
        "tauri" => "localhost",                // Linux and macOS
        "http" | "https" => "tauri.localhost", // Windows
        _ => return false,
    };
    // no port and no user name: only the address the app itself is served from
    url.host_str() == Some(host) && url.port().is_none() && url.username().is_empty() && url.password().is_none()
}

fn allowed_link(url: &str) -> bool {
    url == "https://github.com/onetrickpony1"
        || url == "https://github.com/onetrickpony1/coralline/issues/new"
        || (url.starts_with("https://github.com/onetrickpony1/coralline/issues/new?")
            && url.chars().all(|c| c.is_ascii_graphic()))  // URL-encoded: no spaces, quotes are encoded too
}

#[derive(serde::Serialize)]
struct AppInfo {
    version: &'static str,
    os: String,
}

/// For the feedback form: the app version and the system it runs on
#[tauri::command]
fn app_info() -> AppInfo {
    let os = match std::env::consts::OS {
        "linux" => "Linux",
        "windows" => "Windows",
        "macos" => "macOS",
        other => other,
    };
    AppInfo { version: env!("CARGO_PKG_VERSION"), os: format!("{os} ({})", std::env::consts::ARCH) }
}

/// Plain text only (tab-separated), for spreadsheets and plain editors
#[tauri::command]
fn copy_text(text: String, state: State<Clipboard>) -> Result<(), String> {
    with_clipboard(&state, |c| c.set_text(text))
}

/// True on Wayland with an NVIDIA driver older than 545 (the versions with the blank-window bug)
#[cfg(target_os = "linux")]
fn needs_dmabuf_workaround() -> bool {
    if std::env::var_os("WAYLAND_DISPLAY").is_none() {
        return false;
    }
    match std::fs::read_to_string("/proc/driver/nvidia/version") {
        Ok(text) => nvidia_major(&text).is_none_or(|major| major < 545),
        Err(_) => false,
    }
}

/// The driver's major version from /proc/driver/nvidia/version ("... Kernel Module ... 620.70.06 ...")
#[cfg(any(target_os = "linux", test))]
fn nvidia_major(text: &str) -> Option<u32> {
    let first = text.lines().next()?;
    first
        .split_whitespace()
        .find(|w| w.contains('.') && w.split('.').all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit())))?
        .split('.')
        .next()?
        .parse()
        .ok()
}

/// The app was called japasp-tool up to 0.1.0 and jAPAsp (command `japasp`) after that; it is now Coralline. Its
/// settings (theme, recent files) live in WebKit's storage, in a folder named after the app identifier, so the newest
/// old folder is moved to the new name once. On Linux the launcher entries and icons written under the old names
/// are removed (the app writes new ones), and on Windows the old icon folder. The old figures cache is left to the
/// system's cache clean-up. Keep this until most users have updated.
fn move_old_name() {
    const OLD: [&str; 2] = ["io.github.onetrickpony1.japasp", "io.github.onetrickpony1.japasp-tool"];
    const NEW: &str = "io.github.onetrickpony1.coralline";
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from);
    let mut bases: Vec<PathBuf> = Vec::new();
    match crate::paths::xdg_dir("XDG_DATA_HOME") {
        Some(dir) => bases.push(dir),
        None => bases.extend(home.iter().map(|h| h.join(".local/share"))),
    }
    bases.extend(std::env::var_os("LOCALAPPDATA").map(PathBuf::from));
    bases.extend(std::env::var_os("APPDATA").map(PathBuf::from));
    bases.extend(home.iter().flat_map(|h| [h.join("Library/Application Support"), h.join("Library/WebKit"), h.join("Library/Caches")]));
    for base in &bases {
        let new = base.join(NEW);
        for old in OLD.iter().map(|name| base.join(name)) {
            if old.is_dir() && !new.exists() {
                let _ = std::fs::rename(&old, &new);
            }
        }
    }
    #[cfg(target_os = "linux")]
    if let Some(data) = bases.first() {
        for name in ["japasp", "japasp-tool"] {
            for variant in ["", "-blue", "-dark", "-pink", "-green"] {
                let entry = data.join("applications").join(format!("{name}{variant}.desktop"));
                if std::fs::read_to_string(&entry).is_ok_and(|text| text.contains("Name=jAPAsp")) {
                    let _ = std::fs::remove_file(entry);
                }
            }
            let icons = data.join(name);
            if let Ok(entries) = std::fs::read_dir(&icons) {
                for icon in entries.flatten().map(|e| e.path()) {
                    if icon.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("icon-") && n.ends_with(".png")) {
                        let _ = std::fs::remove_file(icon);
                    }
                }
                let _ = std::fs::remove_dir(icons);  // only if nothing else is in it (the installer keeps the program there)
            }
        }
    }
    #[cfg(windows)]
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        let icons = PathBuf::from(local).join("japasp").join("icons");
        if icons.is_dir() && std::fs::read_dir(&icons).is_ok_and(|mut e| e.all(|f| f.is_ok_and(|f| f.file_name().to_string_lossy().ends_with(".ico")))) {
            let _ = std::fs::remove_dir_all(&icons);
            let _ = std::fs::remove_dir(icons.parent().unwrap());
        }
    }
}

pub fn run(file: Option<PathBuf>) {
    move_old_name();
    // Older NVIDIA drivers on Wayland show WebKit windows blank unless WebKit's DMA-BUF renderer is off. Turning it
    // off makes WebKit copy every frame through memory, which makes scrolling slow, so it is only done there.
    // Setting WEBKIT_DISABLE_DMABUF_RENDERER yourself (0 or 1) always wins.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() && needs_dmabuf_workaround() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }

    let builder = tauri::Builder::default();
    // First, so a second launch ends before it sets anything else up
    #[cfg(any(target_os = "linux", windows))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(second_launch));
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri::plugin::Builder::<tauri::Wry>::new("stay-in-app").on_navigation(|_, url| own_page(url)).build())
        .manage(Clipboard(Mutex::new(None)))
        .manage(Opening(Mutex::new((false, file))))
        .manage(PageNames::default())
        .on_webview_event(dropped)
        .setup(|app| {
            // CORALLINE_CONSOLE=1: the page's console messages and errors go to standard output, for the window test
            // (tools/window-smoke.sh), which has no developer tools to read them in
            #[cfg(target_os = "linux")]
            if std::env::var_os("CORALLINE_CONSOLE").is_some_and(|v| v == "1") {
                use tauri::Manager;
                for webview in app.webview_windows().into_values() {
                    let _ = webview.with_webview(|w| {
                        use webkit2gtk::{SettingsExt, WebViewExt};
                        if let Some(settings) = w.inner().settings() {
                            settings.set_enable_write_console_messages_to_stdout(true);
                        }
                    });
                }
            }
            #[cfg(not(target_os = "linux"))]
            let _ = app;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![open_jasp, figures_available, make_figures, copy_picture, initial_file, pick_file, keep_page_names, copy_apa, copy_text, file_stamp, set_app_icon, open_link, app_info])
        .build(tauri::generate_context!())
        .expect("the app window couldn't start")
        .run(|_app, _event| {
            // macOS: a .jasp opened from Finder (double-click, Open With, dropped on the Dock icon) comes as an
            // event, not as an argument, both when it starts the app and while the app runs
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                if let Some(path) = urls.iter().filter_map(|u| u.to_file_path().ok()).find(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("jasp"))) {
                    open_in_window(_app, path);
                }
            }
        });
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_second_launch_hands_over_its_file() {
        use super::handed_over_file;
        use std::path::PathBuf;
        let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<String>>();
        assert_eq!(handed_over_file(&args(&["coralline", "a b.jasp"]), "/home/me"), Some(PathBuf::from("/home/me/a b.jasp")));
        assert_eq!(handed_over_file(&args(&["coralline", "/data/x.jasp"]), "/home/me"), Some(PathBuf::from("/data/x.jasp")));
        assert_eq!(handed_over_file(&args(&["coralline"]), "/home/me"), None);
        assert_eq!(handed_over_file(&args(&["coralline", "--version"]), "/home/me"), None);
        #[cfg(unix)]
        {
            use std::os::unix::ffi::OsStrExt;
            let odd = PathBuf::from(std::ffi::OsStr::from_bytes(b"/tmp/caf\xe9.jasp"));
            let arg = crate::to_hex(&odd).expect("not UTF-8, so hex");
            assert_eq!(arg, "--open-bytes=2f746d702f636166e92e6a617370");
            assert_eq!(handed_over_file(&args(&["coralline", &arg]), "/elsewhere"), Some(odd));
            assert_eq!(crate::to_hex(std::path::Path::new("/tmp/café.jasp")), None);
            assert_eq!(handed_over_file(&args(&["coralline", "--open-bytes=636166e9"]), "/home/me"), Some(PathBuf::from(std::ffi::OsStr::from_bytes(b"/home/me/caf\xe9"))));
            for bad in ["", "2", "zz", "2f7", "+f2f", "2f+f", "-1", " 2f", "2f00", "00"] {
                assert_eq!(crate::from_hex(bad), None, "{bad}");
            }
        }
    }

    #[test]
    fn only_the_apps_own_links_open() {
        assert!(super::allowed_link("https://github.com/onetrickpony1"));
        assert!(super::allowed_link("https://github.com/onetrickpony1/coralline/issues/new?template=feedback.yml&version=0.1.0&system=Linux+%28x86_64%29"));
        assert!(!super::allowed_link("https://github.com/onetrickpony1/other"));
        assert!(!super::allowed_link("https://evil.example/?https://github.com/onetrickpony1"));
        assert!(!super::allowed_link("https://github.com/onetrickpony1/coralline/issues/new?x=\" a\""));
        assert!(!super::allowed_link("file:///etc/passwd"));
    }

    #[test]
    fn the_window_stays_on_the_apps_own_page() {
        let page = |s: &str| super::own_page(&s.parse().unwrap());
        assert!(page("tauri://localhost/index.html"));
        assert!(page("tauri://localhost/"));
        assert!(page("http://tauri.localhost/index.html"));
        assert!(!page("file:///tmp/landed.html"));
        assert!(!page("https://example.com/"));
        assert!(!page("http://tauri.localhost.example.com/"));
        assert!(!page("http://tauri.localhost:8080/"));
        assert!(!page("tauri://localhost:1234/"));
        assert!(!page("http://user@tauri.localhost/"));
        assert!(!page("tauri://example.com/"));
        assert!(!page("data:text/html,hi"));
        assert!(!page("about:blank"));
        assert!(!page("javascript:alert(1)"));
    }

    #[test]
    fn reads_the_nvidia_driver_version() {
        let open = "NVRM version: NVIDIA UNIX Open Kernel Module for x86_64  620.70.06  Release Build  (root@)  Tue";
        assert_eq!(super::nvidia_major(open), Some(620));
        let old = "NVRM version: NVIDIA UNIX x86_64 Kernel Module  535.183.01  Sun May 12 19:39:15 UTC 2024";
        assert_eq!(super::nvidia_major(old), Some(535));
        assert_eq!(super::nvidia_major("garbage"), None);
    }
}
