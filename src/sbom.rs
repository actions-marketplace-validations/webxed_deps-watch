//! CycloneDX input: treat an SBOM's components as dependencies.
//!
//! `--sbom FILE` lets a project without manifests (or a CI job that only has a
//! generated SBOM) reuse the full scan: every component that carries a `purl`
//! with a version becomes a dependency, and the normal registry, advisory and
//! audit passes run over it. Components without a `purl` or a version are
//! skipped, and purl types the scanner does not know are ignored rather than
//! guessed.

use crate::model::Dep;
use serde_json::Value;
use std::path::Path;

/// Load and parse a CycloneDX document from `path`.
pub fn load(path: &Path) -> Result<Vec<Dep>, String> {
    let text = std::fs::read_to_string(path)
        .map_err(|e| format!("cannot read SBOM {}: {e}", path.display()))?;
    let doc: Value = serde_json::from_str(&text)
        .map_err(|e| format!("SBOM {} is not JSON: {e}", path.display()))?;
    let deps = parse(&doc);
    if deps.is_empty() {
        return Err(format!(
            "SBOM {} has no components with a supported purl and a version",
            path.display()
        ));
    }
    Ok(deps)
}

/// Extract dependencies from a parsed CycloneDX document.
pub fn parse(doc: &Value) -> Vec<Dep> {
    let mut out = Vec::new();
    let Some(components) = doc.get("components").and_then(|c| c.as_array()) else {
        return out;
    };
    for component in components {
        let Some(dep) = component_dep(component) else {
            continue;
        };
        out.push(dep);
    }
    out.sort_by(|a, b| {
        a.ecosystem
            .cmp(b.ecosystem)
            .then(a.name.cmp(&b.name))
            .then(a.current.cmp(&b.current))
    });
    out.dedup_by(|a, b| a.ecosystem == b.ecosystem && a.name == b.name && a.current == b.current);
    out
}

fn component_dep(component: &Value) -> Option<Dep> {
    let purl = component.get("purl").and_then(|p| p.as_str())?;
    let (ecosystem, name, version) = parse_purl(purl)?;
    Some(Dep {
        ecosystem,
        name,
        current: version,
        file: "<sbom>".to_string(),
        indirect: false,
        alias: None,
        dev: None,
    })
}

/// Split a purl into `(ecosystem, package name, version)`.
///
/// The inverse of [`crate::model::purl`] for the ecosystems the scanner knows:
/// npm keeps `@scope/name`, maven rebuilds `group:artifact`, and Go keeps the
/// full `host/path`. A component without a version is skipped, because no
/// registry lookup can be made for it.
fn parse_purl(purl: &str) -> Option<(&'static str, String, String)> {
    let rest = purl.strip_prefix("pkg:")?;
    let (kind, rest) = rest.split_once('/')?;
    let ecosystem = match kind {
        "cargo" => "cargo",
        "npm" => "npm",
        "pypi" => "pypi",
        "gem" => "ruby",
        "maven" => "maven",
        "composer" => "composer",
        "nuget" => "nuget",
        "golang" => "go",
        "pub" => "pub",
        _ => return None,
    };
    // The version follows the last `@`; npm scopes are percent-encoded, so an
    // `@` inside the path is not a delimiter.
    let (path, version) = rest.rsplit_once('@')?;
    let version = version.split(['?', '#']).next().unwrap_or(version);
    if version.is_empty() || path.is_empty() {
        return None;
    }
    let (namespace, name) = match path.rsplit_once('/') {
        Some((namespace, name)) => (Some(percent_decode(namespace)), percent_decode(name)),
        None => (None, percent_decode(path)),
    };
    let name = match (kind, namespace) {
        ("npm", Some(scope)) => format!("{scope}/{name}"),
        ("maven", Some(group)) => format!("{group}:{name}"),
        ("golang" | "composer", Some(prefix)) => format!("{prefix}/{name}"),
        (_, Some(_)) => name,
        (_, None) => name,
    };
    Some((ecosystem, name, version.to_string()))
}

/// Decode `%XX` escapes (purl paths percent-encode `@` in npm scopes).
fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
            if let Some(byte) = hex.and_then(|h| u8::from_str_radix(h, 16).ok())
                && byte.is_ascii()
            {
                out.push(byte as char);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i] as char);
        i += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc(components: Value) -> Value {
        serde_json::json!({ "bomFormat": "CycloneDX", "components": components })
    }

    #[test]
    fn parses_supported_purl_types() {
        let deps = parse(&doc(serde_json::json!([
            { "purl": "pkg:cargo/serde@1.0.150" },
            { "purl": "pkg:npm/%40scope/pkg@2.3.4" },
            { "purl": "pkg:pypi/requests@2.31.0" },
            { "purl": "pkg:gem/rails@7.0.0" },
            { "purl": "pkg:maven/org.apache.commons/commons-lang3@3.14.0" },
            { "purl": "pkg:composer/vendor/pkg@1.2.3" },
            { "purl": "pkg:nuget/Newtonsoft.Json@13.0.3" },
            { "purl": "pkg:golang/github.com/foo/bar@v1.2.3" },
            { "purl": "pkg:pub/http@1.2.0" }
        ])));
        let find = |eco: &str, name: &str| {
            deps.iter()
                .find(|d| d.ecosystem == eco && d.name == name)
                .unwrap_or_else(|| panic!("{eco}/{name} missing"))
                .current
                .clone()
        };
        assert_eq!(find("cargo", "serde"), "1.0.150");
        assert_eq!(find("npm", "@scope/pkg"), "2.3.4");
        assert_eq!(find("pypi", "requests"), "2.31.0");
        assert_eq!(find("ruby", "rails"), "7.0.0");
        assert_eq!(find("maven", "org.apache.commons:commons-lang3"), "3.14.0");
        assert_eq!(find("composer", "vendor/pkg"), "1.2.3");
        assert_eq!(find("nuget", "Newtonsoft.Json"), "13.0.3");
        assert_eq!(find("go", "github.com/foo/bar"), "v1.2.3");
        assert_eq!(find("pub", "http"), "1.2.0");
    }

    #[test]
    fn skips_unknown_types_missing_purls_and_versions() {
        let deps = parse(&doc(serde_json::json!([
            { "purl": "pkg:conan/zlib@1.2.13" },
            { "name": "no-purl", "version": "1.0.0" },
            { "purl": "pkg:cargo/no-version" }
        ])));
        assert!(deps.is_empty());
    }

    #[test]
    fn deduplicates_identical_components() {
        let deps = parse(&doc(serde_json::json!([
            { "purl": "pkg:cargo/serde@1.0.150" },
            { "purl": "pkg:cargo/serde@1.0.150" },
            { "purl": "pkg:cargo/serde@1.0.151" }
        ])));
        assert_eq!(deps.len(), 2);
    }

    #[test]
    fn a_document_without_components_is_empty() {
        assert!(parse(&serde_json::json!({ "bomFormat": "CycloneDX" })).is_empty());
    }
}
