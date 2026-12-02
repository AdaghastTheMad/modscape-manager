//! Modscape Manager core. Every network call, all storage and all secrets live
//! here; the webview only talks to these typed commands.

pub mod configclean;
pub mod error;
pub mod export;
pub mod jars;
pub mod fetch;
pub mod import;
pub mod keychain;
pub mod loaders;
pub mod model;
pub mod payload;
pub mod port;
pub mod resolve;
pub mod scan;
pub mod sources;
pub mod store;
pub mod templates;

use base64::Engine;
use error::{AppError, AppResult};
use fetch::Fetcher;
use model::Pack;
use sources::{curseforge::CurseForge, modrinth, modrinth::Modrinth, Loader, ModSource, SearchPage, SearchQuery, Source};
use std::sync::Arc;
use store::Db;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

/// Generic, identifiable User-Agent (Modrinth asks for one). No personal
/// contact details: add the public project URL here once one exists,
/// e.g. "modscape-manager/0.1.0 (+https://github.com/…)".
pub const USER_AGENT: &str = concat!("modscape-manager/", env!("CARGO_PKG_VERSION"));

pub struct AppState {
    pub db: Arc<Db>,
    pub fetcher: Arc<Fetcher>,
    pub modrinth: Modrinth,
    pub curseforge: CurseForge,
    pub templates: templates::Library,
    /// Live Scan's jar cache (by sha1), in the app data dir.
    pub scan_cache: scan::Cache,
}

/// Catalog plus the hash lookups importers need.
pub struct Live<'a>(resolve::Multi<'a>, &'a AppState);

#[async_trait::async_trait]
impl resolve::Catalog for Live<'_> {
    async fn versions(&self, p: &str, mc: &str, l: Loader, force: bool) -> AppResult<Vec<resolve::Version>> {
        self.0.versions(p, mc, l, force).await
    }
    async fn version(&self, id: &str, force: bool) -> AppResult<Option<resolve::Version>> {
        self.0.version(id, force).await
    }
    async fn versions_of(&self, p: &str, mc: &str, l: Loader, kind: model::EntryKind, force: bool) -> AppResult<Vec<resolve::Version>> {
        self.0.versions_of(p, mc, l, kind, force).await
    }
    async fn projects(&self, ids: &[String], force: bool) -> AppResult<Vec<resolve::ProjectInfo>> {
        self.0.projects(ids, force).await
    }
}

#[async_trait::async_trait]
impl import::Lookup for Live<'_> {
    async fn modrinth_by_sha1(&self, hashes: &[String]) -> AppResult<std::collections::HashMap<String, resolve::Version>> {
        self.1.modrinth.versions_by_sha1(hashes, false).await
    }
    async fn curseforge_by_fingerprint(&self, fps: &[u32]) -> AppResult<std::collections::HashMap<u32, resolve::Version>> {
        self.1.curseforge.by_fingerprints(fps).await
    }
}

impl AppState {
    pub fn live(&self) -> Live<'_> {
        Live(self.catalog(), self)
    }

    /// Both sites behind one catalog for the resolver.
    pub fn catalog(&self) -> resolve::Multi<'_> {
        resolve::Multi { modrinth: &self.modrinth, curseforge: &self.curseforge }
    }

    pub fn new(db: Db) -> Self {
        let http = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .timeout(std::time::Duration::from_secs(20))
            .connect_timeout(std::time::Duration::from_secs(10))
            .https_only(true)
            .build()
            .expect("HTTP client");
        let db = Arc::new(db);
        let fetcher = Arc::new(Fetcher::new(http, db.clone()));
        let templates = templates::Library::new(std::env::temp_dir().join(format!("modscape-manager-templates-{}", uuid::Uuid::new_v4())));
        let scan_cache = scan::Cache { dir: std::env::temp_dir().join(format!("modscape-manager-scan-{}", uuid::Uuid::new_v4())) };
        Self { modrinth: Modrinth::new(fetcher.clone()), curseforge: CurseForge::new(fetcher.clone()), db, fetcher, templates, scan_cache }
    }

    /// Keeps Live Scan's jars in `dir`.
    pub fn with_scan_cache(mut self, dir: std::path::PathBuf) -> Self {
        self.scan_cache = scan::Cache { dir };
        self
    }

    /// Keeps override templates in `root` (the app data dir's `templates/`).
    pub fn with_templates(mut self, root: std::path::PathBuf) -> Self {
        self.templates = templates::Library::new(root);
        self
    }

    /// Export pre-flight including override templates.
    pub async fn export_plan(&self, pack: &Pack, format: export::Format) -> export::ExportPlan {
        self.export_plan_with(pack, format, export::ExportOptions::default()).await
    }

    pub async fn export_plan_with(&self, pack: &Pack, format: export::Format, opts: export::ExportOptions) -> export::ExportPlan {
        let mut plan = export::plan_export_with(pack, &self.catalog(), format, opts).await;
        export::add_overrides(&mut plan, pack, &self.templates, &store::now_iso());
        if format.downloads_jars() && pack.entries.values().any(|e| e.mod_ref.preferred == Source::Curseforge) && self.curseforge.cdn_key().await.is_none() {
            plan.problems.insert(0, export::Problem {
                severity: resolve::Severity::Error,
                message: "Add a CurseForge API key in Settings to include CurseForge files.".into(),
                fixes: vec![],
                fix_label: None,
            });
            plan.can_export = false;
        }
        if opts.server {
            if let Ok(all) = self.templates.export_files(pack) {
                let dropped: Vec<String> = all.into_iter().map(|(p, _)| p).filter(|p| templates::is_client_only_file(p)).collect();
                if !dropped.is_empty() {
                    plan.overrides = plan.overrides.saturating_sub(dropped.len());
                    plan.problems.push(export::Problem {
                        severity: resolve::Severity::Info,
                        message: format!("Left out {} client-only override file{}: {}.", dropped.len(), if dropped.len() == 1 { "" } else { "s" }, dropped.join(", ")),
                        fixes: vec![],
                        fix_label: None,
                    });
                }
            }
        }
        plan
    }

    pub fn source(&self, s: Source) -> &dyn ModSource {
        match s {
            Source::Modrinth => &self.modrinth,
            Source::Curseforge => &self.curseforge,
        }
    }
}

type St<'a> = tauri::State<'a, AppState>;

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| AppError::Invalid(e.to_string()))
}

// ---------------- app / keychain ----------------
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: &'static str,
    user_agent: &'static str,
    os: &'static str,
    allowed_hosts: &'static [&'static str],
}

#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo { version: env!("CARGO_PKG_VERSION"), user_agent: USER_AGENT, os: std::env::consts::OS, allowed_hosts: fetch::ALLOWED_HOSTS }
}

#[tauri::command]
async fn key_status() -> AppResult<keychain::KeyStatus> {
    blocking(keychain::status).await
}

#[tauri::command]
async fn save_curseforge_key(state: St<'_>, key: String) -> AppResult<keychain::KeyStatus> {
    let key = keychain::validate(&key)?;
    blocking(move || keychain::set_key(&key)).await??;
    state.curseforge.forget_key();
    blocking(keychain::status).await
}

#[tauri::command]
async fn clear_curseforge_key(state: St<'_>) -> AppResult<keychain::KeyStatus> {
    blocking(keychain::clear_key).await??;
    state.curseforge.forget_key();
    blocking(keychain::status).await
}

// ---------------- catalogue ----------------
#[tauri::command]
async fn search(state: St<'_>, source: Source, query: SearchQuery) -> AppResult<SearchPage> {
    state.source(source).search(&query).await
}

#[tauri::command]
async fn project_details(state: St<'_>, source: Source, id: String, force: Option<bool>) -> AppResult<modrinth::ProjectDetails> {
    match source {
        Source::Modrinth => state.modrinth.project(&id, force.unwrap_or(false)).await,
        Source::Curseforge => {
            let n: u64 = id.trim_start_matches(sources::curseforge::PREFIX).parse().map_err(|_| AppError::Invalid("Not a CurseForge id.".into()))?;
            state.curseforge.project(n, force.unwrap_or(false)).await
        }
    }
}

#[tauri::command]
async fn categories(state: St<'_>, force: Option<bool>, kind: Option<model::EntryKind>) -> AppResult<Vec<modrinth::Category>> {
    state.modrinth.categories_for(kind.unwrap_or_default(), force.unwrap_or(false)).await
}

#[tauri::command]
async fn game_versions(state: St<'_>, force: Option<bool>) -> AppResult<Vec<modrinth::GameVersion>> {
    state.modrinth.game_versions(force.unwrap_or(false)).await
}

#[tauri::command]
async fn loader_versions(state: St<'_>, loader: Loader, mc_version: String, force: Option<bool>) -> AppResult<loaders::LoaderVersions> {
    loaders::loader_versions(&state.fetcher, loader, &mc_version, force.unwrap_or(false)).await
}

#[tauri::command]
async fn icon(state: St<'_>, url: String) -> AppResult<String> {
    state.fetcher.icon_data_url(&url).await
}

