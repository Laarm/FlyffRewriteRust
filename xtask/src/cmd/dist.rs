//! `cargo xtask dist`: builds the release package (Plan/02 §8.1, WP-OPS-55 subset).
//!
//! Steps: preflight, `gen --check`, `build-wasm`, `build-web`, build the static musl `flyff` with the
//! embedded web client, verify the ELF (static, no `PT_INTERP`, no `DT_NEEDED`) and `version`, assemble
//! `<out>/` (flyff, README.txt, flyff.toml.example, flyff.service.example, scripts/npc/, VERSION,
//! LICENSES/) and optionally copy the original `Resource/` (never hard links; `*.exe *.dll *.sys *.asi
//! *.lib` excluded), write a tarball.
//!
//! The assembly only replaces the files it manages: `flyff.toml`, `data/`, `cache/`, `backups/`,
//! `logs/` and an existing `Resource/` are never deleted, so running `dist` into a live install is safe.

// CLI output is this module's job.
#![allow(clippy::print_stdout, clippy::print_stderr)]

use crate::build_id;
use crate::cmd::{build_wasm, build_web, gen_lint, gen_proto};
use crate::meta::Meta;
use crate::proc::{Ctx, Run, banner};
use crate::tools;
use anyhow::{Context, Result, bail};
use object::read::elf::{Dyn, FileHeader, ProgramHeader};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::ffi::OsString;
use std::io::Write;
use std::path::{Path, PathBuf};

/// Arguments of `cargo xtask dist`.
#[derive(clap::Args, Debug, Clone)]
pub struct Args {
    /// Output directory (default: `<repo>/dist/flyff`).
    #[arg(long, value_name = "DIR")]
    pub out: Option<PathBuf>,
    /// The original `Resource/` folder (default: `$FLYFF_RESOURCE`); used by --copy-resource and --prepare.
    #[arg(long, value_name = "DIR")]
    pub resource: Option<PathBuf>,
    /// Copy the Resource folder into `<out>/Resource` (plain copy, no hard links; excludes
    /// *.exe *.dll *.sys *.asi *.lib).
    #[arg(long)]
    pub copy_resource: bool,
    /// Do not build the web client and the wasm module (embed the existing `web/dist` or a placeholder).
    #[arg(long)]
    pub skip_web: bool,
    /// Rust target triple.
    #[arg(long, default_value = "x86_64-unknown-linux-musl")]
    pub target: String,
    /// Start the packaged binary against a temporary home with the Resource folder and exercise it: `flyff check`,
    /// `/healthz`, the page, `/api/bootstrap`, `/data`, `/metrics`, a WebSocket `Hello`, SIGTERM, a warm restart.
    /// Without a Resource folder only the "Resource missing" refusal is checked.
    #[arg(long)]
    pub smoke: bool,
    /// Run `<out>/flyff prepare` against the Resource folder so that `<out>/cache/` is filled. With the default
    /// `assets.fingerprint_mode = "stat"` the cache is valid only for that Resource copy (the fingerprints include file
    /// mtimes); run it as `FLYFF__ASSETS__FINGERPRINT_MODE=content cargo xtask dist --prepare` (the child process
    /// inherits the environment) for a portable cache, and let the target run with `fingerprint_mode = "content"` too.
    #[arg(long)]
    pub prepare: bool,
    /// Also write `<out>/../flyff-<version>-linux-x86_64.tar.gz` (+ `.sha256`). The top directory of the archive is the
    /// basename of `--out`, every entry is owned by 0/0 and stamped with the commit time of HEAD (or
    /// `SOURCE_DATE_EPOCH`), and the compression header is empty, so two runs over the same clean commit write the same
    /// bytes; the listing of the archive is checked against the package folder.
    #[arg(long)]
    pub tar: bool,
    /// Refuse a build whose tree is not provably clean: modified or untracked files, or no git checkout at all
    /// (`<version>+dev`). Checked before anything is built and again after the builds (a build step that dirtied the tree
    /// fails the build); `flyff version` and `VERSION` must carry no `.dirty`. Without the flag a dirty tree only
    /// prints a warning (tagged releases use the flag).
    #[arg(long)]
    pub require_clean: bool,
}

// ------------------------------------------------------------------------------------------------
// web embedding
// ------------------------------------------------------------------------------------------------

const PLACEHOLDER_INDEX: &str = "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><title>Flyff V15</title></head>\n<body><h1>Flyff V15</h1><p>The web client was not built into this package.</p></body></html>\n";

/// A generated stand-in for `web/dist` (rust-embed needs an existing folder at compile time).
pub fn ensure_placeholder_web(ctx: &Ctx) -> Result<PathBuf> {
    let meta = Meta::load(ctx, None, true)?;
    let dir = PathBuf::from(meta.target_directory).join("placeholder-web");
    std::fs::create_dir_all(&dir).with_context(|| format!("create {}", dir.display()))?;
    let index = dir.join("index.html");
    if std::fs::read_to_string(&index).ok().as_deref() != Some(PLACEHOLDER_INDEX) {
        std::fs::write(&index, PLACEHOLDER_INDEX)?;
    }
    Ok(dir)
}

