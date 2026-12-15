//! Confirm that expected security advisories are closed.
//!
//! A merge or upgrade is verified when every advisory named with
//! `--expect-closed` was present in the previous report (`--against`) and is
//! absent from the current scan. Advisories are matched by id or alias, so a
//! GHSA alias finds a RUSTSEC/CVE finding and vice versa.

use crate::model::Vuln;
use crate::scan::Report;
use std::collections::HashSet;

/// One expected advisory that is no longer reported.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Closed {
    pub id: String,
    /// Packages that carried the advisory in the baseline report.
    pub baseline_packages: Vec<String>,
}

/// One expected advisory that is still reported.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StillOpen {
    pub id: String,
    /// Packages and versions that still carry the advisory.
    pub packages: Vec<String>,
}

/// Result of verifying expected advisories against the current report.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Outcome {
    pub expected: Vec<String>,
    pub closed: Vec<Closed>,
    pub still_open: Vec<StillOpen>,
    pub missing_from_baseline: Vec<String>,
    pub security_errors: usize,
    pub timed_out: bool,
    pub scan_complete: bool,
}

impl Outcome {
    /// True when the scan is complete and every expected advisory was in the
    /// baseline (when one was given) and is gone now.
    pub fn ok(&self) -> bool {
        self.scan_complete && self.still_open.is_empty() && self.missing_from_baseline.is_empty()
    }

    pub fn to_json(&self, project: &str, against: Option<&str>) -> serde_json::Value {
        serde_json::json!({
            "project": project,
            "against": against,
            "ok": self.ok(),
            "expected": self.expected,
            "closed": self.closed.iter().map(|c| serde_json::json!({
                "id": c.id,
                "baseline_packages": c.baseline_packages,
            })).collect::<Vec<_>>(),
            "still_open": self.still_open.iter().map(|o| serde_json::json!({
                "id": o.id,
                "packages": o.packages,
            })).collect::<Vec<_>>(),
            "missing_from_baseline": self.missing_from_baseline,
            "scan_complete": self.scan_complete,
            "security_errors": self.security_errors,
            "timed_out": self.timed_out,
        })
    }

    pub fn to_text(&self, project: &str) -> String {
        let mut out = String::new();
        out.push_str(&format!(
            "verify: {} — {}\n",
            if self.ok() { "ok" } else { "failed" },
            project
        ));
        for closed in &self.closed {
            let baseline = if closed.baseline_packages.is_empty() {
                "no baseline".to_string()
            } else {
                closed.baseline_packages.join(", ")
            };
            out.push_str(&format!("  closed: {} ({baseline})\n", closed.id));
        }
        for open in &self.still_open {
            out.push_str(&format!(
                "  still open: {} ({})\n",
                open.id,
                open.packages.join(", ")
            ));
        }
        for id in &self.missing_from_baseline {
            out.push_str(&format!("  not in baseline: {id}\n"));
        }
        if !self.scan_complete {
            out.push_str(&format!(
                "  scan incomplete: security_errors={}, timed_out={}\n",
                self.security_errors, self.timed_out
            ));
        }
        out.push_str(&format!(
            "  {} expected: {} closed, {} still open, {} missing from baseline\n",
            self.expected.len(),
            self.closed.len(),
            self.still_open.len(),
            self.missing_from_baseline.len()
        ));
        out
    }
}

fn matches(vuln: &Vuln, wanted: &str) -> bool {
    vuln.id.eq_ignore_ascii_case(wanted)
        || vuln
            .aliases
            .iter()
            .any(|alias| alias.eq_ignore_ascii_case(wanted))
}

/// Packages in `report` that carry `wanted` (matched by id or alias).
fn occurrences(report: &Report, wanted: &str) -> Vec<String> {
    let mut out: Vec<String> = report
        .security
        .iter()
        .filter(|finding| finding.vulns.iter().any(|v| matches(v, wanted)))
        .map(|finding| format!("{}:{}@{}", finding.ecosystem, finding.name, finding.current))
        .collect();
    out.sort();
    out.dedup();
    out
}

fn normalize_expected(expected: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in expected {
        let id = raw.trim();
        if id.is_empty() {
            continue;
        }
        if seen.insert(id.to_ascii_uppercase()) {
            out.push(id.to_string());
        }
    }
    out
}

