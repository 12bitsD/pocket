from __future__ import annotations

import json
from pathlib import Path
import subprocess

BITS_TARGETS = (".",)
BITS_CHECKS = (
    (
        "bits-baseline",
        (
            "check",
            *BITS_TARGETS,
            "--config",
            "bits.toml",
            "--baseline",
            "bits-baseline.json",
            "--format",
            "compact",
        ),
    ),
    (
        "bits-diff",
        (
            "check",
            "--diff",
            "--commit",
            "origin/main",
            "--config",
            "bits.toml",
            "--format",
            "compact",
        ),
    ),
)
COVERED_SUFFIXES = (".py", ".js", ".mjs", ".ts", ".tsx", ".rs", ".go")


def run_bits_gate(root: Path, finding_cls) -> list:
    proc = subprocess.run(
        ["bits", "style", "report", *BITS_TARGETS, "--config", "bits.toml"],
        cwd=root,
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        msg = "bits report failed: " + proc.stderr
        return [finding_cls("bits", ".", msg)]
    report = json.loads(proc.stdout)
    findings = check_bits_summary(report.get("summary") or dict(), finding_cls)
    skipped = report.get("unsupported", ())
    findings.extend(check_skipped_sources(skipped, finding_cls))
    for item in report.get("results", ()):
        findings.append(classify_bits_item(item, finding_cls))
    findings.extend(run_bits_checks(root, finding_cls))
    return findings


def run_bits_checks(root: Path, finding_cls) -> list:
    findings = []
    for cmd_tag, args in BITS_CHECKS:
        sub = subprocess.run(
            ["bits", "style", *args],
            cwd=root,
            capture_output=True,
            text=True,
            check=False,
        )
        if sub.returncode != 0:
            msg = sub.stdout.strip() or sub.stderr.strip()
            findings.append(finding_cls(cmd_tag, ".", msg))
    return findings


def check_bits_summary(summary: dict, finding_cls) -> list:
    findings = []
    for key in ("violations", "scan_errors"):
        if summary.get(key, 0) != 0:
            msg = "%s=%d" % (key, summary[key])
            findings.append(finding_cls("bits", ".", msg))
    return findings


def check_skipped_sources(unsupported: list[str], finding_cls) -> list:
    return [
        finding_cls("bits", path, "covered source file was skipped")
        for path in unsupported
        if path.endswith(COVERED_SUFFIXES)
    ]


def classify_bits_item(item: dict, finding_cls):
    file_path = item.get("file", "")
    rule_id = item.get("rule_id", "")
    severity = item.get("severity", "")
    rng = item.get("range") or dict()
    start = rng.get("start") or dict()
    loc = "%s:%d" % (file_path, start.get("line", 1))
    msg = "%s %s: %s" % (severity, rule_id, item.get("message", ""))
    return finding_cls("bits", loc, msg)