/// SHA-256 over the sorted relative paths and contents of `dir` (hex, first 16 chars).
pub fn dir_fingerprint(dir: &Path) -> Result<String> {
    let mut files: Vec<PathBuf> = walkdir::WalkDir::new(dir)
        .sort_by_file_name()
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .map(walkdir::DirEntry::into_path)
        .collect();
    files.sort();
    let mut h = Sha256::new();
    for f in files {
        let rel = f
            .strip_prefix(dir)
            .unwrap_or(&f)
            .to_string_lossy()
            .into_owned();
        h.update(rel.as_bytes());
        h.update([0]);
        h.update(std::fs::read(&f).with_context(|| format!("read {}", f.display()))?);
        h.update([0]);
    }
    Ok(hex(&h.finalize())[..16].to_owned())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

// ------------------------------------------------------------------------------------------------
// ELF verification (Plan/02 §6)
// ------------------------------------------------------------------------------------------------

/// What the ELF check found.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ElfReport {
    /// `e_machine == EM_X86_64`.
    pub x86_64: bool,
    /// A `PT_INTERP` program header exists (dynamically linked against a loader).
    pub has_interp: bool,
    /// Number of `DT_NEEDED` entries.
    pub needed: usize,
}

impl ElfReport {
    /// Fully static: x86-64, no interpreter, no needed libraries.
    pub fn is_static(&self) -> bool {
        self.x86_64 && !self.has_interp && self.needed == 0
    }
}

/// Inspects an ELF64 little-endian image.
pub fn inspect_elf(bytes: &[u8]) -> Result<ElfReport> {
    use object::elf::{DT_NEEDED, EM_X86_64, FileHeader64, PT_INTERP};
    let header = FileHeader64::<object::Endianness>::parse(bytes)
        .map_err(|e| anyhow::anyhow!("not an ELF64 file: {e}"))?;
    let endian = header
        .endian()
        .map_err(|e| anyhow::anyhow!("bad ELF endianness: {e}"))?;
    let x86_64 = header.e_machine(endian) == EM_X86_64;
    let segments = header
        .program_headers(endian, bytes)
        .map_err(|e| anyhow::anyhow!("bad program headers: {e}"))?;
    let mut has_interp = false;
    let mut needed = 0;
    for seg in segments {
        if seg.p_type(endian) == PT_INTERP {
            has_interp = true;
        }
        if let Ok(Some(dynamic)) = seg.dynamic(endian, bytes) {
            needed += dynamic
                .iter()
                .filter(|d| d.d_tag(endian) == DT_NEEDED)
                .count();
        }
    }
    Ok(ElfReport {
        x86_64,
        has_interp,
        needed,
    })
}

// ------------------------------------------------------------------------------------------------
// Resource copy
// ------------------------------------------------------------------------------------------------

/// Extensions never copied from `Resource/` (Windows binaries of the original client).
pub const EXCLUDED_EXTENSIONS: &[&str] = &["exe", "dll", "sys", "asi", "lib"];

/// `true` for files that must not be copied.
pub fn is_excluded(path: &Path) -> bool {
    path.extension().is_some_and(|e| {
        EXCLUDED_EXTENSIONS
            .iter()
            .any(|x| e.eq_ignore_ascii_case(x))
    })
}

/// Result of [`copy_resource`].
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct CopyReport {
    /// Files written.
    pub copied: u64,
    /// Files already up to date.
    pub unchanged: u64,
    /// Files skipped by the extension filter.
    pub excluded: u64,
    /// Bytes written.
    pub bytes: u64,
}

/// Plain recursive copy (never hard links) with the extension filter; unchanged files (same size and a
/// destination at least as new) are skipped so the copy is incremental.
pub fn copy_resource(src: &Path, dst: &Path) -> Result<CopyReport> {
    let mut report = CopyReport::default();
    std::fs::create_dir_all(dst).with_context(|| format!("create {}", dst.display()))?;
    for entry in walkdir::WalkDir::new(src).sort_by_file_name() {
        let entry = entry.with_context(|| format!("walk {}", src.display()))?;
        let rel = entry.path().strip_prefix(src).unwrap_or(entry.path());
        let target = dst.join(rel);
        let ft = entry.file_type();
        if ft.is_dir() {
            std::fs::create_dir_all(&target)?;
            continue;
        }
        // Symlinked files are copied by content; symlinked directories are not followed.
        let meta = match std::fs::metadata(entry.path()) {
            Ok(m) if m.is_file() => m,
            _ => continue,
        };
        if is_excluded(entry.path()) {
            report.excluded += 1;
            continue;
        }
        if let Ok(existing) = std::fs::metadata(&target) {
            let fresh = existing.len() == meta.len()
                && matches!((existing.modified(), meta.modified()), (Ok(d), Ok(s)) if d >= s);
            if fresh {
                report.unchanged += 1;
                continue;
            }
        }
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)?;
        }
        // `fs::copy` creates a new inode and copies the data: no hard link, no symlink.
        let n = std::fs::copy(entry.path(), &target)
            .with_context(|| format!("copy {}", entry.path().display()))?;
        report.copied += 1;
        report.bytes += n;
        if (report.copied + report.unchanged) % 2000 == 0 {
            println!(
                "    ... {} files, {:.1} MiB",
                report.copied + report.unchanged,
                report.bytes as f64 / 1_048_576.0
            );
        }
    }
    Ok(report)
}

// ------------------------------------------------------------------------------------------------
// assembly
// ------------------------------------------------------------------------------------------------

fn render_template(text: &str, version: &str) -> String {
    text.replace("{{VERSION}}", version)
}