/// Compare `current` against `baseline` (when given) for every expected ID.
pub fn verify(baseline: Option<&Report>, current: &Report, expected: &[String]) -> Outcome {
    let expected = normalize_expected(expected);
    let mut closed = Vec::new();
    let mut still_open = Vec::new();
    let mut missing_from_baseline = Vec::new();
    for id in &expected {
        let open = occurrences(current, id);
        if !open.is_empty() {
            still_open.push(StillOpen {
                id: id.clone(),
                packages: open,
            });
            continue;
        }
        let base = baseline
            .map(|report| occurrences(report, id))
            .unwrap_or_default();
        if baseline.is_some() && base.is_empty() {
            missing_from_baseline.push(id.clone());
            continue;
        }
        closed.push(Closed {
            id: id.clone(),
            baseline_packages: base,
        });
    }
    let scan_complete = !current.timed_out
        && current.security_errors == 0
        && current
            .security_summary
            .as_ref()
            .is_some_and(|summary| !summary.truncated && summary.unchecked() == 0);
    Outcome {
        expected,
        closed,
        still_open,
        missing_from_baseline,
        security_errors: current.security_errors,
        timed_out: current.timed_out,
        scan_complete,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Risk, SecurityFinding, Vuln};
    use crate::scan::{Report, SecuritySummary};

    fn vuln(id: &str, aliases: &[&str]) -> Vuln {
        Vuln {
            id: id.to_string(),
            summary: String::new(),
            aliases: aliases.iter().map(|s| s.to_string()).collect(),
            severity: None,
            fixed: None,
            published: None,
            cvss: None,
            epss: None,
        }
    }

    fn finding(name: &str, vulns: Vec<Vuln>) -> SecurityFinding {
        SecurityFinding {
            ecosystem: "cargo",
            name: name.to_string(),
            current: "1.0.0".to_string(),
            indirect: false,
            dev: Some(false),
            usage: None,
            path: Vec::new(),
            paths: Vec::new(),
            risk: Risk::default(),
            provenance: None,
            vulns,
        }
    }

    fn report(security: Vec<SecurityFinding>, summary: Option<SecuritySummary>) -> Report {
        Report {
            project: ".".to_string(),
            total: 1,
            outdated: Vec::new(),
            security,
            errors: 0,
            lookup_errors: Vec::new(),
            security_errors: 0,
            security_summary: summary,
            timed_out: false,
            unused: Vec::new(),
            usage_complete: true,
            audit: None,
            dependabot: None,
        }
    }

    fn complete_summary() -> Option<SecuritySummary> {
        Some(SecuritySummary {
            targets: 1,
            safe: 1,
            ..SecuritySummary::default()
        })
    }

    #[test]
    fn closed_when_present_in_baseline_and_gone_now() {
        let baseline = report(
            vec![finding("demo", vec![vuln("RUSTSEC-1", &["CVE-2024-1"])])],
            complete_summary(),
        );
        let current = report(Vec::new(), complete_summary());
        let outcome = verify(Some(&baseline), &current, &["CVE-2024-1".to_string()]);
        assert!(outcome.ok(), "{outcome:?}");
        assert_eq!(outcome.closed.len(), 1);
        assert_eq!(outcome.closed[0].id, "CVE-2024-1");
        assert_eq!(
            outcome.closed[0].baseline_packages,
            vec!["cargo:demo@1.0.0"]
        );
        let json = outcome.to_json(".", Some("prev.json"));
        assert_eq!(json["ok"], true);
        assert_eq!(json["closed"][0]["id"], "CVE-2024-1");
        let text = outcome.to_text(".");
        assert!(text.contains("closed: CVE-2024-1"), "{text}");
    }

    #[test]
    fn still_open_matches_by_alias() {
        let baseline = report(
            vec![finding("demo", vec![vuln("RUSTSEC-1", &["GHSA-aaaa"])])],
            complete_summary(),
        );
        let current = report(
            vec![finding("demo", vec![vuln("RUSTSEC-1", &["GHSA-aaaa"])])],
            complete_summary(),
        );
        let outcome = verify(Some(&baseline), &current, &["GHSA-aaaa".to_string()]);
        assert!(!outcome.ok());
        assert_eq!(outcome.still_open.len(), 1);
        assert_eq!(outcome.still_open[0].packages, vec!["cargo:demo@1.0.0"]);
        let json = outcome.to_json(".", Some("prev.json"));
        assert_eq!(json["ok"], false);
        assert_eq!(json["still_open"][0]["id"], "GHSA-aaaa");
        let text = outcome.to_text(".");
        assert!(text.contains("still open: GHSA-aaaa"), "{text}");
    }

    #[test]
    fn id_absent_from_baseline_fails() {
        let baseline = report(Vec::new(), complete_summary());
        let current = report(Vec::new(), complete_summary());
        let outcome = verify(Some(&baseline), &current, &["GHSA-missing".to_string()]);
        assert!(!outcome.ok());
        assert_eq!(outcome.missing_from_baseline, vec!["GHSA-missing"]);
        assert!(
            outcome
                .to_text(".")
                .contains("not in baseline: GHSA-missing")
        );
    }

    #[test]
    fn without_baseline_checks_only_the_current_absence() {
        let current = report(Vec::new(), complete_summary());
        let outcome = verify(None, &current, &["GHSA-a".to_string()]);
        assert!(outcome.ok(), "{outcome:?}");
        assert_eq!(outcome.closed.len(), 1);
        assert!(outcome.closed[0].baseline_packages.is_empty());
        assert_eq!(
            outcome.to_json(".", None)["against"],
            serde_json::Value::Null
        );
    }

    #[test]
    fn incomplete_scan_cannot_confirm_closure() {
        let current = report(
            Vec::new(),
            Some(SecuritySummary {
                targets: 1,
                unknown: 1,
                ..SecuritySummary::default()
            }),
        );
        let outcome = verify(None, &current, &["GHSA-a".to_string()]);
        assert!(!outcome.ok());
        assert!(!outcome.scan_complete);
        assert!(outcome.to_text(".").contains("scan incomplete"));
    }

    #[test]
    fn expected_ids_are_deduplicated() {
        let current = report(Vec::new(), complete_summary());
        let outcome = verify(
            None,
            &current,
            &["GHSA-a".to_string(), " ghsa-a ".to_string(), String::new()],
        );
        assert_eq!(outcome.expected, vec!["GHSA-a"]);
        assert_eq!(outcome.closed.len(), 1);
    }
}
