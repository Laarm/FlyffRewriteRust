//! Every generated artifact of the bundle types (Plan/14 §10.7), as `(path relative to the repository root,
//! content)`: the JSON Schemas (`schemas/data/<bundle>.schema.json` and `manifest.schema.json`), the TypeScript
//! types (`web/src/gen/bundles/*.ts`) and the bundle sample of the web tests (`web/test/fixtures/bundles/`,
//! exported from the synthetic data set of [`super::fixture`]). `cargo xtask gen-data-types` writes them, `--check`
//! (and `cargo xtask gen --check`) compares, and a test of this crate fails when they are stale.

use super::envelope::{ExportOptions, export_all};
use super::fixture::synthetic;
use super::schema::bundle_schemas;
use super::tsgen::generate;

/// The artifacts in a fixed order.
pub fn artifacts() -> Vec<(String, String)> {
    let mut out = Vec::new();
    for (name, doc) in bundle_schemas() {
        let mut text = serde_json::to_string_pretty(&doc).unwrap_or_default();
        text.push('\n');
        out.push((format!("schemas/data/{name}.schema.json"), text));
    }
    for f in generate() {
        out.push((format!("web/src/gen/bundles/{}", f.name), f.text));
    }
    let (g, c, files) = synthetic();
    let opts = ExportOptions {
        server_build: "flyff test-fixture".to_owned(),
    };
    if let Ok(set) = export_all(&g, &c, &files, &opts) {
        for b in &set.bundles {
            let text = String::from_utf8_lossy(&b.json).into_owned() + "\n";
            out.push((format!("web/test/fixtures/bundles/{}.json", b.name), text));
        }
        if let Ok(m) = set.manifest_json() {
            out.push((
                "web/test/fixtures/bundles/manifest.json".to_owned(),
                String::from_utf8_lossy(&m).into_owned() + "\n",
            ));
        }
    }
    out
}