/// Copies `content/npc/*.lua` and writes `MANIFEST.txt` (`<sha256>  <file>` per file + the build id).
fn assemble_npc_scripts(ctx: &Ctx, out: &Path, build_id: &str) -> Result<usize> {
    let dst = out.join("scripts").join("npc");
    std::fs::create_dir_all(&dst)?;
    let src = ctx.path("content/npc");
    let mut manifest = Vec::new();
    if src.is_dir() {
        let mut names: Vec<_> = std::fs::read_dir(&src)?
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| p.is_file() && p.extension().is_some_and(|e| e == "lua"))
            .collect();
        names.sort();
        for p in names {
            let bytes = std::fs::read(&p)?;
            let name = p
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            std::fs::write(dst.join(&name), &bytes)?;
            manifest.push(format!("{}  {name}", hex(&Sha256::digest(&bytes))));
        }
    }
    let count = manifest.len();
    manifest.push(format!("# build {build_id}"));
    std::fs::write(dst.join("MANIFEST.txt"), manifest.join("\n") + "\n")?;
    Ok(count)
}

/// Files at the top of a package directory that carry its licence: `LICENSE*`, `LICENCE*`, `COPYING*`, `UNLICENSE*`
/// and `NOTICE*` (any case), sorted by name.
pub fn license_files(dir: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter(|e| {
            let name = e.file_name().to_string_lossy().to_lowercase();
            ["license", "licence", "copying", "unlicense", "notice"]
                .iter()
                .any(|p| name.starts_with(p))
        })
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .collect();
    found.sort();
    found
}

/// A package whose licence text is wanted.
#[derive(Debug, Clone)]
pub struct LicensePkg {
    /// `name version`.
    pub label: String,
    /// The SPDX expression of its manifest.
    pub spdx: String,
    /// Where its files are (a crate in `~/.cargo/registry/src`, a package in `node_modules`).
    pub dir: PathBuf,
}

/// One licence text and the packages that carry it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LicenseText {
    /// The text (line endings normalised, surrounding blanks trimmed).
    pub text: String,
    /// `name version` of every package with this exact text.
    pub used_by: Vec<String>,
}

/// Reads the licence files of the packages offline and groups equal texts, so a text shared by fifty crates is
/// printed once with their names. The second value holds the packages that ship no licence file.
pub fn gather_license_texts(pkgs: &[LicensePkg]) -> (Vec<LicenseText>, Vec<LicensePkg>) {
    let mut by_text: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    let mut missing = Vec::new();
    for p in pkgs {
        let mut any = false;
        for f in license_files(&p.dir) {
            let Ok(bytes) = std::fs::read(&f) else {
                continue;
            };
            let text = String::from_utf8_lossy(&bytes)
                .replace("\r\n", "\n")
                .trim()
                .to_owned();
            if text.is_empty() {
                continue;
            }
            any = true;
            by_text.entry(text).or_default().insert(p.label.clone());
        }
        if !any {
            missing.push(p.clone());
        }
    }
    let mut texts: Vec<LicenseText> = by_text
        .into_iter()
        .map(|(text, used_by)| LicenseText {
            text,
            used_by: used_by.into_iter().collect(),
        })
        .collect();
    // The most widely shared texts first, ties by the first package name.
    texts.sort_by(|a, b| {
        b.used_by
            .len()
            .cmp(&a.used_by.len())
            .then_with(|| a.used_by.cmp(&b.used_by))
    });
    (texts, missing)
}

/// The text part of a `LICENSES/THIRD-PARTY-*.txt` file.
pub fn render_license_texts(texts: &[LicenseText], missing: &[LicensePkg]) -> String {
    let rule = "=".repeat(78);
    let mut s = format!(
        "---- Licence texts ({} distinct; a text shared by several packages is printed once) ----\n",
        texts.len()
    );
    for (i, t) in texts.iter().enumerate() {
        s.push_str(&format!(
            "\n{rule}\nText {} of {}, carried by {} package(s): {}\n{rule}\n{}\n",
            i + 1,
            texts.len(),
            t.used_by.len(),
            t.used_by.join(", "),
            t.text
        ));
    }
    if !missing.is_empty() {
        s.push_str(&format!(
            "\n{rule}\nPackages without a licence file in their package (the licence is the SPDX expression of their manifest):\n{rule}\n"
        ));
        for p in missing {
            s.push_str(&format!("{}  --  {}\n", p.label, p.spdx));
        }
    }
    s
}

/// `LICENSES/THIRD-PARTY-RUST.txt` (the list of the crates linked into the executable, then the licence texts read from
/// the crates' own `LICENSE*` files), `LICENSES/THIRD-PARTY-WEB.txt` (the production npm packages of the web client,
/// only when `web/node_modules` exists) and `LICENSES/DejaVu-Fonts-License.txt`. Nothing is downloaded. The Plan's
/// `THIRD-PARTY-RUST.html` needs `cargo-about`, which is not installed. Returns the number of Rust crates.
fn write_licenses(ctx: &Ctx, out: &Path, target: &str) -> Result<usize> {
    let meta = Meta::load(ctx, Some(target), false)?;
    let names = meta.normal_closure("flyff-server");
    let mut pkgs: Vec<LicensePkg> = meta
        .packages
        .iter()
        .filter(|p| names.contains(&p.name) && !p.name.starts_with("flyff-"))
        .map(|p| LicensePkg {
            label: format!("{} {}", p.name, p.version),
            spdx: p.license.clone().unwrap_or_else(|| "see crate".to_owned()),
            dir: Path::new(&p.manifest_path)
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_default(),
        })
        .collect();
    pkgs.sort_by(|a, b| a.label.cmp(&b.label));
    pkgs.dedup_by(|a, b| a.label == b.label);
    let dir = out.join("LICENSES");
    std::fs::create_dir_all(&dir)?;
    let (texts, missing) = gather_license_texts(&pkgs);
    let mut f = std::fs::File::create(dir.join("THIRD-PARTY-RUST.txt"))?;
    writeln!(
        f,
        "Third-party Rust crates linked into the flyff executable ({} crates)\n",
        pkgs.len()
    )?;
    for p in &pkgs {
        writeln!(f, "{}  --  {}", p.label, p.spdx)?;
    }
    writeln!(f, "\n{}", render_license_texts(&texts, &missing))?;
    write_web_licenses(ctx, &dir)?;
    let dejavu = ctx.path("web/src/static/fonts/LICENSE-DejaVu.txt");
    if dejavu.is_file() {
        std::fs::copy(&dejavu, dir.join("DejaVu-Fonts-License.txt"))?;
    }
    Ok(pkgs.len())
}

