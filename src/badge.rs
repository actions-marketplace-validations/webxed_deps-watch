//! Badge rendering: a shields-style SVG and the matching endpoint JSON.
//!
//! `--badge out.svg` writes a single self-contained SVG (no network, no
//! JavaScript), and `--badge-json out.json` writes the shields.io endpoint
//! document so a README can point at a published file instead of embedding the
//! SVG inline. Both describe the same scan: the advisory count and, with
//! `--audit`, the audit findings.

use crate::scan::Report;

/// One rendered badge: label, message and fill colour.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Badge {
    pub label: String,
    pub message: String,
    /// CSS colour for the message field.
    pub color: &'static str,
}

const RED: &str = "#e05d44";
const ORANGE: &str = "#fe7d37";
const YELLOW: &str = "#dfb317";
const YELLOW_GREEN: &str = "#97ca00";
const GREEN: &str = "#4c1";
const GREY: &str = "#9f9f9f";
const BLUE: &str = "#007ec6";

/// Build the badge for a finished report.
///
/// The colour follows the worst normalized severity among the advisories; a
/// partial scan (lookup errors, OSV errors or a timeout) is grey, so an
/// incomplete run never advertises "clean".
pub fn from_report(report: &Report) -> Badge {
    let advisories: usize = report.security.iter().map(|f| f.vulns.len()).sum();
    let audit = report.audit.as_ref().map_or(0, |a| a.findings.len());

    let mut parts: Vec<String> = Vec::new();
    if report.security_summary.is_some() {
        parts.push(format!(
            "{advisories} {}",
            plural(advisories, "advisory", "advisories")
        ));
    }
    if report.audit.is_some() {
        parts.push(format!(
            "{audit} audit {}",
            plural(audit, "finding", "findings")
        ));
    }
    if parts.is_empty() {
        parts.push(format!("{} outdated", report.outdated.len()));
    }
    let message = parts.join(" · ");

    let partial = report.errors > 0 || report.security_errors > 0 || report.timed_out;
    let color = if partial {
        GREY
    } else if report.security_summary.is_none() {
        BLUE
    } else {
        severity_color(report)
    };

    Badge {
        label: "deps-watch".to_string(),
        message,
        color,
    }
}

/// Singular/plural form for a whole number.
fn plural(n: usize, one: &'static str, many: &'static str) -> &'static str {
    if n == 1 { one } else { many }
}

/// Colour of the worst advisory, or green when there is none.
fn severity_color(report: &Report) -> &'static str {
    let mut worst = 0u8;
    for finding in &report.security {
        for vuln in &finding.vulns {
            let bucket = crate::security::normalize_severity(vuln.severity.as_deref(), vuln.cvss);
            worst = worst.max(match bucket {
                Some("critical") => 4,
                Some("high") => 3,
                Some("moderate") => 2,
                Some("low") => 1,
                // `none` and unknown severities stay at the bottom: the count
                // is still shown, the colour is not overstated.
                _ => 0,
            });
        }
    }
    match worst {
        4 => RED,
        3 => ORANGE,
        2 => YELLOW,
        1 => YELLOW_GREEN,
        _ => GREEN,
    }
}

/// Escape the five XML-sensitive characters.
fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            other => out.push(other),
        }
    }
    out
}

/// Approximate text width for the 11 px Verdana used by shields.
fn width(text: &str) -> usize {
    text.chars().count() * 7 + 10
}

/// Render a self-contained shields-style SVG.
pub fn svg(badge: &Badge) -> String {
    let label = escape(&badge.label);
    let message = escape(&badge.message);
    let label_w = width(&badge.label);
    let message_w = width(&badge.message);
    let total = label_w + message_w;
    let label_x = label_w / 2;
    let message_x = label_w + message_w / 2;
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{total}\" height=\"20\" role=\"img\" aria-label=\"{label}: {message}\">\n\
         <title>{label}: {message}</title>\n\
         <linearGradient id=\"s\" x2=\"0\" y2=\"100%\"><stop offset=\"0\" stop-color=\"#bbb\" stop-opacity=\".1\"/><stop offset=\"1\" stop-opacity=\".1\"/></linearGradient>\n\
         <clipPath id=\"r\"><rect width=\"{total}\" height=\"20\" rx=\"3\" fill=\"#fff\"/></clipPath>\n\
         <g clip-path=\"url(#r)\"><rect width=\"{label_w}\" height=\"20\" fill=\"#555\"/><rect x=\"{label_w}\" width=\"{message_w}\" height=\"20\" fill=\"{}\"/><rect width=\"{total}\" height=\"20\" fill=\"url(#s)\"/></g>\n\
         <g fill=\"#fff\" text-anchor=\"middle\" font-family=\"Verdana,Geneva,DejaVu Sans,sans-serif\" font-size=\"11\">\n\
         <text x=\"{label_x}\" y=\"15\" fill=\"#010101\" fill-opacity=\".3\">{label}</text><text x=\"{label_x}\" y=\"14\">{label}</text>\n\
         <text x=\"{message_x}\" y=\"15\" fill=\"#010101\" fill-opacity=\".3\">{message}</text><text x=\"{message_x}\" y=\"14\">{message}</text></g>\n\
         </svg>\n",
        badge.color
    )
}