/// Searches the chosen sites at once and merges the results.
pub async fn search_all_impl(
    st: &AppState,
    query: SearchQuery,
    sources: Vec<Source>,
    prefer: Source,
    mr_offset: u32,
    cf_offset: u32,
) -> AppResult<sources::merge::MergedPage> {
    use sources::merge::{merge, MergedPage, PerSource};
    let want_mr = sources.contains(&Source::Modrinth);
    let want_cf = sources.contains(&Source::Curseforge);
    let mut mq = query.clone();
    mq.offset = mr_offset;
    let mut cq = query.clone();
    cq.offset = cf_offset;
    let (mr, cf) = futures::join!(
        async { if want_mr { Some(st.modrinth.search(&mq).await) } else { None } },
        async { if want_cf { Some(st.curseforge.search_with_notes(&cq).await) } else { None } },
    );
    let mut notes = Vec::new();
    let mr = match mr {
        Some(Ok(p)) => Some(p),
        Some(Err(e)) if !want_cf => return Err(e),
        Some(Err(e)) => {
            notes.push(format!("Modrinth: {e}"));
            None
        }
        None => None,
    };
    let cf = match cf {
        Some(Ok((p, n))) => {
            notes.extend(n);
            Some(p)
        }
        Some(Err(AppError::NoCurseForgeKey)) => {
            notes.push("Add a CurseForge API key in Settings to search CurseForge too.".into());
            None
        }
        Some(Err(e)) if mr.is_none() => return Err(e),
        Some(Err(e)) => {
            notes.push(format!("CurseForge: {e}"));
            None
        }
        None => None,
    };
    let stale = [&mr, &cf].iter().any(|p| p.as_ref().and_then(|p| p.freshness.as_ref()).is_some_and(|f| f.stale));
    let next_of = |p: &Option<SearchPage>, off: u32, cap: u64| {
        p.as_ref().and_then(|p| {
            let n = off as u64 + p.hits.len() as u64;
            (!p.hits.is_empty() && n < p.total.min(cap)).then_some(n as u32)
        })
    };
    let hits = merge(mr.as_ref(), cf.as_ref(), query.sort, prefer);
    Ok(MergedPage {
        totals: PerSource { modrinth: mr.as_ref().map(|p| p.total), curseforge: cf.as_ref().map(|p| p.total) },
        next: PerSource { modrinth: next_of(&mr, mr_offset, u64::MAX), curseforge: next_of(&cf, cf_offset, 10_000) },
        hits,
        notes,
        stale,
    })
}

#[tauri::command]
async fn search_all(
    state: St<'_>,
    query: SearchQuery,
    sources: Vec<Source>,
    prefer: Source,
    mr_offset: u32,
    cf_offset: u32,
) -> AppResult<sources::merge::MergedPage> {
    search_all_impl(&state, query, sources, prefer, mr_offset, cf_offset).await
}

#[tauri::command]
async fn find_matches(state: St<'_>, pack: Pack, key: String) -> AppResult<Vec<sources::matching::Candidate>> {
    let e = pack.entries.get(&key).ok_or_else(|| AppError::Invalid("That mod isn't in the pack.".into()))?;
    let manual = state.db.manual_links().unwrap_or_default();
    sources::matching::find_counterparts_with(&state.modrinth, &state.curseforge, e, &pack.mc_version, pack.loader, &manual).await
}

/// Remembers that these two projects are the same (offered first, pre-ticked, from now on).
#[tauri::command]
fn remember_link(state: St<'_>, modrinth_id: String, curseforge_id: u64) -> AppResult<()> {
    state.db.remember_link(&modrinth_id, curseforge_id)
}

#[tauri::command]
fn forget_link(state: St<'_>, modrinth_id: String, curseforge_id: u64) -> AppResult<()> {
    state.db.forget_link(&modrinth_id, curseforge_id)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryMatches {
    key: String,
    candidates: Vec<sources::matching::Candidate>,
}

/// Looks for the other site's copy of every mod that's only linked on one site.
pub async fn match_all_impl(st: &AppState, pack: &Pack) -> AppResult<Vec<EntryMatches>> {
    use futures::stream::{self, StreamExt};
    let todo: Vec<(String, model::PackEntry)> = pack
        .entries
        .iter()
        .filter(|(_, e)| e.mod_ref.modrinth_id.is_some() != e.mod_ref.curseforge_id.is_some())
        .map(|(k, e)| (k.clone(), e.clone()))
        .collect();
    if todo.iter().any(|(_, e)| e.mod_ref.curseforge_id.is_none()) {
        // Surface a missing key once instead of failing every lookup.
        st.curseforge.ensure_key().await?;
    }
    let (mc, loader) = (pack.mc_version.clone(), pack.loader);
    let (mr, cf) = (&st.modrinth, &st.curseforge);
    let manual = st.db.manual_links().unwrap_or_default();
    let manual = &manual;
    let futs = todo.into_iter().map(|(key, e)| {
        let mc = mc.clone();
        Box::pin(async move {
            let candidates = sources::matching::find_counterparts_with(mr, cf, &e, &mc, loader, manual).await.unwrap_or_default();
            EntryMatches { key, candidates }
        }) as std::pin::Pin<Box<dyn std::future::Future<Output = EntryMatches> + Send + '_>>
    });
    let results: Vec<EntryMatches> = stream::iter(futs).buffer_unordered(4).collect().await;
    Ok(results.into_iter().filter(|m| !m.candidates.is_empty()).collect())
}

#[tauri::command]
async fn match_all(state: St<'_>, pack: Pack) -> AppResult<Vec<EntryMatches>> {
    match_all_impl(&state, &pack).await
}

// ---------------- resolver ----------------
#[tauri::command]
async fn analyze_pack(state: St<'_>, pack: Pack, force: Option<bool>) -> AppResult<resolve::Analysis> {
    Ok(resolve::analyze(&pack, &state.catalog(), force.unwrap_or(false), store::now_secs()).await)
}

#[tauri::command]
async fn plan_add(
    state: St<'_>,
    pack: Pack,
    project_id: String,
    pin_version: Option<String>,
    for_key: Option<String>,
    alt_id: Option<String>,
    added_at: String,
    kind: Option<model::EntryKind>,
    force_pin: Option<bool>,
) -> AppResult<resolve::AddPlan> {
    let kind = kind.unwrap_or_default();
    resolve::plan_add_kind(&pack, &project_id, kind, pin_version.as_deref(), force_pin.unwrap_or(false), for_key.as_deref(), alt_id.as_deref(), &state.catalog(), false, &added_at, || uuid::Uuid::new_v4().to_string()).await
}

#[tauri::command]
fn plan_removal(pack: Pack, keys: Vec<String>) -> Vec<String> {
    model::plan_removal(&pack, &keys)
}

#[tauri::command]
async fn entry_versions(state: St<'_>, project_id: String, mc_version: String, loader: Loader, kind: Option<model::EntryKind>) -> AppResult<Vec<resolve::FileInfo>> {
    use resolve::Catalog;
    let kind = kind.unwrap_or_default();
    let vs = state.catalog().versions_of(&project_id, &mc_version, loader, kind, false).await?;
    Ok(resolve::compatible_files_kind(&vs, &mc_version, loader, kind))
}

/// Every file of a project (any version/loader), newest first, for pinning a payload candidate.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnyVersion {
    version_id: String,
    version_number: String,
    version_type: String,
    game_versions: Vec<String>,
    loaders: Vec<String>,
    date: String,
}

pub async fn all_versions_impl(st: &AppState, project_id: &str) -> AppResult<Vec<AnyVersion>> {
    use resolve::Catalog;
    let mut vs = st.catalog().all_versions(project_id, false).await?;
    vs.sort_by(|a, b| b.date_published.cmp(&a.date_published));
    Ok(vs
        .into_iter()
        .map(|v| AnyVersion { version_id: v.id, version_number: v.version_number, version_type: v.version_type, game_versions: v.game_versions, loaders: v.loaders, date: v.date_published })
        .collect())
}

#[tauri::command]
async fn all_versions(state: St<'_>, project_id: String) -> AppResult<Vec<AnyVersion>> {
    all_versions_impl(&state, &project_id).await
}

// ---------------- payloads ----------------
fn payload_map(st: &AppState) -> AppResult<std::collections::HashMap<String, payload::Payload>> {
    Ok(st.db.all_payloads()?.into_iter().map(|p| (p.id.clone(), p)).collect())
}

#[tauri::command]
fn list_payloads(state: St<'_>) -> AppResult<Vec<payload::Payload>> {
    state.db.all_payloads()
}

#[derive(serde::Serialize)]
pub struct SavedPayload {
    payload: payload::Payload,
    notes: Vec<String>,
}

pub fn save_payload_impl(st: &AppState, mut p: payload::Payload) -> AppResult<SavedPayload> {
    let prev = st.db.get_payload(&p.id)?;
    let notes = payload::prepare_for_save(&mut p, prev.as_ref(), &store::now_iso())?;
    // Nesting must not form a loop through other payloads.
    let mut all = payload_map(st)?;
    all.insert(p.id.clone(), p.clone());
    let mut loop_notes = Vec::new();
    payload::flatten(&p, &all, &mut loop_notes);
    if loop_notes.iter().any(|n| n.contains("loop")) {
        return Err(AppError::Invalid("Those nested payloads would include each other in a loop.".into()));
    }
    st.db.put_payload(&p)?;
    Ok(SavedPayload { payload: p, notes })
}

#[tauri::command]
fn save_payload(state: St<'_>, payload: payload::Payload) -> AppResult<SavedPayload> {
    save_payload_impl(&state, payload)
}

#[tauri::command]
fn delete_payload(state: St<'_>, id: String) -> AppResult<()> {
    state.db.delete_payload(&id)
}

#[tauri::command]
fn restore_starter_payloads(state: St<'_>) -> AppResult<usize> {
    payload::seed_starters(&state.db, &store::now_iso(), true)
}

pub async fn plan_payload_impl(st: &AppState, pack: &Pack, payload_id: &str, choices: std::collections::HashMap<String, String>) -> AppResult<payload::PayloadPlan> {
    let all = payload_map(st)?;
    let p = all.get(payload_id).ok_or_else(|| AppError::Invalid("That payload no longer exists.".into()))?;
    Ok(payload::plan(pack, p, &all, &choices, &st.catalog()).await)
}

#[tauri::command]
async fn plan_payload(state: St<'_>, pack: Pack, payload_id: String, choices: Option<std::collections::HashMap<String, String>>) -> AppResult<payload::PayloadPlan> {
    plan_payload_impl(&state, &pack, &payload_id, choices.unwrap_or_default()).await
}