/// The production npm dependencies (`pnpm licenses list --prod --json`, read offline from `web/node_modules`) with
/// their licence files. Without `web/node_modules` (a `--skip-web` build in a fresh checkout) nothing is written.
fn write_web_licenses(ctx: &Ctx, dir: &Path) -> Result<()> {
    let web = ctx.path("web");
    if !web.join("node_modules").is_dir() {
        println!("    LICENSES/THIRD-PARTY-WEB.txt: skipped (web/node_modules does not exist)");
        return Ok(());
    }
    let listed = Run::new(ctx, "pnpm")
        .args(["licenses", "list", "--prod", "--json"])
        .cwd(&web)
        .capture();
    let json = match listed {
        Ok((true, stdout, _)) => stdout,
        Ok((false, _, stderr)) => {
            println!(
                "    warning: `pnpm licenses` failed: {}",
                stderr.lines().next().unwrap_or("")
            );
            std::fs::write(
                dir.join("THIRD-PARTY-WEB.txt"),
                "The licences of the web client packages could not be listed when this package was built.\nSee the package.json of the web client.\n",
            )?;
            return Ok(());
        }
        Err(e) => bail!("run pnpm: {e}"),
    };
    let pkgs = parse_pnpm_licenses(&json)?;
    let (texts, missing) = gather_license_texts(&pkgs);
    let mut s = format!(
        "Third-party npm packages of the browser client ({} packages)\n\n",
        pkgs.len()
    );
    for p in &pkgs {
        s.push_str(&format!("{}  --  {}\n", p.label, p.spdx));
    }
    s.push('\n');
    s.push_str(&render_license_texts(&texts, &missing));
    std::fs::write(dir.join("THIRD-PARTY-WEB.txt"), s)?;
    Ok(())
}

