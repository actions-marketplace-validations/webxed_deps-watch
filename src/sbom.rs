//! SBOM input: treat a CycloneDX or SPDX 2.x JSON document as dependencies.
//!
//! `--sbom FILE` lets a project without manifests (or a CI job that only has a
//! generated SBOM) reuse the full scan: every component/package that carries a
//! supported `purl` becomes a dependency, and the normal registry, advisory and
//! audit passes run over it. Entries without a usable purl are skipped, and
//! purl types the scanner does not know are ignored rather than guessed.

use crate::model::Dep;
use serde_json::Value;
use std::path::Path;

/// Load and parse a CycloneDX or SPDX 2.x JSON document from `path`.
pub fn load(path: &Path) -> Result<Vec<Dep>, String> {
    let text = std::fs::read_to_string(path)
        .map_err(|e| format!("cannot read SBOM {}: {e}", path.display()))?;
    let doc: Value = serde_json::from_str(&text)
        .map_err(|e| format!("SBOM {} is not JSON: {e}", path.display()))?;
    let deps = parse(&doc);
    if deps.is_empty() {
        return Err(format!(
            "SBOM {} has no components or packages with a supported purl and a version",
            path.display()
        ));
    }
    Ok(deps)
}

/// Extract dependencies from a parsed CycloneDX or SPDX 2.x JSON document.
///
/// SPDX is detected by its `spdxVersion` field; anything else is read as
/// CycloneDX `components`, so existing documents keep their exact behavior.
pub fn parse(doc: &Value) -> Vec<Dep> {
    let mut out = Vec::new();
    if doc.get("spdxVersion").and_then(|v| v.as_str()).is_some() {
        if let Some(packages) = doc.get("packages").and_then(|p| p.as_array()) {
            for package in packages {
                if let Some(dep) = package_dep(package) {
                    out.push(dep);
                }
            }
        }
    } else if let Some(components) = doc.get("components").and_then(|c| c.as_array()) {
        for component in components {
            if let Some(dep) = component_dep(component) {
                out.push(dep);
            }
        }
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
    Some(sbom_dep(ecosystem, name, version))
}

/// One SPDX package → one dependency, when an external reference carries a
/// supported purl. The purl version wins; a purl without a version falls back
/// to the package's `versionInfo`.
fn package_dep(package: &Value) -> Option<Dep> {
    let refs = package.get("externalRefs")?.as_array()?;
    for reference in refs {
        let Some(locator) = reference.get("referenceLocator").and_then(|l| l.as_str()) else {
            continue;
        };
        if let Some((ecosystem, name, version)) = parse_purl(locator) {
            return Some(sbom_dep(ecosystem, name, version));
        }
        if let Some((ecosystem, name, None)) = purl_parts(locator)
            && let Some(version) = package.get("versionInfo").and_then(|v| v.as_str())
            && !version.is_empty()
        {
            return Some(sbom_dep(ecosystem, name, version.to_string()));
        }
    }
    None
}

fn sbom_dep(ecosystem: &'static str, name: String, version: String) -> Dep {
    Dep {
        ecosystem,
        name,
        current: version,
        file: "<sbom>".to_string(),
        indirect: false,
        alias: None,
        dev: None,
    }
}

/// Split a purl into `(ecosystem, package name, version)`.
///
/// A component without a version is skipped, because no registry lookup can
/// be made for it.
fn parse_purl(purl: &str) -> Option<(&'static str, String, String)> {
    let (ecosystem, name, version) = purl_parts(purl)?;
    Some((ecosystem, name, version?))
}

/// Split a purl into ecosystem, name and an optional version.
///
/// The inverse of [`crate::model::purl`] for the ecosystems the scanner knows:
/// npm keeps `@scope/name`, maven rebuilds `group:artifact`, and Go keeps the
/// full `host/path`. Qualifiers and subpath are stripped before the version
/// split so an `@` inside a qualifier cannot pose as a version.
fn purl_parts(purl: &str) -> Option<(&'static str, String, Option<String>)> {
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
    let rest = rest.split(['?', '#']).next().unwrap_or(rest);
    let (path, version) = match rest.rsplit_once('@') {
        Some((path, version)) => (path, Some(version)),
        None => (rest, None),
    };
    let version = version.filter(|v| !v.is_empty()).map(str::to_string);
    if path.is_empty() {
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
    Some((ecosystem, name, version))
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

    fn spdx(packages: Value) -> Value {
        serde_json::json!({ "spdxVersion": "SPDX-2.3", "packages": packages })
    }

    fn spdx_pkg(name: &str, version: &str, purl: Option<&str>) -> Value {
        let mut pkg = serde_json::json!({ "name": name });
        if !version.is_empty() {
            pkg["versionInfo"] = serde_json::json!(version);
        }
        if let Some(purl) = purl {
            pkg["externalRefs"] = serde_json::json!([{
                "referenceCategory": "PACKAGE-MANAGER",
                "referenceType": "purl",
                "referenceLocator": purl,
            }]);
        }
        pkg
    }

    #[test]
    fn spdx_packages_with_a_purl_become_deps() {
        let deps = parse(&spdx(serde_json::json!([
            spdx_pkg("serde", "1.0.150", Some("pkg:cargo/serde@1.0.150")),
            spdx_pkg("rails", "7.0.0", Some("pkg:gem/rails@7.0.0")),
            spdx_pkg(
                "commons-lang3",
                "3.14.0",
                Some("pkg:maven/org.apache.commons/commons-lang3@3.14.0"),
            ),
        ])));
        assert_eq!(deps.len(), 3);
        let find = |eco: &str, name: &str| {
            deps.iter()
                .find(|d| d.ecosystem == eco && d.name == name)
                .unwrap_or_else(|| panic!("{eco}/{name} missing"))
                .current
                .clone()
        };
        assert_eq!(find("cargo", "serde"), "1.0.150");
        assert_eq!(find("ruby", "rails"), "7.0.0");
        assert_eq!(find("maven", "org.apache.commons:commons-lang3"), "3.14.0");
        assert!(deps.iter().all(|d| d.file == "<sbom>"));
    }

    #[test]
    fn spdx_purl_version_wins_over_version_info() {
        let deps = parse(&spdx(serde_json::json!([spdx_pkg(
            "serde",
            "9.9.9",
            Some("pkg:cargo/serde@1.0.150")
        ),])));
        assert_eq!(deps[0].current, "1.0.150");
    }

    #[test]
    fn spdx_version_info_fills_a_purl_without_version() {
        let deps = parse(&spdx(serde_json::json!([spdx_pkg(
            "serde",
            "1.0.150",
            Some("pkg:cargo/serde")
        ),])));
        assert_eq!(
            (
                deps[0].ecosystem,
                deps[0].name.as_str(),
                deps[0].current.as_str()
            ),
            ("cargo", "serde", "1.0.150")
        );
    }

    #[test]
    fn spdx_packages_without_a_usable_purl_are_skipped() {
        let deps = parse(&spdx(serde_json::json!([
            spdx_pkg("no-purl", "1.0.0", None),
            spdx_pkg("no-version", "", Some("pkg:cargo/serde")),
            spdx_pkg("unknown", "1.0.0", Some("pkg:conan/zlib@1.2.13")),
            spdx_pkg("empty-version", "", Some("pkg:cargo/serde@")),
        ])));
        assert!(deps.is_empty());
    }

    #[test]
    fn spdx_dedups_packages_with_the_same_purl() {
        let deps = parse(&spdx(serde_json::json!([
            spdx_pkg("serde", "1.0.150", Some("pkg:cargo/serde@1.0.150")),
            spdx_pkg("serde-copy", "1.0.150", Some("pkg:cargo/serde@1.0.150")),
        ])));
        assert_eq!(deps.len(), 1);
    }

    #[test]
    fn spdx_needs_the_spdx_version_marker() {
        let doc = serde_json::json!({
            "packages": [spdx_pkg("serde", "1.0.150", Some("pkg:cargo/serde@1.0.150"))],
        });
        assert!(parse(&doc).is_empty());
    }

    #[test]
    fn spdx_non_purl_references_are_ignored() {
        let mut pkg = spdx_pkg("serde", "1.0.150", Some("pkg:cargo/serde@1.0.150"));
        pkg["externalRefs"].as_array_mut().unwrap().insert(
            0,
            serde_json::json!({
                "referenceCategory": "OTHER",
                "referenceType": "url",
                "referenceLocator": "https://example.com/serde",
            }),
        );
        let deps = parse(&spdx(serde_json::json!([pkg])));
        assert_eq!(deps[0].current, "1.0.150");
    }

    #[test]
    fn purl_qualifiers_cannot_pose_as_a_version() {
        assert!(parse_purl("pkg:cargo/serde?repository_url=git@host").is_none());
        assert_eq!(
            parse_purl("pkg:cargo/serde@1.0.150?repository_url=git@host"),
            Some(("cargo", "serde".to_string(), "1.0.150".to_string()))
        );
    }
}