#[tauri::command]
fn payload_from_entries(state: St<'_>, pack: Pack, keys: Vec<String>, name: String) -> AppResult<SavedPayload> {
    let p = payload::from_entries(&pack, &keys, &name, &store::now_iso())?;
    save_payload_impl(&state, p)
}

#[tauri::command]
fn payload_updates(state: St<'_>, pack: Pack) -> AppResult<Vec<payload::UpdateNotice>> {
    Ok(payload::updates_for(&pack, &payload_map(&state)?))
}

#[tauri::command]
async fn export_payload(app: tauri::AppHandle, state: St<'_>, id: String) -> AppResult<Option<String>> {
    let p = state.db.get_payload(&id)?.ok_or_else(|| AppError::Invalid("That payload no longer exists.".into()))?;
    let json = payload::to_file_json(&p)?;
    let picked = app.dialog().file().set_title("Export payload").add_filter("Modscape Manager payload", &["json"]).set_file_name(format!("{}.payload.json", safe_file_name(&p.name))).blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    std::fs::write(&path, json).map_err(|e| AppError::Storage(format!("Couldn't write the file: {e}")))?;
    Ok(Some(path.display().to_string()))
}

pub fn import_payload_text(st: &AppState, text: &str) -> AppResult<SavedPayload> {
    let mut p = payload::parse_file(text)?;
    p.starter = false;
    let mut notes = vec![];
    if st.db.get_payload(&p.id)?.is_some() {
        p.id = uuid::Uuid::new_v4().to_string();
        p.name = format!("{} (imported)", p.name);
        notes.push("A payload with the same id already exists, so this was imported as a copy.".into());
    }
    let mut saved = save_payload_impl(st, p)?;
    saved.notes.splice(0..0, notes);
    Ok(saved)
}

#[tauri::command]
async fn import_payload(app: tauri::AppHandle, state: St<'_>) -> AppResult<Option<SavedPayload>> {
    let picked = app.dialog().file().set_title("Import payload").add_filter("Modscape Manager payload", &["json"]).blocking_pick_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    let text = std::fs::read_to_string(&path).map_err(|e| AppError::Storage(format!("Couldn't read the file: {e}")))?;
    import_payload_text(&state, &text).map(Some)
}