/// Parses the output of `pnpm licenses list --json`: an object `{ "<licence>": [{ name, versions, paths, .. }] }`.
pub fn parse_pnpm_licenses(json: &str) -> Result<Vec<LicensePkg>> {
    let doc: serde_json::Value =
        serde_json::from_str(json).context("pnpm licenses did not print JSON")?;
    let mut pkgs = Vec::new();
    for (license, list) in doc.as_object().into_iter().flatten() {
        for entry in list.as_array().into_iter().flatten() {
            let name = entry["name"].as_str().unwrap_or("?");
            let versions: Vec<&str> = entry["versions"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(serde_json::Value::as_str)
                .collect();
            let paths: Vec<&str> = entry["paths"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(serde_json::Value::as_str)
                .collect();
            for (i, path) in paths.iter().enumerate() {
                pkgs.push(LicensePkg {
                    label: format!(
                        "{name} {}",
                        versions.get(i).or(versions.first()).unwrap_or(&"?")
                    ),
                    spdx: license.clone(),
                    dir: PathBuf::from(path),
                });
            }
        }
    }
    pkgs.sort_by(|a, b| a.label.cmp(&b.label));
    pkgs.dedup_by(|a, b| a.label == b.label);
    Ok(pkgs)
}

// ------------------------------------------------------------------------------------------------
// release identity (--require-clean, Plan/02 §8.7)
// ------------------------------------------------------------------------------------------------

/// What is wrong with a build id for a release build.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IdentityFlaw {
    /// `<version>+<sha>.dirty`: modified, deleted or untracked files.
    Dirty,
    /// `<version>+dev`: not a git checkout, so nothing proves the tree is clean.
    NoGit,
}

/// Classifies a build id (see [`build_id::format_build_id`]); `None` is a clean, identified tree.
pub fn identity_flaw(id: &str) -> Option<IdentityFlaw> {
    if id.ends_with(".dirty") {
        Some(IdentityFlaw::Dirty)
    } else if id.ends_with("+dev") {
        Some(IdentityFlaw::NoGit)
    } else {
        None
    }
}

/// The first lines of `git status --short`, indented, for a refusal message.
fn status_excerpt(ctx: &Ctx) -> String {
    let text = build_id::git(ctx)
        .args(["status", "--short"])
        .output()
        .unwrap_or_default();
    let lines: Vec<&str> = text.lines().collect();
    let mut shown: Vec<String> = lines
        .iter()
        .take(10)
        .map(|l| format!("      {l}"))
        .collect();
    if lines.len() > 10 {
        shown.push(format!("      ... and {} more", lines.len() - 10));
    }
    shown.join("\n")
}

/// The build id of the tree and the rule of `--require-clean`: with the flag a dirty tree is an error that shows the
/// first lines of `git status --short`, and so is a checkout without git (`<version>+dev`: a deliberate tightening, a
/// release build must be able to prove the tree is clean); without the flag the id is returned as it is. It is cheap and
/// runs before the tool preflight and every build step.
pub fn release_identity(ctx: &Ctx, require_clean: bool) -> Result<String> {
    let id = build_id::compute(ctx)?;
    if require_clean {
        match identity_flaw(&id) {
            Some(IdentityFlaw::Dirty) => bail!(
                "--require-clean: the git tree is dirty ({id}); commit, remove or ignore these first:\n{}",
                status_excerpt(ctx)
            ),
            Some(IdentityFlaw::NoGit) => bail!(
                "--require-clean: this is not a git checkout, so the tree cannot be proven clean ({id})"
            ),
            None => {}
        }
    }
    Ok(id)
}

/// After the builds: the tree must still have the id the binary was stamped with. With `--require-clean` a different
/// id (a build step touched the tree, or HEAD moved) is an error; without the flag it is a printed warning, because
/// other work may edit a shared tree while an ordinary build runs.
pub fn recheck_identity(ctx: &Ctx, id: &str, require_clean: bool) -> Result<()> {
    let now = build_id::compute(ctx)?;
    if now == id {
        return Ok(());
    }
    if require_clean {
        bail!(
            "--require-clean: the build id changed during the build ({id} -> {now}); a build step touched the tree or HEAD moved:\n{}",
            status_excerpt(ctx)
        );
    }
    println!(
        "    warning: the tree changed during the build ({id} -> {now}); the binary carries {id}"
    );
    Ok(())
}

/// `flyff version` and `VERSION` of a `--require-clean` build must not say `.dirty`.
fn assert_not_dirty(what: &str, text: &str) -> Result<()> {
    if text.contains(".dirty") {
        bail!("--require-clean: {what} says .dirty: {text:?}");
    }
    Ok(())
}

// ------------------------------------------------------------------------------------------------
// package contents
// ------------------------------------------------------------------------------------------------

/// What the assembly writes into `<out>/`, as top-level entries (a trailing slash is a folder). The README section
/// "What is in this folder" names exactly these plus [`OPTIONAL_ENTRIES`] (unit test).
pub const PACKAGE_ENTRIES: &[&str] = &[
    "flyff",
    "README.txt",
    "flyff.toml.example",
    "flyff.service.example",
    "scripts/",
    "docs/",
    "VERSION",
    "LICENSES/",
];

/// Written only on request: `Resource/` with `--copy-resource` (an operator puts their own copy there otherwise).
pub const OPTIONAL_ENTRIES: &[&str] = &["Resource/"];

/// Fails when the assembly left out one of [`PACKAGE_ENTRIES`] (and, with `with_resource`, [`OPTIONAL_ENTRIES`]).
fn verify_package_entries(out: &Path, with_resource: bool) -> Result<()> {
    let optional: &[&str] = if with_resource { OPTIONAL_ENTRIES } else { &[] };
    for e in PACKAGE_ENTRIES.iter().chain(optional) {
        let p = out.join(e.trim_end_matches('/'));
        let ok = if e.ends_with('/') {
            p.is_dir()
        } else {
            p.is_file()
        };
        if !ok {
            bail!("the package lacks {e} (PACKAGE_ENTRIES)");
        }
    }
    Ok(())
}

// ------------------------------------------------------------------------------------------------
// tarball (reproducible) and its listing assertion
// ------------------------------------------------------------------------------------------------

/// The time stamped on every archive entry: `SOURCE_DATE_EPOCH` when it is a number, else the commit time of HEAD.
/// `None` outside git without the variable.
pub fn tar_epoch(ctx: &Ctx) -> Option<u64> {
    pick_epoch(
        std::env::var("SOURCE_DATE_EPOCH").ok().as_deref(),
        build_id::git(ctx)
            .args(["log", "-1", "--format=%ct"])
            .output()
            .ok()
            .as_deref(),
    )
}

/// `SOURCE_DATE_EPOCH` wins over the commit time.
pub fn pick_epoch(env: Option<&str>, commit_time: Option<&str>) -> Option<u64> {
    let parse = |s: Option<&str>| s.and_then(|v| v.trim().parse::<u64>().ok());
    parse(env).or_else(|| parse(commit_time))
}

/// The arguments of the `tar` that writes the package archive: sorted names, owner 0/0, a fixed mtime, group and
/// other write bits cleared (a umask of 002 or 022 gives the same bytes) and an empty gzip header (`gzip -n`).
pub fn tar_args(tarball: &Path, parent: &Path, name: &str, epoch: u64) -> Vec<OsString> {
    let mut args: Vec<OsString> = [
        "--sort=name",
        "--owner=0",
        "--group=0",
        "--numeric-owner",
        "--mode=go-w",
    ]
    .iter()
    .map(OsString::from)
    .collect();
    args.push(format!("--mtime=@{epoch}").into());
    args.push("--use-compress-program=gzip -n".into());
    args.push("-cf".into());
    args.push(tarball.into());
    args.push("-C".into());
    args.push(parent.into());
    args.push(name.into());
    args
}

/// Writes `<out>/../flyff-<version>-linux-x86_64.tar.gz` and its `.sha256`; returns the path and the digest.
pub fn make_tarball(
    ctx: &Ctx,
    out: &Path,
    ws_version: &str,
    epoch: u64,
) -> Result<(PathBuf, String)> {
    let parent = out.parent().context("output directory has no parent")?;
    let name = out
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "flyff".to_owned());
    let tarball = parent.join(format!("flyff-{ws_version}-linux-x86_64.tar.gz"));
    Run::new(ctx, "tar")
        .args(tar_args(&tarball, parent, &name, epoch))
        .run()?;
    let sum = hex(&Sha256::digest(std::fs::read(&tarball)?));
    let file = tarball
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    std::fs::write(
        tarball.with_extension("gz.sha256"),
        format!("{sum}  {file}\n"),
    )?;
    Ok((tarball, sum))
}

