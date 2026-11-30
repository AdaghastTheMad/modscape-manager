//! Orphan config cleaner (M18): which entries in a `config/` folder belong to
//! none of the installed mods, and moving the ones you confirm into a trash
//! folder (never deleting them).
//!
//! Matching is deliberately cautious. Config names often differ from mod ids
//! (`sodium-options.json`, `xaero/`, `betterdungeons-neoforge-1_21.toml`), so
//! anything that resembles an installed mod counts as matched, near misses are
//! "unsure" (shown, never pre-ticked), and only names that look like nothing
//! installed are "orphans".

use crate::error::{AppError, AppResult};
use crate::scan::JarMod;
use serde::Serialize;
use std::path::{Path, PathBuf};

/// The trash folder inside `config/` for an instance.
pub const TRASH_DIR: &str = ".modscape-trash";

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Verdict {
    /// Belongs to an installed mod (or the loader).
    Matched,
    /// Resembles an installed mod, but not clearly.
    Unsure,
    /// Looks like no installed mod.
    Orphan,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigEntry {
    /// Name inside `config/` (a file or a folder).
    pub name: String,
    pub is_dir: bool,
    /// Bytes, and number of files for folders.
    pub size: u64,
    pub files: usize,
    pub verdict: Verdict,
    /// The mod it was matched to (or resembles), as "Name (id)".
    pub owner: Option<String>,
    /// Why, in a few words.
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanPlan {
    pub entries: Vec<ConfigEntry>,
    /// Jars read and mod ids found in them (bundled libraries included).
    pub jars: usize,
    pub mod_ids: usize,
    pub notes: Vec<String>,
}

fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_ascii_lowercase()
}

/// Words that say which side or kind of file it is, not whose.
const FILLER: &[&str] = &[
    "client", "common", "server", "startup", "config", "configs", "options", "settings", "mixins", "mixin", "neoforge", "forge", "fabric", "quilt",
    "general", "world", "data", "main", "default", "defaults", "toml", "json", "mod",
];

/// File extensions config files use (stripped before matching).
const EXTS: &[&str] = &["toml", "json", "json5", "jsonc", "cfg", "conf", "properties", "txt", "yml", "yaml", "ini", "snbt", "nbt", "css", "dat", "xml", "hocon", "bak", "old"];

/// Names the loaders and the game write themselves: never offered for removal.
fn loader_owned(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n == "fml.toml"
        || n.starts_with("neoforge-")
        || n.starts_with("forge-")
        || n == "forge.cfg"
        || n.starts_with("fabric_loader")
        || n.starts_with("quilt-loader")
        || n.starts_with("quilt_loader")
        || n == "fabric"
        || n == "jvm.json"
}

fn stem(name: &str, is_dir: bool) -> String {
    let mut s = name.to_string();
    if !is_dir {
        // Strip up to two known extensions ("x.json.bak").
        for _ in 0..2 {
            if let Some((a, ext)) = s.rsplit_once('.') {
                if EXTS.contains(&ext.to_ascii_lowercase().as_str()) && !a.is_empty() {
                    s = a.to_string();
                    continue;
                }
            }
            break;
        }
    }
    s
}

/// "sodium-options" → ["sodium", "options"] (lowercase, alphanumeric words).
fn words(s: &str) -> Vec<String> {
    s.split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()).map(str::to_ascii_lowercase).collect()
}

/// The part of a jar file name before its version: "sodium-fabric-0.6.0+mc1.21.1.jar" → "sodium-fabric".
fn jar_stem(jar: &str) -> String {
    let base = jar.trim_end_matches(".jar");
    let mut out = String::new();
    for w in base.split(|c: char| c == '-' || c == '_' || c == '+' || c == ' ') {
        if w.chars().next().is_some_and(|c| c.is_ascii_digit()) || w.starts_with("mc1") || w.starts_with('v') && w[1..].starts_with(|c: char| c.is_ascii_digit()) {
            break;
        }
        if !out.is_empty() {
            out.push('-');
        }
        out.push_str(w);
    }
    out
}