// ---------------- orphan config cleaner ----------------
/// A path for display: under your home folder as `~/…` (no account name).
pub fn shown_path(p: &std::path::Path) -> String {
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"));
    home.and_then(|h| p.strip_prefix(h).ok().map(|r| format!("~{}{}", std::path::MAIN_SEPARATOR, r.display()))).unwrap_or_else(|| p.display().to_string())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanView {
    #[serde(flatten)]
    plan: configclean::CleanPlan,
    /// The instance folder (pass it back to clean); `shownInstance` is for display.
    instance: String,
    shown_instance: String,
    /// The config folder being cleaned, for display.
    shown_config: String,
    /// Cleaning a template's config folder instead of the instance's.
    template: Option<String>,
    /// Where removed entries will go, for display (before the date folder).
    shown_trash: String,
}

fn clean_dirs(st: &AppState, instance: &std::path::Path, template: Option<&str>) -> AppResult<(std::path::PathBuf, std::path::PathBuf, std::path::PathBuf)> {
    let game = configclean::game_dir(instance).ok_or_else(|| AppError::Invalid("No mods folder there. Pick a Prism instance folder.".into()))?;
    let config = match template {
        Some(id) => st.templates.files_dir(id)?.join("config"),
        None => game.join("config"),
    };
    if !config.is_dir() {
        return Err(AppError::Invalid(match template {
            Some(_) => "That template has no config folder.".into(),
            None => "That instance has no config folder yet (it's made the first time the game starts).".into(),
        }));
    }
    let trash = match template {
        Some(id) => st.templates.trash_dir().join(format!("{id}-configs")),
        None => config.join(configclean::TRASH_DIR),
    };
    Ok((game, config, trash))
}

/// Reads the instance's mod jars (nothing is changed) and judges every entry
/// of the config folder (the instance's, or a template's).
pub fn config_clean_plan_impl(st: &AppState, instance: &std::path::Path, template: Option<&str>) -> AppResult<CleanView> {
    let (game, config, trash) = clean_dirs(st, instance, template)?;
    let jars = scan::read_folder(&game.join("mods"))?;
    let mods = scan::mods_in(&jars);
    let mut plan = configclean::plan(&config, &mods, &jars)?;
    if jars.is_empty() {
        plan.notes.push("That instance's mods folder has no jars.".into());
    }
    Ok(CleanView {
        plan,
        instance: instance.display().to_string(),
        shown_instance: shown_path(instance),
        shown_config: shown_path(&config),
        template: template.map(|t| st.templates.scan(t, &store::now_iso()).map(|v| v.name).unwrap_or_else(|_| t.to_string())),
        shown_trash: shown_path(&trash),
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanDone {
    moved: Vec<String>,
    /// The dated folder they're in, for display.
    shown_to: String,
}

/// `stamp` is the folder name for this batch, in your local time ("2026-11-30_13-20-18", from the UI); UTC otherwise.
pub fn config_clean_trash_impl(st: &AppState, instance: &std::path::Path, template: Option<&str>, names: &[String], stamp: Option<&str>) -> AppResult<CleanDone> {
    let (_, config, trash) = clean_dirs(st, instance, template)?;
    let stamp = stamp.filter(|s| !s.is_empty() && s.len() <= 32 && s.chars().all(|c| c.is_ascii_digit() || c == '-' || c == '_')).map(String::from).unwrap_or_else(|| configclean::stamp(&store::now_iso()));
    let dest = trash.join(stamp);
    let r = configclean::move_to_trash(&config, names, &dest)?;
    if let Some(t) = template {
        st.templates.scan(t, &store::now_iso())?; // re-hash: the template's version goes up
    }
    Ok(CleanDone { moved: r.moved, shown_to: shown_path(&dest) })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanSaved {
    /// The new template (the original is left as it was).
    template: templates::TemplateView,
    removed: Vec<String>,
}

/// Saves the cleaned template as a new one: a copy of `template` named `name`,
/// without `names` in its config folder. The original isn't touched.
pub fn config_clean_save_as_impl(st: &AppState, instance: &std::path::Path, template: &str, names: &[String], name: &str) -> AppResult<CleanSaved> {
    clean_dirs(st, instance, Some(template))?; // same checks as cleaning in place
    let now = store::now_iso();
    let copy = st.templates.duplicate(template, &now)?;
    let original = st.templates.scan(template, &now)?;
    let fallback = format!("{} (cleaned)", original.name);
    let name = if name.trim().is_empty() { fallback.as_str() } else { name };
    let done = (|| {
        let removed = configclean::remove_entries(&st.templates.files_dir(&copy.id)?.join("config"), names)?;
        let t = st.templates.set_meta(&copy.id, name, &original.description, &now)?;
        Ok(CleanSaved { template: t, removed })
    })();
    if done.is_err() {
        let _ = st.templates.delete(&copy.id); // don't leave a half-made copy behind
    }
    done
}

#[tauri::command]
async fn config_clean_save_as(state: St<'_>, instance: String, template: String, names: Vec<String>, name: String) -> AppResult<CleanSaved> {
    config_clean_save_as_impl(&state, std::path::Path::new(&instance), &template, &names, &name)
}

#[tauri::command]
async fn config_clean_pick(app: tauri::AppHandle, state: St<'_>, template: Option<String>) -> AppResult<Option<CleanView>> {
    let Some(fp) = app.dialog().file().set_title("Choose the Prism instance whose mods to check against").blocking_pick_folder() else { return Ok(None) };
    let dir = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    config_clean_plan_impl(&state, &dir, template.as_deref()).map(Some)
}

#[tauri::command]
async fn config_clean_plan(state: St<'_>, instance: String, template: Option<String>) -> AppResult<CleanView> {
    config_clean_plan_impl(&state, std::path::Path::new(&instance), template.as_deref())
}

#[tauri::command]
async fn config_clean_trash(state: St<'_>, instance: String, template: Option<String>, names: Vec<String>, stamp: Option<String>) -> AppResult<CleanDone> {
    config_clean_trash_impl(&state, std::path::Path::new(&instance), template.as_deref(), &names, stamp.as_deref())
}

// ---------------- several payloads at once ----------------
/// The file text for `ids`: one payload as a plain payload file, several as a bundle.
pub fn export_payloads_text(st: &AppState, ids: &[String]) -> AppResult<(String, String)> {
    let mut ps = Vec::new();
    for id in ids {
        ps.push(st.db.get_payload(id)?.ok_or_else(|| AppError::Invalid("One of those payloads no longer exists.".into()))?);
    }
    match ps.as_slice() {
        [] => Err(AppError::Invalid("Pick at least one payload to export.".into())),
        [p] => Ok((payload::to_file_json(p)?, format!("{}.payload.json", safe_file_name(&p.name)))),
        _ => Ok((payload::bundle_json(&ps.iter().collect::<Vec<_>>())?, format!("{} payloads.payloads.json", ps.len()))),
    }
}

#[tauri::command]
async fn export_payloads(app: tauri::AppHandle, state: St<'_>, ids: Vec<String>) -> AppResult<Option<String>> {
    let (json, name) = export_payloads_text(&state, &ids)?;
    let title = if ids.len() == 1 { "Export payload" } else { "Export payloads" };
    let picked = app.dialog().file().set_title(title).add_filter("Modscape Manager payloads", &["json"]).set_file_name(name).blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    std::fs::write(&path, json).map_err(|e| AppError::Storage(format!("Couldn't write the file: {e}")))?;
    Ok(Some(path.display().to_string()))
}

#[derive(serde::Serialize)]
pub struct ImportedPayloads {
    /// Imported (or already present, identical) payloads, in file order.
    payloads: Vec<payload::Payload>,
    /// How many of them are new here (the rest you already had, identical).
    added: usize,
    notes: Vec<String>,
}

/// Imports payload files (single or bundles). Ids already in use get a fresh
/// id, unless that payload is identical to the one you have, which is reused.
/// `includes` between the imported payloads follow their new ids.
pub fn import_payloads_impl(st: &AppState, texts: &[String]) -> AppResult<ImportedPayloads> {
    let mut incoming = Vec::new();
    for t in texts {
        incoming.extend(payload::parse_any(t)?);
    }
    if incoming.is_empty() {
        return Err(AppError::Invalid("That file has no payloads in it.".into()));
    }
    let mut notes = Vec::new();
    let mut id_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let mut reused = Vec::new();
    let mut to_save = Vec::new();
    for mut p in incoming {
        if id_map.contains_key(&p.id) {
            continue; // the same payload twice in one import
        }
        p.starter = false;
        match st.db.get_payload(&p.id)? {
            Some(have) if payload::same_contents(&have, &p) => {
                id_map.insert(p.id.clone(), have.id.clone());
                notes.push(format!("You already have \"{}\" with the same contents, so it was kept as it is.", have.name));
                reused.push(have);
            }
            Some(_) => {
                let new_id = uuid::Uuid::new_v4().to_string();
                id_map.insert(p.id.clone(), new_id.clone());
                notes.push(format!("\"{}\" differs from the payload you have with the same id, so it was imported as a copy.", p.name));
                p.id = new_id;
                p.name = format!("{} (imported)", p.name);
                to_save.push(p);
            }
            None => {
                id_map.insert(p.id.clone(), p.id.clone());
                to_save.push(p);
            }
        }
    }
    let mut saved = Vec::new();
    for mut p in to_save {
        for inc in p.includes.iter_mut() {
            if let Some(n) = id_map.get(inc) {
                *inc = n.clone();
            } else if st.db.get_payload(inc)?.is_none() {
                notes.push(format!("\"{}\" includes a payload that wasn't in the file. Export it together with the payloads it includes.", p.name));
            }
        }
        let r = save_payload_impl(st, p)?;
        notes.extend(r.notes);
        saved.push(r.payload);
    }
    notes.dedup();
    let added = saved.len();
    Ok(ImportedPayloads { payloads: saved.into_iter().chain(reused).collect(), added, notes })
}

#[tauri::command]
async fn import_payloads(app: tauri::AppHandle, state: St<'_>) -> AppResult<Option<ImportedPayloads>> {
    let picked = app.dialog().file().set_title("Import payloads").add_filter("Modscape Manager payloads", &["json"]).blocking_pick_files();
    let Some(files) = picked else { return Ok(None) };
    let mut texts = Vec::new();
    for fp in files {
        let path = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
        texts.push(std::fs::read_to_string(&path).map_err(|e| AppError::Storage(format!("Couldn't read {}: {e}", path.display())))?);
    }
    import_payloads_impl(&state, &texts).map(Some)
}

// ---------------- duplicate to another version ----------------
#[tauri::command]
async fn plan_port(state: St<'_>, pack: Pack, target: port::PortTarget) -> AppResult<port::PortPlan> {
    port::plan_port(&pack, &target, &state.catalog(), &store::now_iso(), || uuid::Uuid::new_v4().to_string()).await
}

// ---------------- export / import ----------------
#[tauri::command]
async fn export_plan(state: St<'_>, pack: Pack, format: export::Format, options: Option<export::ExportOptions>) -> AppResult<export::ExportPlan> {
    Ok(state.export_plan_with(&pack, format, options.unwrap_or_default()).await)
}

/// Re-plans (so the file matches the pack right now), asks where to save, writes.
#[tauri::command]
async fn export_pack(app: tauri::AppHandle, state: St<'_>, pack: Pack, format: export::Format, options: Option<export::ExportOptions>) -> AppResult<Option<String>> {
    let opts = options.unwrap_or_default();
    let plan = state.export_plan_with(&pack, format, opts).await;
    // A server export is named so it can't be mistaken for the client pack.
    let mut pack = pack;
    if opts.server {
        pack.name = format!("{} (server)", pack.name.trim());
    }
    if !plan.can_export {
        return Err(AppError::Invalid("Fix the errors in the pre-flight check before exporting.".into()));
    }
    let overrides = state.templates.export_files_for(&pack, opts.server)?;
    if format == export::Format::Packwiz {
        // A new folder named after the pack, inside the folder you pick.
        let Some(fp) = app.dialog().file().set_title("Choose where to create the packwiz folder").blocking_pick_folder() else { return Ok(None) };
        let parent = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
        let base = format!("{} packwiz", safe_file_name(&pack.name));
        let mut dir = parent.join(&base);
        let mut n = 2;
        while dir.exists() {
            dir = parent.join(format!("{base} ({n})"));
            n += 1;
        }
        export::write_packwiz(&pack, &plan, &overrides, &dir)?;
        return Ok(Some(dir.display().to_string()));
    }
    let (label, ext) = match format {
        export::Format::Mrpack => ("Modrinth pack", "mrpack"),
        export::Format::CurseforgeZip => ("CurseForge pack", "zip"),
        export::Format::Markdown => ("Markdown", "md"),
        export::Format::Csv => ("CSV", "csv"),
        export::Format::Packwiz => unreachable!(),
        export::Format::PrismInstance | export::Format::MrpackHybridLinks | export::Format::MrpackHybridBundled => {
            return Err(AppError::Invalid("That format downloads files; use export_pack_jars.".into()))
        }
    };
    let picked = app.dialog().file().set_title("Export").add_filter(label, &[ext]).set_file_name(format!("{}.{ext}", safe_file_name(&pack.name))).blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    match format {
        export::Format::Markdown => std::fs::write(&path, export::list_markdown(&pack, &plan)).map_err(|e| AppError::Storage(e.to_string()))?,
        export::Format::Csv => std::fs::write(&path, export::list_csv(&pack, &plan)).map_err(|e| AppError::Storage(e.to_string()))?,
        _ => export::write_archive(&pack, &plan, &overrides, &path)?,
    }
    Ok(Some(path.display().to_string()))
}

/// What the user decided about files the app can't download itself.
#[derive(Debug, Clone, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct JarChoices {
    /// Distribution-blocked files (entry keys) to include; their jars come from a hand download.
    pub include_blocked: Vec<String>,
    /// Export even if some included files couldn't be got (they're left out and listed).
    pub allow_missing: bool,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockedFile {
    pub key: String,
    pub name: String,
    pub project_id: String,
    pub version_number: String,
    pub file_name: String,
    pub page_url: String,
    pub sha1: Option<String>,
    /// Its jar is already in the cache (downloaded by hand earlier).
    pub have: bool,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JarEstimate {
    /// Files whose jars are needed (blocked ones included).
    pub files: usize,
    pub download_bytes: u64,
    pub cached: usize,
    pub has_cf_key: bool,
    pub blocked: Vec<BlockedFile>,
    /// Other files that can't be fetched, by name.
    pub unavailable: Vec<String>,
}

pub async fn jar_estimate_impl(st: &AppState, pack: &Pack, format: export::Format, opts: export::ExportOptions) -> JarEstimate {
    let plan = st.export_plan_with(pack, format, opts).await;
    let mut e = JarEstimate { files: 0, download_bytes: 0, cached: 0, has_cf_key: st.curseforge.cdn_key().await.is_some(), blocked: vec![], unavailable: vec![] };
    for f in plan.files.iter().filter(|f| format.needs_bytes(f)) {
        e.files += 1;
        let sha = f.sha1.clone().unwrap_or_default();
        if f.distribution_blocked {
            e.blocked.push(BlockedFile {
                key: f.key.clone(),
                name: f.name.clone(),
                project_id: f.project_id.clone(),
                version_number: f.version_number.clone(),
                file_name: f.path.rsplit('/').next().unwrap_or(&f.path).to_string(),
                page_url: export::file_page_url(pack, f),
                sha1: f.sha1.clone(),
                have: st.scan_cache.has(&sha),
            });
        } else if !jars::fetchable(f) {
            e.unavailable.push(f.name.clone());
        } else if st.scan_cache.has(&sha) {
            e.cached += 1;
        } else {
            e.download_bytes += f.size;
        }
    }
    e
}

pub struct PreparedExport {
    pub plan: export::ExportPlan,
    /// Entry key → jar on disk.
    pub jars: std::collections::HashMap<String, std::path::PathBuf>,
    pub notes: Vec<String>,
}

/// The jar step for the instance zip and the hybrid .mrpacks: plans, takes
/// hand-downloaded blocked files from the cache, downloads the rest
/// (sha1-checked), fills in sha512 for linked CurseForge files and marks the
/// files to bundle. Leaves nothing out silently: every gap is an error unless
/// `allow_missing`, and then it's listed in `notes`.
pub async fn prepare_jar_export(
    st: &AppState,
    pack: &Pack,
    format: export::Format,
    opts: export::ExportOptions,
    choices: &JarChoices,
    progress: impl Fn(usize, usize) + Send + Sync,
) -> AppResult<PreparedExport> {
    use export::Format;
    let mut plan = st.export_plan_with(pack, format, opts).await;
    if !plan.can_export {
        return Err(AppError::Invalid("Fix the errors in the pre-flight check before exporting.".into()));
    }
    let mut jars = std::collections::HashMap::new();
    let mut notes = vec![];
    let mut missing: Vec<(String, String)> = vec![]; // (key, why)
    let mut left_out = vec![];
    let mut to_fetch = vec![];
    for f in plan.files.iter().filter(|f| format.needs_bytes(f)) {
        if f.distribution_blocked {
            if !choices.include_blocked.contains(&f.key) {
                left_out.push(f.key.clone());
            } else if let Some(p) = f.sha1.as_deref().and_then(|s| st.scan_cache.verified_path(s)) {
                jars.insert(f.key.clone(), p);
            } else {
                missing.push((f.key.clone(), format!("{} {}: not downloaded by hand yet", f.name, f.version_number)));
            }
        } else {
            to_fetch.push(f.clone());
        }
    }
    let key = if to_fetch.iter().any(|f| jars::needs_cf_key(&f.url)) { st.curseforge.cdn_key().await } else { None };
    for (f, r) in jars::fetch_all(st.fetcher.http(), &st.scan_cache, key, to_fetch, progress).await {
        match r {
            Ok(p) => {
                jars.insert(f.key.clone(), p);
            }
            Err(e) => missing.push((f.key.clone(), format!("{}: {e}", f.name))),
        }
    }
    if !missing.is_empty() && !choices.allow_missing {
        let list: Vec<&str> = missing.iter().map(|(_, w)| w.as_str()).collect();
        return Err(AppError::Invalid(format!("Couldn't get {} file{}: {}.", missing.len(), if missing.len() == 1 { "" } else { "s" }, list.join("; "))));
    }
    let names = |keys: &[String], plan: &export::ExportPlan| -> Vec<String> { plan.files.iter().filter(|f| keys.contains(&f.key)).map(|f| f.name.clone()).collect() };
    if !left_out.is_empty() {
        notes.push(format!("Left out (their authors block downloads by other apps): {}.", names(&left_out, &plan).join(", ")));
    }
    if !missing.is_empty() {
        notes.push(format!("Left out (couldn't get the file): {}.", missing.iter().map(|(_, w)| w.as_str()).collect::<Vec<_>>().join("; ")));
    }
    let gone: std::collections::HashSet<String> = left_out.iter().cloned().chain(missing.iter().map(|(k, _)| k.clone())).collect();
    for f in plan.files.iter().filter(|f| gone.contains(&f.key)) {
        plan.excluded.push(export::Excluded { key: f.key.clone(), name: f.name.clone(), reason: "Not included in this export.".into() });
    }
    plan.files.retain(|f| !gone.contains(&f.key));
    if plan.files.is_empty() {
        return Err(AppError::Invalid("Nothing left to export.".into()));
    }
    for f in plan.files.iter_mut() {
        match format {
            Format::MrpackHybridBundled if f.source == Source::Curseforge => f.bundled = true,
            Format::MrpackHybridLinks if f.source == Source::Curseforge => {
                if f.distribution_blocked {
                    f.bundled = true; // can't be a link: carried inside, as the user chose
                } else if let Some(p) = jars.get(&f.key) {
                    f.sha512 = Some(jars::sha512_file(p).map_err(|e| AppError::Storage(e.to_string()))?);
                }
            }
            _ => {}
        }
    }
    Ok(PreparedExport { plan, jars, notes })
}

/// Writes a prepared jar export to `out`.
pub fn write_jar_export(st: &AppState, pack: &Pack, prep: &PreparedExport, out: &std::path::Path) -> AppResult<()> {
    let overrides = st.templates.export_files_for(pack, prep.plan.server)?;
    if prep.plan.format == export::Format::PrismInstance {
        use base64::Engine;
        let icon = pack.icon.as_deref().and_then(|i| i.strip_prefix("data:image/png;base64,")).and_then(|b| base64::engine::general_purpose::STANDARD.decode(b).ok());
        let mut notes = vec!["Made with Modscape Manager.".to_string()];
        notes.extend(prep.notes.iter().cloned());
        export::write_prism_instance(pack, &prep.plan, &overrides, &prep.jars, icon.as_deref(), &notes.join("\n"), out)
    } else {
        export::write_archive_with(pack, &prep.plan, &overrides, &prep.jars, out)
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JarExportDone {
    pub path: String,
    pub notes: Vec<String>,
    /// Files carried inside the archive / linked to CurseForge's CDN.
    pub bundled: usize,
    pub linked_curseforge: usize,
}

pub fn jar_export_done(prep: &PreparedExport, path: &std::path::Path) -> JarExportDone {
    let cf = |f: &&export::ExportFile| f.source == Source::Curseforge;
    JarExportDone {
        path: path.display().to_string(),
        notes: prep.notes.clone(),
        bundled: if prep.plan.format == export::Format::PrismInstance { prep.plan.files.len() } else { prep.plan.files.iter().filter(|f| f.bundled).count() },
        linked_curseforge: prep.plan.files.iter().filter(cf).filter(|f| !f.bundled && prep.plan.format == export::Format::MrpackHybridLinks).count(),
    }
}

#[tauri::command]
async fn jar_estimate(state: St<'_>, pack: Pack, format: export::Format, options: Option<export::ExportOptions>) -> AppResult<JarEstimate> {
    Ok(jar_estimate_impl(&state, &pack, format, options.unwrap_or_default()).await)
}

/// Asks where to save, downloads what's needed (progress via `export-progress`), writes.
#[tauri::command]
async fn export_pack_jars(app: tauri::AppHandle, state: St<'_>, pack: Pack, format: export::Format, options: Option<export::ExportOptions>, choices: JarChoices) -> AppResult<Option<JarExportDone>> {
    if !format.downloads_jars() {
        return Err(AppError::Invalid("That format doesn't download files; use export_pack.".into()));
    }
    let (label, ext) = if format == export::Format::PrismInstance { ("Prism instance", "zip") } else { ("Modrinth pack", "mrpack") };
    let suffix = if format == export::Format::PrismInstance { " (instance)" } else { "" };
    let picked = app.dialog().file().set_title("Export").add_filter(label, &[ext]).set_file_name(format!("{}{suffix}.{ext}", safe_file_name(&pack.name))).blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    use tauri::Emitter;
    let prep = prepare_jar_export(&state, &pack, format, options.unwrap_or_default(), &choices, |done, total| {
        let _ = app.emit("export-progress", serde_json::json!({ "done": done, "total": total }));
    })
    .await?;
    write_jar_export(&state, &pack, &prep, &path)?;
    Ok(Some(jar_export_done(&prep, &path)))
}

/// Pick a folder of jars downloaded by hand; the ones matching `wanted` (sha1s) go into the cache.
#[tauri::command]
async fn jars_from_folder(app: tauri::AppHandle, state: St<'_>, wanted: Vec<String>) -> AppResult<Option<Vec<String>>> {
    let Some(fp) = app.dialog().file().set_title("Choose the folder with the files you downloaded").blocking_pick_folder() else { return Ok(None) };
    let dir = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    let wanted: std::collections::HashSet<String> = wanted.into_iter().collect();
    let cache = scan::Cache { dir: state.scan_cache.dir.clone() };
    tauri::async_runtime::spawn_blocking(move || jars::import_folder(&cache, &dir, &wanted)).await.map_err(|e| AppError::Invalid(e.to_string()))?.map(Some)
}

#[tauri::command]
fn blocked_approvals(state: St<'_>) -> AppResult<Vec<store::BlockedApproval>> {
    state.db.blocked_approvals()
}
#[tauri::command]
fn approve_blocked(state: St<'_>, items: Vec<store::BlockedApproval>) -> AppResult<()> {
    state.db.approve_blocked(&items)
}
#[tauri::command]
fn forget_blocked(state: St<'_>, project_id: Option<String>) -> AppResult<()> {
    state.db.forget_blocked(project_id.as_deref())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pack: Pack,
    notes: Vec<String>,
    unknown: Vec<String>,
    has_overrides: bool,
    /// What the source offers as an override template (when it has config files).
    override_source: Option<templates::SourceScan>,
}

fn store_import(st: &AppState, mut r: import::Imported, source: &std::path::Path) -> AppResult<ImportReport> {
    let mut notes = r.notes;
    notes.extend(model::normalize(&mut r.pack)?);
    st.db.put_pack(&r.pack)?;
    let override_source = if r.has_overrides { templates::scan_source(source).ok().filter(|s| !s.entries.is_empty()) } else { None };
    if r.has_overrides && override_source.is_none() {
        notes.push("It also has override files, but none that a template could keep.".into());
    }
    Ok(ImportReport { pack: r.pack, notes, unknown: r.unknown, has_overrides: r.has_overrides, override_source })
}

pub async fn import_file_impl(st: &AppState, path: &std::path::Path) -> AppResult<ImportReport> {
    let meta = std::fs::metadata(path).map_err(|e| AppError::Storage(e.to_string()))?;
    if meta.len() > 64 * 1024 * 1024 {
        return Err(AppError::Invalid("That file is too large to be a modpack.".into()));
    }
    let bytes = std::fs::read(path).map_err(|e| AppError::Storage(format!("Couldn't read the file: {e}")))?;
    let r = import::import_archive(&bytes, &st.live()).await?;
    store_import(st, r, path)
}

pub async fn import_instance_impl(st: &AppState, dir: &std::path::Path) -> AppResult<ImportReport> {
    let r = import::import_prism_instance(dir, &st.live()).await?;
    store_import(st, r, dir)
}

#[tauri::command]
async fn import_pack_file(app: tauri::AppHandle, state: St<'_>) -> AppResult<Option<ImportReport>> {
    let picked = app.dialog().file().set_title("Import a modpack").add_filter("Modpack", &["mrpack", "zip"]).blocking_pick_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    import_file_impl(&state, &path).await.map(Some)
}

/// Read-only: picks an instance folder and reads it; nothing in it is changed.
#[tauri::command]
async fn import_prism_instance(app: tauri::AppHandle, state: St<'_>) -> AppResult<Option<ImportReport>> {
    let picked = app.dialog().file().set_title("Choose a Prism instance folder").blocking_pick_folder();
    let Some(fp) = picked else { return Ok(None) };
    let dir = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    import_instance_impl(&state, &dir).await.map(Some)
}

// ---------------- packs ----------------
#[derive(serde::Serialize)]
struct Saved {
    pack: Pack,
    notes: Vec<String>,
}

#[tauri::command]
fn list_packs(state: St<'_>) -> AppResult<Vec<store::PackSummary>> {
    state.db.list_packs()
}

#[tauri::command]
fn get_pack(state: St<'_>, id: String) -> AppResult<Pack> {
    state.db.get_pack(&id)?.ok_or_else(|| AppError::Invalid("That pack no longer exists.".into()))
}

#[tauri::command]
fn save_pack(state: St<'_>, mut pack: Pack) -> AppResult<Saved> {
    let notes = model::normalize(&mut pack)?;
    state.db.put_pack(&pack)?;
    Ok(Saved { pack, notes })
}

#[tauri::command]
fn delete_pack(state: St<'_>, id: String) -> AppResult<()> {
    state.db.delete_pack(&id)
}

fn safe_file_name(name: &str) -> String {
    let s: String = name.chars().map(|c| if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.') { c } else { '_' }).collect();
    let s = s.trim().trim_matches('.').to_string();
    if s.is_empty() { "pack".into() } else { s }
}

/// Opens a save dialog and writes the planner project JSON. Returns the path, or None if cancelled.
#[tauri::command]
async fn export_project(app: tauri::AppHandle, pack: Pack, exported_at: String) -> AppResult<Option<String>> {
    let json = model::to_project_json(&pack, &exported_at)?;
    let picked = app
        .dialog()
        .file()
        .set_title("Save planner project")
        .add_filter("Modscape Manager project", &["json"])
        .set_file_name(format!("{}.planner.json", safe_file_name(&pack.name)))
        .blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json).and_then(|_| std::fs::rename(&tmp, &path)).map_err(|e| AppError::Storage(format!("Couldn't write the file: {e}")))?;
    Ok(Some(path.display().to_string()))
}

/// Opens a file dialog, reads a planner project and stores it as a new pack.
#[tauri::command]
async fn import_project(app: tauri::AppHandle, state: St<'_>) -> AppResult<Option<Saved>> {
    let picked = app.dialog().file().set_title("Open planner project").add_filter("Modscape Manager project", &["json"]).blocking_pick_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    let meta = std::fs::metadata(&path).map_err(|e| AppError::Storage(e.to_string()))?;
    if meta.len() > 32 * 1024 * 1024 {
        return Err(AppError::Invalid("That file is too large to be a planner project.".into()));
    }
    let text = std::fs::read_to_string(&path).map_err(|e| AppError::Storage(format!("Couldn't read the file: {e}")))?;
    let (mut pack, mut notes) = model::parse_project(&text)?;
    if state.db.pack_exists(&pack.id)? {
        pack.id = uuid::Uuid::new_v4().to_string();
        pack.name = format!("{} (imported)", pack.name);
        notes.push("A pack with the same id already exists, so this was imported as a copy.".into());
    }
    state.db.put_pack(&pack)?;
    Ok(Some(Saved { pack, notes }))
}

/// Opens an image picker and returns the pack icon as a data URL.
#[tauri::command]
async fn pick_icon(app: tauri::AppHandle) -> AppResult<Option<String>> {
    let picked = app.dialog().file().set_title("Choose a pack icon").add_filter("Image", &["png", "jpg", "jpeg", "webp", "gif"]).blocking_pick_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    let bytes = std::fs::read(&path).map_err(|e| AppError::Storage(e.to_string()))?;
    if bytes.len() > model::MAX_ICON_BYTES {
        return Err(AppError::Invalid("Icons are limited to 512 KB. A 128×128 PNG is plenty.".into()));
    }
    let mime = match &bytes[..bytes.len().min(12)] {
        [0x89, b'P', b'N', b'G', ..] => "image/png",
        [0xFF, 0xD8, 0xFF, ..] => "image/jpeg",
        [b'G', b'I', b'F', ..] => "image/gif",
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P'] => "image/webp",
        _ => return Err(AppError::Invalid("That file isn't a PNG, JPEG, WebP or GIF image.".into())),
    };
    Ok(Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))))
}

// ---------------- override templates (M9) ----------------
type Tpl = templates::TemplateView;
fn now() -> String {
    store::now_iso()
}

/// Async (off the main thread): scanning re-checks every template's files.
#[tauri::command]
async fn list_templates(state: St<'_>) -> AppResult<Vec<Tpl>> {
    state.templates.list(&now())
}

#[tauri::command]
fn create_template(state: St<'_>, name: String) -> AppResult<Tpl> {
    state.templates.create(&name, "", &now())
}

#[tauri::command]
fn set_template_meta(state: St<'_>, id: String, name: String, description: String) -> AppResult<Tpl> {
    state.templates.set_meta(&id, &name, &description, &now())
}

#[tauri::command]
fn duplicate_template(state: St<'_>, id: String) -> AppResult<Tpl> {
    state.templates.duplicate(&id, &now())
}

#[tauri::command]
fn delete_template(state: St<'_>, id: String) -> AppResult<()> {
    state.templates.delete(&id)
}

#[tauri::command]
fn read_template_file(state: St<'_>, id: String, path: String) -> AppResult<templates::FileText> {
    state.templates.read_file(&id, &path)
}

#[tauri::command]
fn write_template_file(state: St<'_>, id: String, path: String, text: String) -> AppResult<Tpl> {
    state.templates.write_file(&id, &path, &text, &now())
}

#[tauri::command]
fn delete_template_file(state: St<'_>, id: String, path: String) -> AppResult<Tpl> {
    state.templates.delete_file(&id, &path, &now())
}

#[tauri::command]
fn rename_template_file(state: St<'_>, id: String, from: String, to: String) -> AppResult<Tpl> {
    state.templates.rename_file(&id, &from, &to, &now())
}

/// Copies files picked in a dialog into `dir` inside the template.
#[tauri::command]
async fn add_template_files(app: tauri::AppHandle, state: St<'_>, id: String, dir: String) -> AppResult<Option<Tpl>> {
    let Some(picked) = app.dialog().file().set_title("Add files to the template").blocking_pick_files() else { return Ok(None) };
    let paths: Vec<std::path::PathBuf> = picked.into_iter().filter_map(|f| f.into_path().ok()).collect();
    state.templates.add_files(&id, &dir, &paths, &now()).map(Some)
}

/// Opens the template's folder (or one of its files) with the system's default app.
#[tauri::command]
fn open_template_path(app: tauri::AppHandle, state: St<'_>, id: String, path: Option<String>) -> AppResult<()> {
    let base = state.templates.files_dir(&id)?;
    std::fs::create_dir_all(&base).map_err(|e| AppError::Storage(e.to_string()))?;
    let target = match path {
        Some(p) => base.join(templates::clean_rel(&p)?),
        None => base,
    };
    app.opener().open_path(target.display().to_string(), None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))
}

/// Asks for a folder / Prism instance (`folder`) or a pack archive, then lists what it offers.
#[tauri::command]
async fn pick_template_source(app: tauri::AppHandle, folder: bool) -> AppResult<Option<templates::SourceScan>> {
    let d = app.dialog().file();
    let picked = if folder {
        d.set_title("Choose a folder or Prism instance").blocking_pick_folder()
    } else {
        d.set_title("Choose a modpack").add_filter("Modpack", &["mrpack", "zip"]).blocking_pick_file()
    };
    let Some(fp) = picked else { return Ok(None) };
    let p = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    blocking(move || templates::scan_source(&p)).await?.map(Some)
}

#[tauri::command]
async fn import_template(state: St<'_>, path: String, name: String, keep: Vec<String>) -> AppResult<Tpl> {
    state.templates.import(std::path::Path::new(&path), &name, &keep, &now())
}

#[tauri::command]
async fn template_overview(state: St<'_>, pack: Pack) -> AppResult<templates::Overview> {
    state.templates.overview(&pack, &now())
}

/// The "reviewed as of now" record a pack stores in `appliedTemplates`.
#[tauri::command]
fn template_applied_ref(state: St<'_>, id: String) -> AppResult<model::AppliedRef> {
    state.templates.applied_ref(&id)
}

/// Template id → names of the packs that use it.
#[tauri::command]
async fn template_uses(state: St<'_>) -> AppResult<std::collections::BTreeMap<String, Vec<String>>> {
    template_uses_impl(&state.db)
}

pub fn template_uses_impl(db: &Db) -> AppResult<std::collections::BTreeMap<String, Vec<String>>> {
    let mut out: std::collections::BTreeMap<String, Vec<String>> = Default::default();
    for s in db.list_packs()? {
        if let Some(p) = db.get_pack(&s.id)? {
            for t in p.override_templates {
                out.entry(t).or_default().push(p.name.clone());
            }
        }
    }
    Ok(out)
}

// ---------------- Live Scan (M14) ----------------
/// What scanning by download involves, shown before anything is fetched.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanEstimate {
    files: usize,
    /// Bytes still to download (cached jars excluded).
    download_bytes: u64,
    cached: usize,
    /// Files that can't be fetched (distribution-blocked, no hash, not a mod CDN), by name.
    unavailable: Vec<String>,
}

async fn scan_files(st: &AppState, pack: &Pack) -> Vec<export::ExportFile> {
    // packwiz planning takes every entry from its own site, with url + hashes.
    let plan = export::plan_export(pack, &st.catalog(), export::Format::Packwiz).await;
    plan.files.into_iter().filter(|f| f.kind == model::EntryKind::Mod).collect()
}

fn fetchable(f: &export::ExportFile) -> bool {
    jars::fetchable(f)
}

pub async fn scan_estimate_impl(st: &AppState, pack: &Pack) -> ScanEstimate {
    let files = scan_files(st, pack).await;
    let mut e = ScanEstimate { files: files.len(), download_bytes: 0, cached: 0, unavailable: vec![] };
    for f in &files {
        if !fetchable(f) {
            e.unavailable.push(f.name.clone());
        } else if st.scan_cache.has(f.sha1.as_deref().unwrap_or("")) {
            e.cached += 1;
        } else {
            e.download_bytes += f.size;
        }
    }
    e
}

/// Turns "requires mod id X" into an Add fix when X is a Modrinth slug.
async fn resolve_missing(st: &AppState, report: &mut scan::ScanReport) {
    use resolve::Catalog;
    let ids: Vec<String> = report
        .issues
        .iter()
        .filter_map(|i| match &i.fix {
            Some(resolve::Fix::AddProject { project_id, .. }) if i.kind == "scan_missing" => Some(project_id.clone()),
            _ => None,
        })
        .collect();
    let found: std::collections::HashMap<String, resolve::ProjectInfo> = st.modrinth.projects(&ids, false).await.unwrap_or_default().into_iter().map(|p| (p.slug.clone(), p)).collect();
    for i in report.issues.iter_mut().filter(|i| i.kind == "scan_missing") {
        if let Some(resolve::Fix::AddProject { project_id, name, .. }) = &mut i.fix {
            match found.get(project_id.as_str()) {
                Some(p) => {
                    *name = p.title.clone();
                    *project_id = p.id.clone();
                }
                None => {
                    i.message.push_str(" No Modrinth project has that id; search for it by name.");
                    i.fix = None;
                }
            }
        }
    }
}

/// Scans the pack's own files: downloads (or reuses cached) jars, sha1-checked.
pub async fn scan_pack_impl(st: &AppState, pack: &Pack, progress: impl Fn(usize, usize) + Send + Sync) -> AppResult<scan::ScanReport> {
    let files = scan_files(st, pack).await;
    let key = if files.iter().any(|f| jars::needs_cf_key(&f.url)) { st.curseforge.cdn_key().await } else { None };
    let got = jars::fetch_all(&st.fetcher.http(), &st.scan_cache, key, files, progress).await;
    let results: Vec<(export::ExportFile, Result<Vec<u8>, String>)> =
        got.into_iter().map(|(f, r)| (f, r.and_then(|p| std::fs::read(&p).map_err(|e| e.to_string())))).collect();
    let mut jars = vec![];
    let mut index = scan::JarIndex::new();
    let mut skipped = vec![];
    for (f, r) in results {
        let file = f.path.rsplit('/').next().unwrap_or(&f.path).to_string();
        match r {
            Ok(b) => {
                index.insert(file.clone(), f.key.clone());
                jars.push((file, b));
            }
            Err(e) => skipped.push(format!("{}: {e}", f.name)),
        }
    }
    let mut report = scan::analyse(pack, &jars, &index);
    report.skipped = skipped;
    resolve_missing(st, &mut report).await;
    Ok(report)
}

/// Scans a Prism instance (or any mods folder) as it is: read-only, nothing downloaded.
pub async fn scan_folder_impl(st: &AppState, pack: &Pack, dir: &std::path::Path) -> AppResult<scan::ScanReport> {
    let mods = ["minecraft/mods", ".minecraft/mods", "mods", ""].iter().map(|s| dir.join(s)).find(|p| p.is_dir() && std::fs::read_dir(p).map(|r| r.flatten().any(|e| e.path().extension().is_some_and(|x| x == "jar"))).unwrap_or(false));
    let Some(mods) = mods else { return Err(AppError::Invalid("No mods folder with jars in it there. Pick a Prism instance folder (or its mods folder).".into())) };
    let jars = scan::read_folder(&mods)?;
    // Match jars to the pack's entries by hash, so fixes point at the right mod.
    let by_sha: std::collections::HashMap<String, String> = scan_files(st, pack).await.into_iter().filter_map(|f| f.sha1.map(|s| (s, f.key))).collect();
    let index: scan::JarIndex = jars.iter().filter_map(|(n, b)| by_sha.get(&scan::sha1_hex(b)).map(|k| (n.clone(), k.clone()))).collect();
    let mut report = scan::analyse(pack, &jars, &index);
    // Show paths under your home folder as ~/… (shorter, and nothing personal in screenshots).
    // Home-relative, so the folder shown doesn't carry the account name (USERPROFILE on Windows).
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"));
    let shown = home.and_then(|h| mods.strip_prefix(h).ok().map(|r| format!("~{}{}", std::path::MAIN_SEPARATOR, r.display()))).unwrap_or_else(|| mods.display().to_string());
    report.notes.push(format!("Read {} jars from {shown} (nothing was changed).", jars.len()));
    let unmatched = jars.len() - index.len();
    if unmatched > 0 {
        report.notes.push(format!("{unmatched} jar(s) there aren't this pack's exact files (other versions, or mods not in the pack), so their problems can't offer fixes."));
    }
    resolve_missing(st, &mut report).await;
    Ok(report)
}

#[tauri::command]
async fn scan_estimate(state: St<'_>, pack: Pack) -> AppResult<ScanEstimate> {
    Ok(scan_estimate_impl(&state, &pack).await)
}

#[tauri::command]
async fn scan_pack(app: tauri::AppHandle, state: St<'_>, pack: Pack) -> AppResult<scan::ScanReport> {
    use tauri::Emitter;
    scan_pack_impl(&state, &pack, |done, total| {
        let _ = app.emit("scan-progress", serde_json::json!({ "done": done, "total": total }));
    })
    .await
}

#[tauri::command]
async fn scan_instance(app: tauri::AppHandle, state: St<'_>, pack: Pack) -> AppResult<Option<scan::ScanReport>> {
    let Some(fp) = app.dialog().file().set_title("Choose a Prism instance (or mods folder) to scan").blocking_pick_folder() else { return Ok(None) };
    let dir = fp.into_path().map_err(|e| AppError::Invalid(e.to_string()))?;
    scan_folder_impl(&state, &pack, &dir).await.map(Some)
}

#[tauri::command]
fn scan_cache_stats(state: St<'_>) -> (usize, u64) {
    state.scan_cache.stats()
}

#[tauri::command]
fn clear_scan_cache(state: St<'_>) -> AppResult<()> {
    state.scan_cache.clear()
}

// ---------------- danger zone ----------------
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ResetArea {
    Packs,
    Payloads,
    Templates,
    Links,
    Cache,
    ScanCache,
    CurseforgeKey,
}

/// Puts the chosen areas back to how a fresh install has them. Payloads come
/// back as the starter set; everything else is emptied. Preferences live in the
/// webview and are reset there. Returns one line per area for the UI.
pub fn reset_impl(st: &AppState, areas: &[ResetArea]) -> AppResult<Vec<String>> {
    let mut out = Vec::new();
    for a in areas {
        match a {
            ResetArea::Packs => out.push(format!("Deleted {} pack(s).", st.db.reset_packs()?)),
            ResetArea::Payloads => {
                let n = st.db.reset_payloads()?;
                let s = payload::seed_starters(&st.db, &store::now_iso(), false)?;
                out.push(format!("Removed {n} payload(s) and restored the {s} starters."));
            }
            ResetArea::Templates => out.push(format!("Deleted {} template(s).", st.templates.reset()?)),
            ResetArea::Links => {
                st.db.reset_links()?;
                out.push("Forgot every cross-site link you made.".into());
            }
            ResetArea::Cache => {
                st.db.cache_clear()?;
                out.push("Cleared the cache.".into());
            }
            ResetArea::ScanCache => {
                st.scan_cache.clear()?;
                out.push("Deleted Live Scan's downloaded jars.".into());
            }
            ResetArea::CurseforgeKey => {
                st.curseforge.forget_key();
                // Never fatal: a factory reset still does everything else if the keychain is unreachable.
                match keychain::clear_key() {
                    Ok(()) => out.push("Removed the CurseForge key from the keychain.".into()),
                    Err(e) => out.push(format!("Couldn't reach the keychain to remove the CurseForge key: {e}")),
                }
            }
        }
    }
    Ok(out)
}

#[tauri::command]
async fn reset_data(state: St<'_>, areas: Vec<ResetArea>) -> AppResult<Vec<String>> {
    reset_impl(&state, &areas)
}

// ---------------- misc ----------------
#[tauri::command]
fn cache_stats(state: St<'_>) -> AppResult<store::CacheStats> {
    state.db.cache_stats()
}

#[tauri::command]
fn clear_cache(state: St<'_>) -> AppResult<store::CacheStats> {
    state.db.cache_clear()?;
    state.db.cache_stats()
}

/// Opens an https link in the user's default browser (the webview never navigates away).
#[tauri::command]
fn open_external(app: tauri::AppHandle, url: String) -> AppResult<()> {
    let parsed = reqwest::Url::parse(&url).map_err(|_| AppError::Invalid("Not a valid link.".into()))?;
    if parsed.scheme() != "https" {
        return Err(AppError::Invalid("Only https links can be opened.".into()));
    }
    app.opener().open_url(parsed.as_str(), None::<&str>).map_err(|e| AppError::Invalid(e.to_string()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let db = Db::open(&dir.join("planner.db")).map_err(|e| e.to_string())?;
            payload::seed_starters(&db, &store::now_iso(), false).map_err(|e| e.to_string())?;
            payload::sync_starters(&db, &store::now_iso()).map_err(|e| e.to_string())?;
            app.manage(AppState::new(db).with_templates(dir.join("templates")).with_scan_cache(dir.join("scan-cache")));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            key_status,
            save_curseforge_key,
            clear_curseforge_key,
            search,
            search_all,
            find_matches,
            remember_link,
            forget_link,
            match_all,
            project_details,
            categories,
            game_versions,
            loader_versions,
            icon,
            analyze_pack,
            plan_port,
            list_payloads,
            save_payload,
            delete_payload,
            restore_starter_payloads,
            plan_payload,
            payload_from_entries,
            payload_updates,
            export_payload,
            import_payload,
            export_plan,
            jar_estimate,
            export_pack_jars,
            jars_from_folder,
            blocked_approvals,
            approve_blocked,
            forget_blocked,
            export_pack,
            import_pack_file,
            import_prism_instance,
            export_payloads,
            import_payloads,
            config_clean_pick,
            config_clean_plan,
            config_clean_trash,
            config_clean_save_as,
            plan_add,
            plan_removal,
            entry_versions,
            all_versions,
            list_packs,
            get_pack,
            save_pack,
            delete_pack,
            export_project,
            import_project,
            pick_icon,
            cache_stats,
            clear_cache,
            open_external,
            reset_data,
            scan_estimate,
            scan_pack,
            scan_instance,
            scan_cache_stats,
            clear_scan_cache,
            list_templates,
            create_template,
            set_template_meta,
            duplicate_template,
            delete_template,
            read_template_file,
            write_template_file,
            delete_template_file,
            rename_template_file,
            add_template_files,
            open_template_path,
            pick_template_source,
            import_template,
            template_overview,
            template_applied_ref,
            template_uses
        ])
        .run(tauri::generate_context!())
        .expect("error while running Modscape Manager");
}

#[cfg(test)]
mod payload_files {
    use super::*;
    use payload::{Candidate, Payload, PayloadItem, Slot};

    fn p(id: &str, name: &str, mr: &str, includes: &[&str]) -> Payload {
        serde_json::from_value(serde_json::json!({
            "id": id, "name": name, "includes": includes,
            "items": [{"kind": "mod", "id": format!("{id}-s"), "label": "", "candidates": [{"name": name, "modrinthId": mr}]}],
        }))
        .unwrap()
    }

    #[test]
    fn bundles_import_with_nested_ids_remapped() {
        let st = AppState::new(Db::memory());
        let child = p("child", "Child", "AANobbMI", &[]);
        let parent = p("parent", "Parent", "gvQqBUqZ", &["child"]);
        save_payload_impl(&st, child.clone()).unwrap();
        save_payload_impl(&st, parent.clone()).unwrap();
        let (text, name) = export_payloads_text(&st, &["parent".into(), "child".into()]).unwrap();
        assert_eq!(name, "2 payloads.payloads.json");

        // Someone else imports it: same ids are free there, kept as they are.
        let other = AppState::new(Db::memory());
        let r = import_payloads_impl(&other, &[text.clone()]).unwrap();
        assert_eq!(r.payloads.len(), 2);
        assert_eq!(other.db.get_payload("parent").unwrap().unwrap().includes, vec!["child"]);

        // Importing it again where it already exists, unchanged: nothing is duplicated.
        let r = import_payloads_impl(&other, &[text.clone()]).unwrap();
        assert_eq!(other.db.all_payloads().unwrap().len(), 2, "{:?}", r.notes);

        // The child was edited here: the incoming child no longer matches, so it
        // comes in as a copy. The parent's contents still match, so it's reused.
        let mut edited = other.db.get_payload("child").unwrap().unwrap();
        edited.items.push(PayloadItem::Mod(Slot { id: "extra".into(), label: String::new(), candidates: vec![Candidate { name: "Iris".into(), modrinth_id: Some("YL57xq9U".into()), ..Default::default() }] }));
        save_payload_impl(&other, edited).unwrap();
        let mut parent_edit = other.db.get_payload("parent").unwrap().unwrap();
        parent_edit.description = "renamed only".into(); // not a content change
        save_payload_impl(&other, parent_edit).unwrap();
        let r = import_payloads_impl(&other, &[text]).unwrap();
        let all = other.db.all_payloads().unwrap();
        assert_eq!(all.len(), 3, "only the changed child is copied: {:?}", r.notes);
        let copy = all.iter().find(|x| x.name == "Child (imported)").expect("child copy");
        // The parent was identical, so it was reused and still points at the local child.
        assert_eq!(other.db.get_payload("parent").unwrap().unwrap().includes, vec!["child"]);
        assert!(r.notes.iter().any(|n| n.contains("imported as a copy")));
        assert_ne!(copy.id, "child");
    }

    #[test]
    fn a_bundle_missing_a_nested_payload_says_so() {
        let st = AppState::new(Db::memory());
        let parent = p("parent", "Parent", "gvQqBUqZ", &["gone"]);
        let text = payload::to_file_json(&parent).unwrap();
        let r = import_payloads_impl(&st, &[text]).unwrap();
        assert!(r.notes.iter().any(|n| n.contains("wasn't in the file")), "{:?}", r.notes);
    }
}

#[cfg(test)]
mod config_clean {
    use super::*;

    #[test]
    fn a_cleaned_template_can_be_saved_as_a_new_one() {
        let st = AppState::new(Db::memory());
        let inst = std::env::temp_dir().join(format!("mm-inst-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(inst.join("minecraft/mods")).unwrap();
        let now = store::now_iso();
        let master = st.templates.create("Master configs", "for the whole family", &now).unwrap();
        for f in ["config/old.toml", "config/gone/a.json", "config/keep.toml", "kubejs/x.js"] {
            st.templates.write_file(&master.id, f, "x", &now).unwrap();
        }
        let r = config_clean_save_as_impl(&st, &inst, &master.id, &["old.toml".into(), "gone".into()], "Master for pack B").unwrap();
        assert_eq!(r.removed, vec!["old.toml", "gone"]);
        let files = |t: &templates::TemplateView| { let mut v: Vec<String> = t.files.iter().map(|f| f.path.clone()).collect(); v.sort(); v };
        assert_eq!(r.template.name, "Master for pack B");
        assert_eq!(r.template.description, "for the whole family");
        assert_eq!(files(&r.template), vec!["config/keep.toml", "kubejs/x.js"]);
        // The master is untouched.
        assert_eq!(files(&st.templates.scan(&master.id, &now).unwrap()), vec!["config/gone/a.json", "config/keep.toml", "config/old.toml", "kubejs/x.js"]);
        // A bad name leaves no half-made copy behind.
        let before = st.templates.list(&now).unwrap().len();
        assert!(config_clean_save_as_impl(&st, &inst, &master.id, &["../keep.toml".into()], "x").is_err());
        assert_eq!(st.templates.list(&now).unwrap().len(), before);
        std::fs::remove_dir_all(&inst).unwrap();
    }
}

/// Live checks against the real APIs. Not part of the normal test run
/// (resolver tests use recorded responses); run with
/// `cargo test live -- --ignored --nocapture`.
#[cfg(test)]
mod live {
    use super::*;
    use sources::SearchQuery;

    fn state() -> AppState {
        AppState::new(Db::memory())
    }

    #[test]
    #[ignore]
    fn live_modrinth_and_loaders() {
        tauri::async_runtime::block_on(async {
            let st = state();
            let q: SearchQuery = serde_json::from_str(r#"{"text":"sodium","gameVersion":"1.21.1","loader":"neoforge","limit":5}"#).unwrap();
            let page = st.modrinth.search(&q).await.expect("search");
            println!("search: {} total, first = {:?}", page.total, page.hits.first().map(|h| (&h.name, h.compatible)));
            assert!(page.hits.iter().all(|h| h.compatible == Some(true)));
            let again = st.modrinth.search(&q).await.unwrap();
            assert!(again.freshness.unwrap().from_cache, "second search should come from cache");

            let mut loose = q.clone();
            loose.include_incompatible = true;
            loose.loader = Some(Loader::Forge);
            let p2 = st.modrinth.search(&loose).await.unwrap();
            println!("incompatible-included: {:?}", p2.hits.iter().map(|h| (&h.slug, h.compatible)).collect::<Vec<_>>());

            let d = st.modrinth.project("AANobbMI", false).await.expect("project");
            println!("project: {} · {} chars body · loaders {:?}", d.name, d.body.len(), d.loaders);

            let cats = st.modrinth.categories(false).await.unwrap();
            println!("categories: {}", cats.len());
            let gv = st.modrinth.game_versions(false).await.unwrap();
            assert!(gv.iter().any(|v| v.version == "26.1.2"));

            for (l, mc) in [(Loader::Neoforge, "1.21.1"), (Loader::Neoforge, "26.1.2"), (Loader::Fabric, "26.1.2"), (Loader::Quilt, "1.21.1"), (Loader::Forge, "1.21.1"), (Loader::Neoforge, "26.4-snapshot-1")] {
                let v = loaders::loader_versions(&st.fetcher, l, mc, false).await.expect("loader versions");
                println!("{l:?} {mc}: {} versions, newest {:?}, note {:?}", v.versions.len(), v.versions.first(), v.note);
            }

            let icon = st.fetcher.icon_data_url(d.icon_url.as_deref().unwrap()).await.expect("icon");
            println!("icon: {}… ({} chars)", &icon[..30], icon.len());
            assert!(st.fetcher.icon_data_url("https://example.com/x.png").await.is_err());
            // Resolver end to end against the live API.
            let mut pack: Pack = serde_json::from_value(serde_json::json!({
                "id": "live", "name": "Live", "mcVersion": "1.21.1", "loader": "fabric"
            })).unwrap();
            let plan = resolve::plan_add(&pack, "PtjYWJkn", None, None, None, &st.modrinth, false, "t", || uuid::Uuid::new_v4().to_string()).await.expect("plan");
            println!("plan_add sodium-extra: {} additions {:?}, {} suggestions, notes {:?}",
                plan.additions.len(), plan.additions.iter().map(|a| &a.entry.display.name).collect::<Vec<_>>(), plan.suggestions.len(), plan.notes);
            for a in plan.additions { pack.entries.insert(a.key, a.entry); }
            let an = resolve::analyze(&pack, &st.modrinth, false, store::now_secs()).await;
            println!("analyze: complete={} issues={:?}", an.complete, an.issues.iter().map(|i| (i.kind, &i.message)).collect::<Vec<_>>());
            assert!(an.complete);
            assert!(!an.issues.iter().any(|i| i.kind == "missing_dependency"));
            println!("cache: {:?}", st.db.cache_stats().unwrap());
        });
    }
}
