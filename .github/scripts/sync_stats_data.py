#!/usr/bin/env python3
"""Generate vle-ops-8k4m/stats.json with BJT daily throughput, aging, domain breakdown, and candidate+merged contributors."""
from __future__ import annotations

import json
import os
import re
import time
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

REPO = "vision-last-exam/vision-last-exam"
MAINTAINERS = {"YihDu", "bijiaxihh", "tongxuluo"}
REVERTED_PRS = {7, 9, 11, 45, 105, 140, 146, 196, 209}
DOMAINS = ("phys", "med", "bio", "ind", "geo", "trans", "sport", "game", "music", "art", "comm", "forensics")
TASK_ID_RE = re.compile(r"\b(phys|med|bio|ind|geo|trans|sport|game|music|art|comm|forensics)-[a-z0-9-]+\b", re.I)


def get_json(url: str, hdrs: dict[str, str]) -> object:
    last_err: Exception | None = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers=hdrs)
            with urllib.request.urlopen(req, timeout=35) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as exc:
            last_err = exc
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"GET failed for {url}: {last_err}")


def get_all(url: str, hdrs: dict[str, str]) -> list[dict]:
    out: list[dict] = []
    for page in range(1, 20):
        sep = "&" if "?" in url else "?"
        batch = get_json(f"{url}{sep}per_page=100&page={page}", hdrs)
        if not isinstance(batch, list) or not batch:
            break
        out.extend(batch)
        if len(batch) < 100:
            break
    return out


def cat(p: dict) -> str:
    L = {l["name"] for l in p.get("labels", [])}
    t = (p.get("title") or "").lower()
    if "infra" in L or t.startswith("[infra]"):
        return "infra"
    if "task-fix" in L or t.startswith("[fix]") or t.startswith("fix("):
        return "task-fix"
    if "new-task" in L or t.startswith("[task]"):
        return "new-task"
    return "other"


def infer_domain(p: dict) -> str:
    m = TASK_ID_RE.search(p.get("title") or "")
    return m.group(1).lower() if m else ""