struct Key {
    label: String,
    /// Initials of the name / id words ("Entity Texture Features" → "etf"), when there are 2+ words.
    initials: Vec<String>,
    /// Normalised author names.
    authors: Vec<String>,
    /// Normalised id, name and jar stem.
    id: String,
    name: String,
    jar: String,
    /// Words of the id, name and jar stem (for near misses).
    words: Vec<String>,
}

fn keys(mods: &[JarMod]) -> Vec<Key> {
    mods.iter()
        .filter(|m| !matches!(m.id.as_str(), "minecraft" | "java" | "neoforge" | "forge" | "fabricloader" | "quilt_loader"))
        .map(|m| {
            let name = m.name.clone().unwrap_or_default();
            let js = jar_stem(&m.jar);
            let mut ws: Vec<String> = words(&m.id).into_iter().chain(words(&name)).chain(words(&js)).filter(|w| w.len() >= 4 && !FILLER.contains(&w.as_str())).collect();
            ws.sort();
            ws.dedup();
            let initial = |ws: Vec<String>| (ws.len() >= 2).then(|| ws.iter().filter_map(|w| w.chars().next()).collect::<String>());
            let name_words: Vec<String> = words(&name).into_iter().filter(|w| !matches!(w.as_str(), "s" | "the" | "of" | "and" | "a")).collect();
            Key {
                initials: [initial(name_words), initial(words(&m.id))].into_iter().flatten().filter(|i| i.len() >= 2).collect(),
                authors: m.authors.iter().map(|a| norm(a)).filter(|a| a.len() >= 4).collect(),
                label: if name.is_empty() { m.id.clone() } else { format!("{name} ({})", m.id) },
                id: norm(&m.id),
                name: norm(&name),
                // A nested library's jar stem is its parent's, so it says nothing about the library.
                jar: if m.nested { String::new() } else { norm(&js) },
                words: ws,
            }
        })
        .collect()
}

/// Decides one `config/` entry.
fn judge(name: &str, is_dir: bool, keys: &[Key]) -> (Verdict, Option<String>, String) {
    if loader_owned(name) {
        return (Verdict::Matched, Some("the mod loader".into()), "written by the mod loader".into());
    }
    let st = stem(name, is_dir);
    let s = norm(&st);
    let ws: Vec<String> = words(&st);
    let first = ws.iter().find(|w| !FILLER.contains(&w.as_str())).cloned().unwrap_or_default();
    // Without the side/filler words: "betterdungeons-neoforge-1_21" → "betterdungeons121" → also try "betterdungeons".
    let core = norm(&ws.iter().filter(|w| !FILLER.contains(&w.as_str()) && !w.chars().all(|c| c.is_ascii_digit())).cloned().collect::<Vec<_>>().join(""));
    let is = |a: &str, b: &str| !a.is_empty() && a == b;
    // 1. Exact: the name is the mod's id, name or jar name (with or without the filler words).
    for k in keys {
        for cand in [&s, &core] {
            if is(cand, &k.id) || is(cand, &k.name) || is(cand, &k.jar) {
                return (Verdict::Matched, Some(k.label.clone()), "same name as the mod".into());
            }
        }
    }
    // 2. Starts with the mod's id or name ("sodium-options" → sodium, "createdeco" keeps "create" content safe).
    for k in keys {
        for key in [&k.id, &k.name] {
            if key.len() >= 3 && (s.starts_with(key.as_str()) || core.starts_with(key.as_str()) || norm(&first) == *key) {
                return (Verdict::Matched, Some(k.label.clone()), "named after the mod".into());
            }
        }
    }
    // 3. The mod's id or name starts with the config's name ("xaero" → xaerominimap).
    for k in keys {
        for key in [&k.id, &k.name, &k.jar] {
            if s.len() >= 4 && key.starts_with(s.as_str()) {
                return (Verdict::Matched, Some(k.label.clone()), "short for the mod's name".into());
            }
        }
    }
    // 3b. A long shared start with the id ("xaerohud" / "xaerominimap"): at least 5 letters and most of the shorter name.
    for k in keys {
        let common = s.chars().zip(k.id.chars()).take_while(|(a, b)| a == b).count();
        if common >= 5 && common * 5 >= s.len().min(k.id.len()) * 3 {
            return (Verdict::Matched, Some(k.label.clone()), "starts like the mod's id".into());
        }
    }
    // 3c. The mod's initials ("etf_warnings" → Entity Texture Features) or its author's name ("serilum" → Collective).
    for k in keys {
        let f = norm(&first);
        if k.initials.iter().any(|i| *i == f) {
            return (Verdict::Matched, Some(k.label.clone()), "the mod's initials".into());
        }
        if k.authors.iter().any(|a| *a == s || *a == f) {
            return (Verdict::Matched, Some(k.label.clone()), "named after the mod's author".into());
        }
    }
    // 4. Near misses: shares a distinctive word with a mod, or too short to tell.
    if s.len() < 3 {
        return (Verdict::Unsure, None, "name too short to tell".into());
    }
    for k in keys {
        if let Some(w) = ws.iter().find(|w| w.len() >= 4 && !FILLER.contains(&w.as_str()) && k.words.iter().any(|kw| kw == *w || kw.starts_with(w.as_str()) || w.starts_with(kw.as_str()))) {
            return (Verdict::Unsure, Some(k.label.clone()), format!("shares \"{w}\" with an installed mod"));
        }
        if k.jar.len() >= 4 && k.jar.contains(s.as_str()) {
            return (Verdict::Unsure, Some(k.label.clone()), "appears in a jar's file name".into());
        }
    }
    (Verdict::Orphan, None, "no installed mod has this name".into())
}