/// The entries an archive of `out` must hold, sorted: `<name>/`, then `<name>/<rel>` for everything below it
/// (folders with a trailing slash, as `tar` prints them; a symlink is listed without one).
pub fn expected_entries(out: &Path, name: &str) -> Result<Vec<String>> {
    let mut v = vec![format!("{name}/")];
    for entry in walkdir::WalkDir::new(out).min_depth(1) {
        let entry = entry.with_context(|| format!("walk {}", out.display()))?;
        let rel = entry
            .path()
            .strip_prefix(out)
            .unwrap_or(entry.path())
            .to_string_lossy()
            .into_owned();
        v.push(if entry.file_type().is_dir() {
            format!("{name}/{rel}/")
        } else {
            format!("{name}/{rel}")
        });
    }
    v.sort();
    Ok(v)
}

/// One line of `tar -tv` (GNU): `perms owner/group size date time name [-> target]`.
pub fn parse_verbose_line(line: &str) -> Option<(&str, &str, &str)> {
    let mut rest = line.trim_start();
    let mut fields = Vec::with_capacity(5);
    for _ in 0..5 {
        let end = rest.find(' ')?;
        fields.push(&rest[..end]);
        rest = rest[end..].trim_start_matches(' ');
    }
    let name = if fields[0].starts_with('l') {
        rest.split(" -> ").next().unwrap_or(rest)
    } else {
        rest
    };
    Some((fields[0], fields[1], name))
}

/// What the listing assertion found.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ListingReport {
    /// Entries in the archive.
    pub entries: usize,
}

/// The listing assertion: the sorted names of the archive equal the sorted entries of the package folder (so every
/// path lies below `<name>/` and nothing is missing or extra), every entry is owned by 0/0 and `<name>/flyff` has mode
/// 0755. `names` is `tar --quoting-style=literal -tzf`, `verbose` the same with `-v`.
pub fn check_listing(
    name: &str,
    expected: &[String],
    names: &[String],
    verbose: &str,
) -> Result<ListingReport> {
    let mut got: Vec<&String> = names.iter().collect();
    got.sort();
    let want: BTreeSet<&String> = expected.iter().collect();
    let have: BTreeSet<&String> = got.iter().copied().collect();
    if have.len() != got.len() {
        bail!("the archive lists an entry twice");
    }
    let missing: Vec<&&String> = want.difference(&have).take(10).collect();
    let extra: Vec<&&String> = have.difference(&want).take(10).collect();
    if !missing.is_empty() || !extra.is_empty() {
        bail!(
            "the archive does not match the package folder: missing {missing:?}, extra {extra:?}"
        );
    }
    let mut seen_exe = false;
    for line in verbose.lines().filter(|l| !l.trim().is_empty()) {
        let (perms, owner, path) = parse_verbose_line(line)
            .with_context(|| format!("cannot read the tar line {line:?}"))?;
        if owner != "0/0" {
            bail!("{path} is owned by {owner}, not 0/0");
        }
        if path == format!("{name}/flyff") {
            seen_exe = true;
            if perms != "-rwxr-xr-x" {
                bail!("{path} has mode {perms}, not -rwxr-xr-x (0755)");
            }
        }
    }
    if !seen_exe {
        bail!("{name}/flyff is not in the archive");
    }
    Ok(ListingReport {
        entries: names.len(),
    })
}

/// Lists the archive with `tar` and runs [`check_listing`] against the package folder.
pub fn verify_tarball(ctx: &Ctx, tarball: &Path, out: &Path) -> Result<ListingReport> {
    let name = out
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "flyff".to_owned());
    let names = Run::new(ctx, "tar")
        .args(["--quoting-style=literal", "-tzf"])
        .arg(tarball)
        .output()?;
    let verbose = Run::new(ctx, "tar")
        .args(["--quoting-style=literal", "-tvzf"])
        .arg(tarball)
        .output()?;
    let names: Vec<String> = names.lines().map(str::to_owned).collect();
    check_listing(&name, &expected_entries(out, &name)?, &names, &verbose)
}

// ------------------------------------------------------------------------------------------------
// main entry
// ------------------------------------------------------------------------------------------------

