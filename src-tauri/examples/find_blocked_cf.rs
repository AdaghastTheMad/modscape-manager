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
        let mut found = 0;
        for h in &hits {
            let pid = format!("cf:{}", h.id);
            let Ok(vs) = st.curseforge.versions(&pid, &mc, loader, false).await else { continue };
            let Some(v) = vs.first() else { continue };
            if v.distribution_blocked {
                found += 1;
                println!("  {} · {} · https://www.curseforge.com/minecraft/mc-mods/{}", h.name, v.version_number, h.slug);
            }
        }
        println!("{found} of {} block downloads by other apps.", hits.len());
    });
}