fn dir_stats(p: &Path) -> (u64, usize) {
    let (mut size, mut files) = (0, 0);
    let mut stack = vec![p.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_symlink() {
                continue;
            }
            if ft.is_dir() {
                stack.push(e.path());
            } else if ft.is_file() {
                files += 1;
                size += e.metadata().map(|m| m.len()).unwrap_or(0);
            }
        }
    }
    (size, files)
}

/// Text-ish files inside jars worth searching for a config's name (code and metadata).
fn searchable(entry: &str) -> bool {
    let e = entry.to_ascii_lowercase();
    [".class", ".json", ".json5", ".toml", ".properties", ".txt", ".cfg", ".yml", ".yaml", ".mcmeta"].iter().any(|x| e.ends_with(x))
}

/// For each needle, the first jar whose code or metadata contains it (jar-in-jar too).
/// Mods usually spell their config file name out in their own code.
pub fn mentioned_in(jars: &[(String, Vec<u8>)], needles: &[String]) -> std::collections::HashMap<String, String> {
    use std::io::Read;
    let mut found = std::collections::HashMap::new();
    let finders: Vec<(String, memchr::memmem::Finder)> = needles.iter().filter(|n| n.len() >= 4).map(|n| (n.clone(), memchr::memmem::Finder::new(n.as_bytes()).into_owned())).collect();
    fn walk(bytes: &[u8], jar: &str, depth: u8, finders: &[(String, memchr::memmem::Finder)], found: &mut std::collections::HashMap<String, String>) {
        let Ok(mut z) = zip::ZipArchive::new(std::io::Cursor::new(bytes)) else { return };
        let mut buf = Vec::new();
        for i in 0..z.len() {
            if found.len() == finders.len() {
                return;
            }
            let Ok(mut f) = z.by_index(i) else { continue };
            let Ok(name) = f.name().map(|n| n.to_string()) else { continue };
            let nested = depth < 2 && name.ends_with(".jar");
            if !(nested || searchable(&name)) || f.size() > 64 * 1024 * 1024 {
                continue;
            }
            buf.clear();
            if f.read_to_end(&mut buf).is_err() {
                continue;
            }
            drop(f);
            if nested {
                let inner = buf.clone();
                walk(&inner, jar, depth + 1, finders, found);
                continue;
            }
            for (n, fd) in finders {
                if !found.contains_key(n) && fd.find(&buf).is_some() {
                    found.insert(n.clone(), jar.to_string());
                }
            }
        }
    }
    for (jar, bytes) in jars {
        if found.len() == finders.len() {
            break;
        }
        walk(bytes, jar, 0, &finders, &mut found);
    }
    found
}