/// Render the shields.io endpoint document (`schemaVersion` 1).
pub fn endpoint_json(badge: &Badge) -> String {
    serde_json::json!({
        "schemaVersion": 1,
        "label": badge.label,
        "message": badge.message,
        "color": badge.color,
    })
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{SecurityFinding, Vuln};

    fn empty_report() -> Report {
        Report {
            project: "proj".to_string(),
            total: 0,
            outdated: Vec::new(),
            security: Vec::new(),
            errors: 0,
            lookup_errors: Vec::new(),
            security_errors: 0,
            security_summary: None,
            timed_out: false,
            unused: Vec::new(),
            usage_complete: true,
            audit: None,
            dependabot: None,
        }
    }

    fn report_with(severity: Option<&str>, audit: bool) -> Report {
        let vuln = Vuln {
            id: "GHSA-x".into(),
            summary: String::new(),
            aliases: vec![],
            severity: severity.map(String::from),
            fixed: None,
            published: None,
            cvss: None,
            epss: None,
        };
        let mut report = empty_report();
        report.security_summary = Some(crate::scan::SecuritySummary::default());
        report.security = vec![SecurityFinding {
            ecosystem: "cargo",
            name: "demo".into(),
            current: "1.0.0".into(),
            indirect: false,
            dev: Some(false),
            vulns: vec![vuln],
            usage: None,
            path: vec![],
            paths: vec![],
            risk: crate::model::Risk::default(),
            provenance: None,
        }];
        if audit {
            report.audit = Some(crate::audit::Report {
                findings: vec![],
                licenses: vec![],
                errors: 0,
                truncated: false,
            });
        }
        report
    }

    #[test]
    fn colour_tracks_the_worst_severity() {
        assert_eq!(
            from_report(&report_with(Some("CRITICAL"), false)).color,
            RED
        );
        assert_eq!(from_report(&report_with(Some("HIGH"), false)).color, ORANGE);
        assert_eq!(
            from_report(&report_with(Some("MODERATE"), false)).color,
            YELLOW
        );
        assert_eq!(
            from_report(&report_with(Some("LOW"), false)).color,
            YELLOW_GREEN
        );
    }

    #[test]
    fn clean_scan_is_green_and_partial_is_grey() {
        let mut report = report_with(None, false);
        report.security.clear();
        assert_eq!(from_report(&report).color, GREEN);

        report.security_errors = 1;
        assert_eq!(from_report(&report).color, GREY);
        assert!(from_report(&report).message.contains("0 advisories"));
    }

    #[test]
    fn message_counts_advisories_and_audit() {
        let badge = from_report(&report_with(Some("HIGH"), true));
        assert!(badge.message.contains("1 advisory"));
        assert!(badge.message.contains("0 audit findings"));
    }

    #[test]
    fn svg_is_escaped_and_carries_the_message() {
        let badge = Badge {
            label: "a&b".into(),
            message: "<x>".into(),
            color: GREEN,
        };
        let svg = svg(&badge);
        assert!(svg.contains("a&amp;b"));
        assert!(svg.contains("&lt;x&gt;"));
        assert!(!svg.contains("a&b"));
        assert!(svg.contains("width=\""));
    }

    #[test]
    fn endpoint_json_is_shields_shaped() {
        let badge = Badge {
            label: "deps-watch".into(),
            message: "0 advisories".into(),
            color: GREEN,
        };
        let doc: serde_json::Value = serde_json::from_str(&endpoint_json(&badge)).unwrap();
        assert_eq!(doc["schemaVersion"], 1);
        assert_eq!(doc["label"], "deps-watch");
        assert_eq!(doc["message"], "0 advisories");
        assert_eq!(doc["color"], GREEN);
    }
}
