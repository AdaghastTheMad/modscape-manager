//! Lists popular CurseForge mods whose newest file for a Minecraft version and
//! loader blocks downloads by other apps (CurseForge's `allowModDistribution:
//! false`), for testing the blocked-mods flow in the Prism (mixed) exports.
//!
//!   scripts/find-blocked-cf.sh [mc version] [loader] [how many popular mods to check]
//!   (defaults: 1.21.1 neoforge 300)
//!
//! Uses the CurseForge key saved in the app (macOS may ask whether this tool
//! may read it: that's your call), or CURSEFORGE_API_KEY if set. Only talks to
//! api.curseforge.com, and only reads.

use modscape_manager_lib::resolve::Catalog;
use modscape_manager_lib::sources::{Loader, ModSource, SearchQuery, Sort};
use modscape_manager_lib::{store, AppState};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mc = args.first().cloned().unwrap_or_else(|| "1.21.1".into());
    let loader = match args.get(1).map(|s| s.to_lowercase()).as_deref() {
        Some("fabric") => Loader::Fabric,
        Some("forge") => Loader::Forge,
        Some("quilt") => Loader::Quilt,
        _ => Loader::Neoforge,
    };
    let want: u32 = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(300).clamp(20, 2000);
    let st = AppState::new(store::Db::memory());
    if let Ok(k) = std::env::var("CURSEFORGE_API_KEY") {
        st.curseforge.set_key_for_tools(k);
    }
    tauri::async_runtime::block_on(async {
        let mut hits = vec![];
        let mut offset = 0;
        while offset < want {
            let q: SearchQuery = serde_json::from_value(serde_json::json!({ "gameVersion": mc, "limit": 50, "offset": offset })).expect("query");
            let q = SearchQuery { loader: Some(loader), sort: Sort::Downloads, side: None, ..q };
            match st.curseforge.search(&q).await {
                Ok(p) if !p.hits.is_empty() => hits.extend(p.hits),
                Ok(_) => break,
                Err(e) => {
                    eprintln!("CurseForge search failed: {e} (check the CurseForge key in the app's Settings)");
                    std::process::exit(1);
                }
            }
            offset += 50;
        }
        println!("Checking the newest {mc} {loader:?} file of the {} most-downloaded CurseForge mods…", hits.len());
        // Two signals: the mod's own "allow distribution" setting (from the search),
        // and its newest file coming without a download link (what exports look at).
        let (mut by_mod, mut by_file) = (0, 0);
        for h in &hits {
            let pid = format!("cf:{}", h.id);
            let file = match st.curseforge.versions(&pid, &mc, loader, false).await {
                Ok(vs) => vs.first().map(|v| (v.distribution_blocked, v.version_number.clone())),
                Err(_) => None,
            };
            let file_blocked = file.as_ref().is_some_and(|f| f.0);
            by_mod += h.distribution_blocked as usize;
            by_file += file_blocked as usize;
            if h.distribution_blocked || file_blocked {
                let why = match (h.distribution_blocked, file_blocked) {
                    (true, true) => "mod setting + no download link",
                    (true, false) => "mod setting only (file still has a link!)",
                    _ => "no download link only",
                };
                println!("  {} · {} · {why} · https://www.curseforge.com/minecraft/mc-mods/{}", h.name, file.map(|f| f.1).unwrap_or_default(), h.slug);
            }
        }
        println!("Of {} mods: {by_mod} have distribution turned off on the mod, {by_file} have a newest file without a download link.", hits.len());
        if by_mod != by_file {
            println!("The two counts differ: tell Claude, the app may be reading blocked files wrong.");
        }
    });
}