def main() -> int:
    for k in ("http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY"):
        if os.environ.get(k):
            os.environ[k] = os.environ[k].strip()

    token = (os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN") or "").strip()
    if not token:
        raise RuntimeError("GH_TOKEN or GITHUB_TOKEN is required")
    hdrs = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "User-Agent": "vle-stats-sync"}

    all_prs = get_all(f"https://api.github.com/repos/{REPO}/pulls?state=all", hdrs)
    merged = [p for p in all_prs if p.get("merged_at")]
    closed_unmerged = [p for p in all_prs if p["state"] == "closed" and not p.get("merged_at")]
    opened = [p for p in all_prs if p["state"] == "open"]

    BJT = timezone(timedelta(hours=8))

    def to_bjt_date(ts: str) -> str:
        return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(BJT).strftime("%Y-%m-%d")

    today_bjt = datetime.now(BJT).strftime("%Y-%m-%d")
    daily_c: Counter[str] = Counter()
    daily_m: Counter[str] = Counter()
    daily_x: Counter[str] = Counter()
    for p in all_prs:
        daily_c[to_bjt_date(p["created_at"])] += 1
        if p.get("merged_at"):
            daily_m[to_bjt_date(p["merged_at"])] += 1
        elif p["state"] == "closed" and p.get("closed_at"):
            daily_x[to_bjt_date(p["closed_at"])] += 1

    all_dates = sorted(set(daily_c) | set(daily_m) | set(daily_x))
    daily = [
        {"date": d, "created": daily_c.get(d, 0), "merged": daily_m.get(d, 0), "closed": daily_x.get(d, 0), "partial": d == today_bjt}
        for d in all_dates
    ]

    now_utc = datetime.now(timezone.utc)
    waiting_since_map: dict[int, str] = {}
    try:
        gql = """
        query($cursor: String) {
          repository(owner: "vision-last-exam", name: "vision-last-exam") {
            pullRequests(states: OPEN, first: 100, after: $cursor) {
              pageInfo { hasNextPage endCursor }
              nodes {
                number
                timelineItems(itemTypes: [LABELED_EVENT], last: 30) {
                  nodes { ... on LabeledEvent { createdAt label { name } } }
                }
              }
            }
          }
        }
        """
        cursor = None
        for _ in range(10):
            body = json.dumps({"query": gql, "variables": {"cursor": cursor}}).encode("utf-8")
            req = urllib.request.Request("https://api.github.com/graphql", data=body, headers={**hdrs, "Content-Type": "application/json"}, method="POST")
            with urllib.request.urlopen(req, timeout=35) as r:
                res = json.loads(r.read().decode("utf-8"))
            pr_conn = ((res.get("data") or {}).get("repository") or {}).get("pullRequests") or {}
            for node in pr_conn.get("nodes") or []:
                evs = [
                    ev["createdAt"]
                    for ev in ((node.get("timelineItems") or {}).get("nodes") or [])
                    if ev and (ev.get("label") or {}).get("name") == "waiting-on-reviewer" and ev.get("createdAt")
                ]
                if evs:
                    waiting_since_map[node["number"]] = max(evs)
            pi = pr_conn.get("pageInfo") or {}
            if not pi.get("hasNextPage"):
                break
            cursor = pi.get("endCursor")
    except Exception:
        pass

    open_status: Counter[str] = Counter()

    def _age_bucket(h: float) -> str:
        if h < 24:
            return "lt1d"
        if h < 48:
            return "d1_2"
        if h < 72:
            return "d2_3"
        return "ge3d"

    aging_wait: Counter[str] = Counter()
    aging_idle: Counter[str] = Counter()
    aging_by_rev = defaultdict(lambda: {"total": 0, "ge1d": 0, "ge2d": 0, "ge3d": 0, "idle_ge1d": 0, "idle_ge2d": 0, "oldest_h": 0.0})
    aging_list = []

    open_candidates = []
    for p in opened:
        L = {l["name"] for l in p.get("labels", [])}
        if p.get("draft"):
            open_status["draft"] += 1
        elif "infra" in L:
            open_status["infra"] += 1
        elif "design-todo" in L:
            open_status["design_todo"] += 1
        elif "v0.2-candidate" in L:
            open_status["v02_candidate"] += 1
            if cat(p) == "new-task":
                open_candidates.append(p)
        elif "ready-to-merge" in L:
            open_status["ready_to_merge"] += 1
        elif "waiting-on-reviewer" in L:
            open_status["waiting_reviewer"] += 1
            if "new-task" in L:
                w_str = waiting_since_map.get(p["number"]) or p["created_at"]
                w_dt = datetime.fromisoformat(w_str.replace("Z", "+00:00"))
                u_dt = datetime.fromisoformat(p["updated_at"].replace("Z", "+00:00"))
                wait_h = max(0.0, (now_utc - w_dt).total_seconds() / 3600.0)
                idle_h = max(0.0, (now_utc - u_dt).total_seconds() / 3600.0)
                aging_wait[_age_bucket(wait_h)] += 1
                aging_idle[_age_bucket(idle_h)] += 1
                revs = [r["login"] for r in p.get("requested_reviewers", []) if r.get("login")]
                for r in revs:
                    rd = aging_by_rev[r]
                    rd["total"] += 1
                    if wait_h >= 24:
                        rd["ge1d"] += 1
                    if wait_h >= 48:
                        rd["ge2d"] += 1
                    if wait_h >= 72:
                        rd["ge3d"] += 1
                    if idle_h >= 24:
                        rd["idle_ge1d"] += 1
                    if idle_h >= 48:
                        rd["idle_ge2d"] += 1
                    if wait_h > rd["oldest_h"]:
                        rd["oldest_h"] = wait_h
                aging_list.append({
                    "number": p["number"],
                    "title": p["title"],
                    "url": p["html_url"],
                    "wait_days": round(wait_h / 24.0, 1),
                    "idle_days": round(idle_h / 24.0, 1),
                    "waiting_since": w_str,
                    "reviewers": revs,
                })
        elif "waiting-on-author" in L:
            open_status["waiting_author"] += 1
        else:
            open_status["other"] += 1

    aging_list.sort(key=lambda x: (-x["wait_days"], x["number"]))
    review_aging = {
        "total": len(aging_list),
        "by_wait": {k: aging_wait.get(k, 0) for k in ("lt1d", "d1_2", "d2_3", "ge3d")},
        "by_idle": {k: aging_idle.get(k, 0) for k in ("lt1d", "d1_2", "d2_3", "ge3d")},
        "by_reviewer": [
            {
                "login": r,
                "total": d["total"],
                "ge1d": d["ge1d"],
                "ge2d": d["ge2d"],
                "ge3d": d["ge3d"],
                "idle_ge1d": d["idle_ge1d"],
                "idle_ge2d": d["idle_ge2d"],
                "oldest_days": round(d["oldest_h"] / 24.0, 1),
            }
            for r, d in sorted(aging_by_rev.items(), key=lambda kv: (-kv[1]["ge2d"], -kv[1]["ge1d"], -kv[1]["total"], kv[0].lower()))
        ],
        "oldest_prs": aging_list[:15],
    }

    merged_by_cat: Counter[str] = Counter()
    strong_new = 0
    bl_new = 0
    reverted_cnt = 0
    by_author = defaultdict(lambda: {"new_strong": [], "new_bl": [], "task_fix": [], "infra": [], "other": [], "reverted": []})

    for p in merged:
        num = p["number"]
        u = (p.get("user") or {}).get("login", "")
        L = {l["name"] for l in p.get("labels", [])}
        c = cat(p)
        merged_by_cat[c] += 1
        rec = {"number": num, "title": p["title"], "url": p["html_url"], "merged_at": p["merged_at"][:10], "pool": "branch"}
        if num in REVERTED_PRS:
            reverted_cnt += 1
            by_author[u]["reverted"].append(rec)
        elif c == "new-task":
            if "v0.2-borderline" in L:
                bl_new += 1
                by_author[u]["new_bl"].append({**rec, "borderline": True})
            else:
                strong_new += 1
                by_author[u]["new_strong"].append({**rec, "borderline": False})
        elif c == "task-fix":
            by_author[u]["task_fix"].append(rec)
        elif c == "infra":
            by_author[u]["infra"].append(rec)
        else:
            by_author[u]["other"].append(rec)

    # Also include 2/2 approved Open `v0.2-candidate` new-task PRs in candidate contributor progress!
    for p in open_candidates:
        num = p["number"]
        u = (p.get("user") or {}).get("login", "")
        L = {l["name"] for l in p.get("labels", [])}
        rec = {"number": num, "title": p["title"], "url": p["html_url"], "merged_at": p["updated_at"][:10], "pool": "open_candidate"}
        if "v0.2-borderline" in L:
            bl_new += 1
            by_author[u]["new_bl"].append({**rec, "borderline": True})
        else:
            strong_new += 1
            by_author[u]["new_strong"].append({**rec, "borderline": False})

    closed_reason: Counter[str] = Counter()
    for p in closed_unmerged:
        L = {l["name"] for l in p.get("labels", [])}
        if "ai:reject" in L:
            closed_reason["ai_reject"] += 1
        elif "ai:needs-fix" in L:
            closed_reason["ai_needs_fix"] += 1
        else:
            closed_reason["other"] += 1

    # Historical PR counts per domain
    domain_hist = {d: {"open_review": 0, "open_candidate": 0, "branch_candidate": 0, "closed_unmerged": 0} for d in DOMAINS}
    for p in all_prs:
        if cat(p) != "new-task":
            continue
        dk = infer_domain(p)
        if dk not in domain_hist:
            continue
        L = {l["name"] for l in p.get("labels", [])}
        if p.get("merged_at"):
            if p["number"] not in REVERTED_PRS:
                domain_hist[dk]["branch_candidate"] += 1
        elif p["state"] == "open" and not p.get("draft"):
            if "v0.2-candidate" in L:
                domain_hist[dk]["open_candidate"] += 1
            else:
                domain_hist[dk]["open_review"] += 1
        elif p["state"] == "closed":
            domain_hist[dk]["closed_unmerged"] += 1

    new_task_contributors = []
    community_merged = []
    for u, d in by_author.items():
        ns = len(d["new_strong"])
        nb = len(d["new_bl"])
        nt = ns + nb
        tf = len(d["task_fix"])
        inf = len(d["infra"])
        oth = len(d["other"])
        tot = nt + tf + inf + oth
        if nt > 0:
            prs_nt = sorted(d["new_strong"] + d["new_bl"], key=lambda x: x["number"])
            new_task_contributors.append({
                "login": u,
                "strong": ns,
                "borderline": nb,
                "total": nt,
                "prs": prs_nt,
            })
        if tot > 0 and u not in MAINTAINERS:
            community_merged.append({
                "login": u,
                "new_task": nt,
                "new_strong": ns,
                "new_bl": nb,
                "task_fix": tf,
                "infra": inf,
                "other": oth,
                "total": tot,
                "pr_numbers": sorted(
                    r["number"] for k in ("new_strong", "new_bl", "task_fix", "infra", "other") for r in d[k]
                ),
            })

    new_task_contributors.sort(key=lambda x: (-x["total"], -x["strong"], x["login"].lower()))
    community_merged.sort(key=lambda x: (-x["total"], -x["new_task"], x["login"].lower()))

    core_new = {
        "totals": {
            "all": len(all_prs),
            "open": len(opened),
            "merged": len(merged),
            "closed_unmerged": len(closed_unmerged),
            "open_v02_candidates": len(open_candidates),
            "branch_v02_candidates": (strong_new + bl_new) - len(open_candidates),
            "active_new_tasks": strong_new + bl_new,
            "strong_new_tasks": strong_new,
            "borderline_new_tasks": bl_new,
            "reverted_tasks": reverted_cnt,
            "merged_task_fix": merged_by_cat.get("task-fix", 0),
            "merged_infra": merged_by_cat.get("infra", 0),
            "new_task_ge3_count": sum(1 for x in new_task_contributors if x["total"] >= 3),
            "community_merged_ge3_count": sum(1 for x in community_merged if x["total"] >= 3),
        },
        "daily": daily,
        "open_status": dict(open_status),
        "closed_reason": dict(closed_reason),
        "domain_hist": domain_hist,
        "review_aging": review_aging,
        "new_task_contributors": new_task_contributors,
        "community_merged": community_merged,
    }

    out_path = Path("vle-ops-8k4m/stats.json")
    if out_path.exists():
        try:
            old = json.loads(out_path.read_text(encoding="utf-8"))
            old_core = {k: old.get(k) for k in core_new}
            if old_core == core_new:
                print("No historical stats changes; skip commit.")
                return 0
        except Exception:
            pass

    snapshot = {"generated_at": datetime.now(timezone.utc).isoformat(), **core_new}
    out_path.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Updated {out_path}: {len(all_prs)} PRs, {strong_new + bl_new} v0.2 candidates ({len(open_candidates)} open + {strong_new + bl_new - len(open_candidates)} branch)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