/// Runs `cargo xtask dist`.
pub fn run(ctx: &Ctx, args: &Args) -> Result<()> {
    // Absolute paths: child processes run in the repository root, not in the caller's directory.
    let out = std::path::absolute(args.out.clone().unwrap_or_else(|| ctx.path("dist/flyff")))
        .context("resolve the output directory")?;
    let total =
        7 + usize::from(args.copy_resource) + usize::from(args.prepare) + usize::from(args.tar);
    let mut n = 0;
    let mut step = |name: &str| {
        n += 1;
        banner("dist", n, total, name);
    };

    step("preflight");
    // The cheap check first: a dirty or git-less tree is refused before any tool is probed or anything is built.
    let id = release_identity(ctx, args.require_clean)?;
    let rows = tools::check_all(ctx);
    let required_ok = rows
        .iter()
        .filter(|r| r.required)
        .all(|r| r.status == tools::Status::Ok);
    if !required_ok {
        tools::print_table(&rows);
        bail!("required tools are missing (see `cargo xtask tools check`)");
    }
    println!(
        "    build id {id}, target {}, output {}",
        args.target,
        out.display()
    );
    if id.ends_with(".dirty") {
        println!("    warning: building from a dirty tree");
    }
    let resource = args.resource.clone().or_else(|| {
        std::env::var_os("FLYFF_RESOURCE")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    });

    step("gen --check");
    gen_lint::run(ctx, true)?;
    gen_proto::gen_if_available(ctx, true)?;

    let web_present = ctx.path("web/package.json").exists();
    step("build-wasm");
    if args.skip_web || !web_present {
        println!(
            "    skipped ({})",
            if args.skip_web {
                "--skip-web"
            } else {
                "web/ does not exist yet"
            }
        );
    } else {
        build_wasm::run(ctx, &build_wasm::Args::default())?;
    }
    step("build-web");
    if args.skip_web || !web_present {
        println!(
            "    skipped ({})",
            if args.skip_web {
                "--skip-web"
            } else {
                "web/ does not exist yet"
            }
        );
    } else {
        build_web::run(ctx, &build_web::Args::default())?;
    }

    // The folder rust-embed embeds (compile-time): the real build when it exists, else a placeholder.
    let real_web = ctx.path("web/dist");
    let (web_dir, web_kind) = if real_web.join("index.html").exists() {
        (real_web, "web/dist")
    } else {
        (ensure_placeholder_web(ctx)?, "placeholder page")
    };
    let fingerprint = dir_fingerprint(&web_dir)?;
    println!(
        "    embedding {web_kind} ({}, fingerprint {fingerprint})",
        web_dir.display()
    );

    step("build the static server");
    let remap = format!(
        "--remap-path-prefix={}=/flyff\u{1f}--remap-path-prefix={}=/cargo",
        ctx.root.display(),
        std::env::var("CARGO_HOME")
            .unwrap_or_else(|_| format!("{}/.cargo", std::env::var("HOME").unwrap_or_default()))
    );
    let lines = Run::new(ctx, "cargo")
        .args([
            "build",
            "-p",
            "flyff-server",
            "--bin",
            "flyff",
            "--profile",
            "dist",
            "--features",
            "embed-web",
            "--locked",
            "--target",
        ])
        .arg(&args.target)
        .arg("--message-format=json-render-diagnostics")
        .env("FLYFF_BUILD_ID", &id)
        .env("FLYFF_TARGET", &args.target)
        .env("FLYFF_PROFILE", "dist")
        .env("FLYFF_WEB_DIST_DIR", &web_dir)
        .env("FLYFF_WEB_FINGERPRINT", &fingerprint)
        .env("CARGO_ENCODED_RUSTFLAGS", remap)
        .stream_stdout()?;
    let binary = lines
        .iter()
        .filter_map(|l| serde_json::from_str::<serde_json::Value>(l).ok())
        .filter(|v| {
            v["reason"] == "compiler-artifact"
                && v["target"]["name"] == "flyff"
                && v["executable"].is_string()
        })
        .filter_map(|v| v["executable"].as_str().map(PathBuf::from))
        .next_back()
        .context("cargo did not report the flyff executable")?;
    // A build step that dirtied the tree (or a HEAD that moved) must not go unnoticed.
    recheck_identity(ctx, &id, args.require_clean)?;

    step("verify the binary");
    let bytes = std::fs::read(&binary).with_context(|| format!("read {}", binary.display()))?;
    let report = inspect_elf(&bytes)?;
    println!(
        "    {} ({:.1} MiB): x86_64={}, PT_INTERP={}, DT_NEEDED={}",
        binary.display(),
        bytes.len() as f64 / 1_048_576.0,
        report.x86_64,
        report.has_interp,
        report.needed
    );
    if args.target.contains("musl") && !report.is_static() {
        bail!(
            "the binary is not fully static (PT_INTERP={}, DT_NEEDED={})",
            report.has_interp,
            report.needed
        );
    }
    if let Ok(ldd) = Run::new(ctx, "ldd").arg(&binary).capture() {
        println!(
            "    ldd: {}",
            format!("{}{}", ldd.1, ldd.2).trim().replace('\n', " | ")
        );
    }
    let version_out = std::process::Command::new(&binary)
        .arg("version")
        .output()
        .context("run `flyff version`")?;
    let version_line = String::from_utf8_lossy(&version_out.stdout)
        .trim()
        .to_owned();
    println!("    {version_line}");
    if !version_out.status.success() || !version_line.contains(&id) {
        bail!("`flyff version` did not print the expected build id {id}: {version_line:?}");
    }
    if args.require_clean {
        assert_not_dirty("`flyff version`", &version_line)?;
    }
    // The size is reported above; the 40 MiB budget of Plan/02 §8.8 was
    // dropped by the owner on 2026-10-29.

    step("assemble the package");
    std::fs::create_dir_all(&out).with_context(|| format!("create {}", out.display()))?;
    let dest_bin = out.join("flyff");
    let tmp_bin = out.join(".flyff.new");
    std::fs::copy(&binary, &tmp_bin)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&tmp_bin, std::fs::Permissions::from_mode(0o755))?;
    }
    std::fs::rename(&tmp_bin, &dest_bin)?;
    let ws_version = build_id::workspace_version(ctx)?;
    std::fs::write(
        out.join("README.txt"),
        render_template(include_str!("../../templates/dist/README.txt"), &id),
    )?;
    std::fs::write(
        out.join("flyff.service.example"),
        include_str!("../../templates/dist/flyff.service.example"),
    )?;
    std::fs::copy(
        ctx.path("crates/flyff-server/assets/flyff.toml.example"),
        out.join("flyff.toml.example"),
    )?;
    let npc = assemble_npc_scripts(ctx, &out, &id)?;
    let guide = copy_admin_guide(ctx, &out)?;
    let proto = version_line
        .split("proto ")
        .nth(1)
        .and_then(|s| s.split([',', ')']).next())
        .unwrap_or("unknown")
        .to_owned();
    std::fs::write(
        out.join("VERSION"),
        format!("{id}\n{proto}\n{}\n", args.target),
    )?;
    let crates = write_licenses(ctx, &out, &args.target)?;
    verify_package_entries(&out, false)?;
    if args.require_clean {
        let first = std::fs::read_to_string(out.join("VERSION"))?
            .lines()
            .next()
            .unwrap_or_default()
            .to_owned();
        assert_not_dirty("VERSION line 1", &first)?;
        if first != id {
            bail!("VERSION line 1 is {first:?}, not the build id {id}");
        }
    }
    println!(
        "    {} written: {} ({npc} scripts, {guide} admin guide files, {crates} third-party crates; v{ws_version})",
        out.display(),
        PACKAGE_ENTRIES.join(", ")
    );

    if args.copy_resource {
        step("copy the Resource folder");
        let Some(res) = resource.as_deref() else {
            bail!("--copy-resource needs --resource DIR or FLYFF_RESOURCE")
        };
        if !crate::cmd::doctor::classify_tree(Some(res.as_os_str()), "Masquerade.prj")
            .eq(&crate::cmd::doctor::TreeState::Valid)
        {
            bail!(
                "{} is not a Resource folder (no Masquerade.prj)",
                res.display()
            );
        }
        println!(
            "    copying {} -> {} ...",
            res.display(),
            out.join("Resource").display()
        );
        let r = copy_resource(res, &out.join("Resource"))?;
        println!(
            "    Resource: {} files copied ({:.1} MiB), {} unchanged, {} excluded (*.exe *.dll *.sys *.asi *.lib)",
            r.copied,
            r.bytes as f64 / 1_048_576.0,
            r.unchanged,
            r.excluded
        );
        verify_package_entries(&out, true)?;
    }

    if args.prepare {
        step("prepare the derived assets");
        let packaged = out.join("Resource");
        let res = if args.copy_resource {
            Some(packaged.as_path())
        } else {
            resource.as_deref()
        };
        let Some(res) = res else {
            bail!("--prepare needs --resource DIR (or FLYFF_RESOURCE)")
        };
        let mut cmd = std::process::Command::new(&dest_bin);
        cmd.arg("prepare")
            .arg("--home")
            .arg(&out)
            .arg("--resource")
            .arg(res);
        println!(
            "$ {} prepare --home {} --resource {}",
            dest_bin.display(),
            out.display(),
            res.display()
        );
        let status = cmd.status().context("run `flyff prepare`")?;
        if !status.success() {
            bail!("`flyff prepare` failed with {status}");
        }
    }

    if args.tar {
        step("tarball");
        let epoch = tar_epoch(ctx).unwrap_or_else(|| {
            println!(
                "    note: no commit time and no SOURCE_DATE_EPOCH; the archive entries are stamped with 0"
            );
            0
        });
        let (tarball, sum) = make_tarball(ctx, &out, &ws_version, epoch)?;
        let listing = verify_tarball(ctx, &tarball, &out)?;
        println!(
            "    {} ({sum}); {} entries, all below {}/, owner 0/0, flyff mode 0755, mtime {epoch}",
            tarball.display(),
            listing.entries,
            out.file_name()
                .map_or_else(|| "flyff".to_owned(), |n| n.to_string_lossy().into_owned())
        );
    }
    println!("dist: OK -> {}", out.display());
    Ok(())
}

/// The operator guide of the admin console (`docs/admin-console.md`, Plan/25 WP-ADMIN-32) and its screenshots
/// (`docs/shots/admin-guide-*.png`) go into the package as `docs/`, so the relative image paths of the guide keep working and the
/// "?" help of the console and `README.txt` can name a file that is really there. Returns the number of files copied.
fn copy_admin_guide(ctx: &Ctx, out: &Path) -> Result<usize> {
    let guide = ctx.path("docs/admin-console.md");
    if !guide.is_file() {
        return Ok(0);
    }
    let docs = out.join("docs");
    std::fs::create_dir_all(docs.join("shots"))?;
    std::fs::copy(&guide, docs.join("admin-console.md"))?;
    let mut copied = 1;
    let shots = ctx.path("docs/shots");
    if shots.is_dir() {
        for entry in std::fs::read_dir(&shots)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with("admin-guide-") && name.ends_with(".png") {
                std::fs::copy(entry.path(), docs.join("shots").join(&name))?;
                copied += 1;
            }
        }
    }
    Ok(copied)
}
