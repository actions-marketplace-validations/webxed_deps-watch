#!/usr/bin/env python3
"""Re-run a failed ci run when the only problem is a macOS job GitHub never
gave a runner to.

GitHub-hosted macOS arm64 runners can be out of capacity: a queued
``macos-latest`` job is cancelled after ~15 minutes with an empty
``runner_name`` and the annotation "The job was not acquired by Runner of type
hosted even after multiple attempts". The ci run is then marked failed
although every step that actually ran passed.

This script looks at the completed attempt, and if (and only if) the sole
non-successful jobs are such never-started cancels, re-runs the failed jobs
with the GitHub API, waits for the next attempt and repeats — up to
``--max-attempts``. A real test failure, a timeout, a user's cancel or a job
that did run and was cancelled are left alone.

GH_TOKEN needs actions: write and checks: read. Dry run unless --apply.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

NOT_ACQUIRED = "was not acquired by Runner of type hosted"
OK = frozenset({"success", "skipped", "neutral"})


class ApiError(Exception):
    pass


class GitHub:
    def __init__(self, repo: str, token: str | None, api: str = "https://api.github.com"):
        self.base = f"{api.rstrip('/')}/repos/{repo}"
        self.token = token

    def call(self, method: str, path: str):
        req = urllib.request.Request(self.base + path, method=method)
        req.add_header("Accept", "application/vnd.github+json")
        req.add_header("User-Agent", "deps-watch-ci-retry")
        if self.token:
            req.add_header("Authorization", f"Bearer {self.token}")
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read()
        except (urllib.error.URLError, TimeoutError) as error:
            raise ApiError(f"{method} {path}: {error}") from error
        return json.loads(raw) if raw else None

    def run(self, run_id: int) -> dict:
        return self.call("GET", f"/actions/runs/{run_id}")

    def jobs(self, run_id: int, attempt: int) -> list[dict]:
        jobs: list[dict] = []
        page = 1
        while True:
            body = self.call(
                "GET",
                f"/actions/runs/{run_id}/attempts/{attempt}/jobs?per_page=100&page={page}",
            )
            jobs += body["jobs"]
            if not body["jobs"] or len(jobs) >= body["total_count"]:
                return jobs
            page += 1

    def annotations(self, job_id: int) -> list[str]:
        return [
            a.get("message") or ""
            for a in self.call("GET", f"/check-runs/{job_id}/annotations?per_page=100")
        ]

    def rerun_failed(self, run_id: int) -> None:
        self.call("POST", f"/actions/runs/{run_id}/rerun-failed-jobs")


def lost_runner(hub: GitHub, job: dict) -> bool:
    """True for a job GitHub cancelled because no hosted runner ever took it."""
    if job.get("conclusion") != "cancelled" or job.get("runner_name"):
        return False
    return any(NOT_ACQUIRED in note for note in hub.annotations(job["id"]))


def decide(hub: GitHub, jobs: list[dict]) -> tuple[bool, str]:
    lost = []
    for job in jobs:
        if job.get("conclusion") in OK:
            continue
        if lost_runner(hub, job):
            lost.append(job["name"])
            continue
        return False, f"not re-run: {job['name']} ended {job.get('conclusion')}"
    if not lost:
        return False, "not re-run: no job lost its runner"
    return True, "no hosted runner took: " + ", ".join(lost)


def wait_for_attempt(hub: GitHub, run_id: int, attempt: int, poll: float) -> dict:
    while True:
        run = hub.run(run_id)
        if run["run_attempt"] >= attempt and run["status"] == "completed":
            return run
        time.sleep(poll)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--repo", required=True)
    parser.add_argument("--run", type=int, required=True)
    parser.add_argument("--attempt", type=int, required=True)
    parser.add_argument("--max-attempts", type=int, default=3)
    parser.add_argument("--poll", type=float, default=30)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args(argv)
    hub = GitHub(
        args.repo,
        os.environ.get("GH_TOKEN"),
        os.environ.get("GITHUB_API_URL", "https://api.github.com"),
    )
    attempt = args.attempt
    try:
        run = hub.run(args.run)
        while True:
            label = f"run {args.run} attempt {attempt}"
            if run["run_attempt"] != attempt:
                print(f"{label}: attempt {run['run_attempt']} is newer; leaving it")
                return 0
            if run["status"] != "completed" or run.get("conclusion") != "failure":
                print(f"{label}: {run['status']} {run.get('conclusion')}; nothing to do")
                return 0
            rerun, reason = decide(hub, hub.jobs(args.run, attempt))
            print(f"{label}: {reason}")
            if not rerun:
                return 0
            if attempt >= args.max_attempts:
                print(
                    f"::warning::{label}: no hosted macOS runner after {attempt} attempts; "
                    "re-run manually with `gh run rerun --failed`"
                )
                return 0
            if not args.apply:
                print(f"{label}: would re-run the failed jobs (dry run)")
                return 0
            hub.rerun_failed(args.run)
            attempt += 1
            print(f"run {args.run}: re-ran the failed jobs as attempt {attempt}; waiting")
            run = wait_for_attempt(hub, args.run, attempt, args.poll)
    except (ApiError, KeyError, ValueError) as error:
        print(f"retry-lost-runner: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