/// What's in `config_dir`, judged against `mods` (and, for anything not
/// matched by name, the text inside `jars`). Read-only.
pub fn plan(config_dir: &Path, mods: &[JarMod], jars: &[(String, Vec<u8>)]) -> AppResult<CleanPlan> {
    let rd = std::fs::read_dir(config_dir).map_err(|e| AppError::Invalid(format!("Couldn't read the config folder: {e}")))?;
    let ks = keys(mods);
    let mut entries = Vec::new();
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue; // hidden files, our own trash
        }
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        }
        let is_dir = ft.is_dir();
        let (size, files) = if is_dir { dir_stats(&e.path()) } else { (e.metadata().map(|m| m.len()).unwrap_or(0), 1) };
        let (verdict, owner, reason) = judge(&name, is_dir, &ks);
        entries.push(ConfigEntry { name, is_dir, size, files, verdict, owner, reason });
    }
    entries.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    // Last check before calling anything unused: is its name written inside an installed jar?
    let needles: Vec<String> = entries.iter().filter(|e| e.verdict != Verdict::Matched).flat_map(|e| [e.name.clone(), stem(&e.name, e.is_dir)]).collect();
    let hits = mentioned_in(jars, &needles);
    for e in entries.iter_mut().filter(|e| e.verdict != Verdict::Matched) {
        if let Some(jar) = hits.get(&e.name).or_else(|| hits.get(&stem(&e.name, e.is_dir))) {
            e.verdict = Verdict::Matched;
            e.owner = Some(jar.clone());
            e.reason = "its name is written inside this jar".into();
        }
    }
    let mut notes = Vec::new();
    if mods.is_empty() {
        notes.push("No mods were found in the jars, so every config would look unused. Nothing is suggested for removal.".into());
        for e in entries.iter_mut().filter(|e| e.verdict == Verdict::Orphan) {
            e.verdict = Verdict::Unsure;
        }
    }
    Ok(CleanPlan { entries, jars: jars.len(), mod_ids: ks.len(), notes })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Moved {
    pub moved: Vec<String>,
    /// Where they went.
    pub to: String,
}

/// "2026-11-30T17:05:09Z" → "2026-11-30_17-05-09" (safe in a folder name everywhere).
pub fn stamp(iso: &str) -> String {
    iso.trim_end_matches('Z').split('.').next().unwrap_or(iso).replace('T', "_").replace(':', "-")
}

fn move_path(from: &Path, to: &Path) -> std::io::Result<()> {
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent)?;
    }
    match std::fs::rename(from, to) {
        Ok(()) => Ok(()),
        // Another drive (e.g. the app's data folder vs. an instance elsewhere): copy, then remove.
        Err(_) => {
            copy_all(from, to)?;
            if from.is_dir() { std::fs::remove_dir_all(from) } else { std::fs::remove_file(from) }
        }
    }
}

fn copy_all(from: &Path, to: &Path) -> std::io::Result<()> {
    if from.is_dir() {
        std::fs::create_dir_all(to)?;
        for e in std::fs::read_dir(from)? {
            let e = e?;
            if e.file_type()?.is_symlink() {
                continue;
            }
            copy_all(&e.path(), &to.join(e.file_name()))?;
        }
        Ok(())
    } else {
        std::fs::copy(from, to).map(|_| ())
    }
}

/// Moves `names` (entries directly inside `config_dir`) into `trash`,
/// keeping their names. Refuses anything that isn't a plain entry of the folder.
pub fn move_to_trash(config_dir: &Path, names: &[String], trash: &Path) -> AppResult<Moved> {
    let mut moved = Vec::new();
    for n in names {
        let bad = n.is_empty() || n.starts_with('.') || n.contains('/') || n.contains('\\') || n == ".." || Path::new(n).components().count() != 1;
        if bad {
            return Err(AppError::Invalid(format!("\"{n}\" isn't an entry of the config folder.")));
        }
        let from = config_dir.join(n);
        let meta = std::fs::symlink_metadata(&from).map_err(|_| AppError::Invalid(format!("\"{n}\" is no longer in the config folder.")))?;
        if meta.file_type().is_symlink() {
            return Err(AppError::Invalid(format!("\"{n}\" is a link; it's left alone.")));
        }
        let to: PathBuf = trash.join(n);
        if to.exists() {
            return Err(AppError::Invalid(format!("\"{n}\" is already in that trash folder.")));
        }
        move_path(&from, &to).map_err(|e| AppError::Storage(format!("Couldn't move \"{n}\": {e}")))?;
        moved.push(n.clone());
    }
    Ok(Moved { moved, to: trash.display().to_string() })
}

