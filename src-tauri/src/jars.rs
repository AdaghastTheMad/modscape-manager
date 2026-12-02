//! Getting mod files themselves: Live Scan (M14) and the exports that carry or
//! hash jars (Prism instance zip, the two hybrid .mrpack options). Opt-in only.
//!
//! - Only `scan::DOWNLOAD_HOSTS` (Modrinth and CurseForge CDNs), https only.
//! - Every file is checked against its sha1 and kept in the content-addressed
//!   cache `<app data>/scan-cache/<sha1>.jar`, shared by every caller.
//! - Since July 16 2026 CurseForge's CDN wants an API key. It goes in the
//!   `x-api-key` header of requests to `*.forgecdn.net` only: never in a URL,
//!   never to any other host, never to the UI.

use crate::export::ExportFile;
use crate::scan;
use futures::stream::{self, StreamExt};
use std::path::PathBuf;

/// True when `url` is a CurseForge CDN host, i.e. one that gets the API key.
pub fn needs_cf_key(url: &str) -> bool {
    reqwest::Url::parse(url).ok().and_then(|u| u.host_str().map(|h| h == "forgecdn.net" || h.ends_with(".forgecdn.net"))).unwrap_or(false)
}

/// Can this file be downloaded at all (hash to check against, allowed https host, not blocked)?
pub fn fetchable(f: &ExportFile) -> bool {
    f.sha1.is_some() && !f.distribution_blocked && reqwest::Url::parse(&f.url).ok().is_some_and(|u| crate::fetch::host_allowed(&u, scan::DOWNLOAD_HOSTS))
}

/// Why a file can't be downloaded, in words (for reports).
pub fn why_not(f: &ExportFile) -> &'static str {
    if f.distribution_blocked { "its author blocks downloads by other apps" } else { "no downloadable file" }
}

/// Downloads one file (or takes it from the cache), sha1-checked. Returns the cached path.
pub async fn fetch_one(http: &reqwest::Client, cache: &scan::Cache, cf_key: Option<&str>, f: &ExportFile) -> Result<PathBuf, String> {
    if !fetchable(f) {
        return Err(why_not(f).to_string());
    }
    let sha = f.sha1.clone().unwrap_or_default();
    if let Some(p) = cache.verified_path(&sha) {
        return Ok(p);
    }
    let key = if needs_cf_key(&f.url) {
        match cf_key {
            Some(k) => Some(k),
            None => return Err("CurseForge needs an API key for downloads; add one in Settings".into()),
        }
    } else {
        None
    };
    // Jars can be big (sound and texture mods run to tens of MB), so downloads get their own
    // time limit instead of the client's 20 s meant for API calls, and one retry.
    let mut last = String::new();
    for _ in 0..2 {
        let mut req = http.get(&f.url).timeout(std::time::Duration::from_secs(600));
        if let Some(k) = key {
            req = req.header("x-api-key", k);
        }
        let r = async {
            let resp = req.send().await.map_err(|e| e.without_url().to_string())?;
            if !resp.status().is_success() {
                return Err(match resp.status().as_u16() {
                    401 | 403 if key.is_some() => "CurseForge refused the download (check the API key in Settings)".to_string(),
                    s => format!("download failed (HTTP {s})"),
                });
            }
            resp.bytes().await.map(|b| b.to_vec()).map_err(|e| format!("download interrupted: {}", e.without_url()))
        }
        .await;
        match r {
            Ok(b) => {
                if scan::sha1_hex(&b) != sha {
                    return Err("the downloaded file didn't match its hash".into());
                }
                cache.put(&sha, &b).map_err(|e| e.to_string())?;
                return Ok(cache.path(&sha));
            }
            Err(e) => last = e,
        }
    }
    Err(last)
}

/// Downloads every file (4 at a time), reporting `(done, total)` after each.
pub async fn fetch_all(
    http: &reqwest::Client,
    cache: &scan::Cache,
    cf_key: Option<String>,
    files: Vec<ExportFile>,
    progress: impl Fn(usize, usize) + Send + Sync,
) -> Vec<(ExportFile, Result<PathBuf, String>)> {
    let total = files.len();
    let done = std::sync::atomic::AtomicUsize::new(0);
    let (done, progress, key) = (&done, &progress, cf_key.as_deref());
    stream::iter(files)
        .map(|f| async move {
            let r = fetch_one(http, cache, key, &f).await;
            progress(done.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1, total);
            (f, r)
        })
        .buffer_unordered(4)
        .collect()
        .await
}

/// sha512 of a file on disk, as hex (for .mrpack entries of CurseForge files).
pub fn sha512_file(p: &std::path::Path) -> std::io::Result<String> {
    use sha2::Digest;
    let mut h = sha2::Sha512::new();
    crate::scan::read_chunks(p, |c| h.update(c))?;
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Jars the user downloaded by hand: every `.jar`/`.zip` directly in `dir` whose
/// sha1 is one of `wanted` goes into the cache. Returns the sha1s found.
pub fn import_folder(cache: &scan::Cache, dir: &std::path::Path, wanted: &std::collections::HashSet<String>) -> crate::error::AppResult<Vec<String>> {
    let rd = std::fs::read_dir(dir).map_err(|e| crate::error::AppError::Storage(format!("Couldn't read {}: {e}", dir.display())))?;
    let mut found = vec![];
    for e in rd.flatten() {
        let p = e.path();
        let ok_ext = p.extension().and_then(|x| x.to_str()).is_some_and(|x| x.eq_ignore_ascii_case("jar") || x.eq_ignore_ascii_case("zip"));
        if !ok_ext || !p.is_file() || e.metadata().map(|m| m.len() > 1 << 30).unwrap_or(true) {
            continue;
        }
        let Ok(b) = std::fs::read(&p) else { continue };
        let sha = scan::sha1_hex(&b);
        if wanted.contains(&sha) && !found.contains(&sha) {
            cache.put(&sha, &b)?;
            found.push(sha);
        }
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_goes_to_curseforge_cdn_only() {
        assert!(needs_cf_key("https://edge.forgecdn.net/files/1234/567/x.jar"));
        assert!(needs_cf_key("https://mediafilez.forgecdn.net/files/1/2/x.jar"));
        assert!(!needs_cf_key("https://cdn.modrinth.com/data/AAAA/versions/1/x.jar"));
        assert!(!needs_cf_key("https://forgecdn.net.evil.example/x.jar"));
        assert!(!needs_cf_key("https://evilforgecdn.net/x.jar"));
        assert!(!needs_cf_key("not a url"));
    }

    #[test]
    fn manual_folder_import_matches_by_hash() {
        let tmp = std::env::temp_dir().join(format!("mm-jars-{}", std::process::id()));
        let (src, cache_dir) = (tmp.join("src"), tmp.join("cache"));
        std::fs::create_dir_all(&src).unwrap();
        std::fs::write(src.join("wanted.jar"), b"hello").unwrap();
        std::fs::write(src.join("other.jar"), b"other").unwrap();
        std::fs::write(src.join("notes.txt"), b"hello").unwrap();
        let cache = scan::Cache { dir: cache_dir };
        let want: std::collections::HashSet<String> = [scan::sha1_hex(b"hello")].into();
        let got = import_folder(&cache, &src, &want).unwrap();
        assert_eq!(got, vec![scan::sha1_hex(b"hello")]);
        assert!(cache.has(&got[0]));
        assert!(!cache.has(&scan::sha1_hex(b"other")));
        std::fs::remove_dir_all(&tmp).ok();
    }
}