/// Deletes `names` (plain entries of `config_dir`) outright. Only for a fresh
/// copy (the cleaned template saved as a new one), where the original keeps them.
pub fn remove_entries(config_dir: &Path, names: &[String]) -> AppResult<Vec<String>> {
    let mut out = Vec::new();
    for n in names {
        if n.is_empty() || n.starts_with('.') || n.contains('/') || n.contains('\\') || Path::new(n).components().count() != 1 {
            return Err(AppError::Invalid(format!("\"{n}\" isn't an entry of the config folder.")));
        }
        let p = config_dir.join(n);
        let meta = std::fs::symlink_metadata(&p).map_err(|_| AppError::Invalid(format!("\"{n}\" is no longer in the config folder.")))?;
        let r = if meta.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) };
        r.map_err(|e| AppError::Storage(format!("Couldn't remove \"{n}\": {e}")))?;
        out.push(n.clone());
    }
    Ok(out)
}

/// The game folder of a Prism instance (or the folder itself), with `mods/` and `config/`.
pub fn game_dir(dir: &Path) -> Option<PathBuf> {
    ["minecraft", ".minecraft", ""].iter().map(|s| dir.join(s)).find(|p| p.join("mods").is_dir())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn m(id: &str, name: &str, jar: &str) -> JarMod {
        JarMod { id: id.into(), name: Some(name.into()), jar: jar.into(), nested: false, authors: vec![] }
    }

    fn mods() -> Vec<JarMod> {
        vec![
            m("sodium", "Sodium", "sodium-fabric-0.6.0+mc1.21.1.jar"),
            m("xaerominimap", "Xaero's Minimap", "Xaeros_Minimap_25.0_NeoForge_1.21.jar"),
            m("betterdungeons", "YUNG's Better Dungeons", "YungsBetterDungeons-1.21.1-NeoForge-5.1.4.jar"),
            m("create", "Create", "create-1.21.1-6.0.4.jar"),
            m("jei", "Just Enough Items", "jei-1.21.1-neoforge-19.21.0.247.jar"),
            m("entity_texture_features", "Entity Texture Features", "entity_texture_features_1.21-neoforge-6.2.9.jar"),
            JarMod { id: "cristellib".into(), name: Some("Cristel Lib".into()), jar: "t_and_t-neoforge.jar".into(), nested: true, authors: vec![] },
            JarMod { id: "collective".into(), name: Some("Collective".into()), jar: "collective-1.21.1-8.3.jar".into(), nested: false, authors: vec!["Serilum".into()] },
            m("ambientsounds", "AmbientSounds", "AmbientSounds_NEOFORGE_v6.3.11_mc1.21.1.jar"),
        ]
    }

    fn verdict(name: &str, dir: bool) -> Verdict {
        judge(name, dir, &keys(&mods())).0
    }

    #[test]
    fn real_config_names_match_their_mods() {
        for (n, dir) in [
            ("sodium-options.json", false),
            ("sodium-mixins.properties", false),
            ("xaero", true),                        // short for xaerominimap
            ("betterdungeons-neoforge-1_21.toml", false),
            ("create-client.toml", false),
            ("jei", true),
            ("jei-client.ini", false),
            ("entity_texture_features.json", false),
            ("cristellib", true),                   // a bundled library
            ("ambientsounds", true),
            ("fml.toml", false),                    // the loader's own
            ("neoforge-client.toml", false),
            ("etf_warnings.json", false),           // Entity Texture Features' initials
            ("serilum", true),                      // the author of Collective
            ("xaerohud.txt", false),                // starts like xaerominimap
        ] {
            assert_eq!(verdict(n, dir), Verdict::Matched, "{n}");
        }
    }

    #[test]
    fn leftovers_are_orphans_and_near_misses_unsure() {
        for n in ["cobblemon", "DistantHorizons.toml", "controlify.json", "e4mc"] {
            assert_eq!(verdict(n, !n.contains('.')), Verdict::Orphan, "{n}");
        }
        // Shares a distinctive word with an installed mod (Better Dungeons), but isn't it.
        assert_eq!(verdict("betterfortresses-neoforge-1_21.toml", false), Verdict::Unsure);
        assert_eq!(verdict("ab", true), Verdict::Unsure, "too short to tell");
    }

    #[test]
    fn a_name_written_inside_a_jar_counts_as_used() {
        use std::io::Write;
        let mut buf = std::io::Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buf);
            z.start_file("com/example/Water.class", zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(b"\xca\xfe\xba\xbe...waterconfig.toml...").unwrap();
            z.finish().unwrap();
        }
        let jars = vec![("somemod-1.0.jar".to_string(), buf.into_inner())];
        let root = std::env::temp_dir().join(format!("mm-clean-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(root.join("config")).unwrap();
        std::fs::write(root.join("config/waterconfig.toml"), "x").unwrap();
        std::fs::write(root.join("config/cobblemon.json"), "x").unwrap();
        let p = plan(&root.join("config"), &mods(), &jars).unwrap();
        let v: std::collections::HashMap<&str, (Verdict, Option<String>)> = p.entries.iter().map(|e| (e.name.as_str(), (e.verdict, e.owner.clone()))).collect();
        assert_eq!(v["waterconfig.toml"], (Verdict::Matched, Some("somemod-1.0.jar".into())));
        assert_eq!(v["cobblemon.json"].0, Verdict::Orphan);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn jar_stems_drop_versions() {
        assert_eq!(jar_stem("sodium-fabric-0.6.0+mc1.21.1.jar"), "sodium-fabric");
        assert_eq!(jar_stem("AmbientSounds_NEOFORGE_v6.3.11_mc1.21.1.jar"), "AmbientSounds-NEOFORGE");
        assert_eq!(stamp("2026-11-30T17:05:09Z"), "2026-11-30_17-05-09");
    }

    #[test]
    fn moving_keeps_names_and_refuses_paths() {
        let root = std::env::temp_dir().join(format!("mm-clean-{}", uuid::Uuid::new_v4()));
        let cfg = root.join("config");
        std::fs::create_dir_all(cfg.join("cobblemon/sub")).unwrap();
        std::fs::write(cfg.join("cobblemon/sub/a.json"), "{}").unwrap();
        std::fs::write(cfg.join("old.toml"), "x").unwrap();
        std::fs::write(cfg.join("keep.toml"), "x").unwrap();
        let trash = cfg.join(TRASH_DIR).join("2026-11-30_17-05-09");
        let r = move_to_trash(&cfg, &["cobblemon".into(), "old.toml".into()], &trash).unwrap();
        assert_eq!(r.moved, vec!["cobblemon", "old.toml"]);
        assert!(trash.join("cobblemon/sub/a.json").is_file() && trash.join("old.toml").is_file());
        assert!(!cfg.join("cobblemon").exists() && cfg.join("keep.toml").is_file());
        for bad in ["../keep.toml", "sub/a.json", ".modscape-trash", ""] {
            assert!(move_to_trash(&cfg, &[bad.into()], &trash).is_err(), "{bad}");
        }
        // The trash itself never shows up in a plan.
        let p = plan(&cfg, &mods(), &[]).unwrap();
        assert_eq!(p.entries.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), vec!["keep.toml"]);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn no_mods_means_nothing_is_suggested() {
        let root = std::env::temp_dir().join(format!("mm-clean-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(root.join("config/whatever")).unwrap();
        let p = plan(&root.join("config"), &[], &[]).unwrap();
        assert!(p.entries.iter().all(|e| e.verdict != Verdict::Orphan));
        std::fs::remove_dir_all(&root).unwrap();
    }
}
