#!/usr/bin/env python3
"""Generate vle-ops-8k4m/data.json with full 12-domain, multi-pool, and queue metadata."""
from __future__ import annotations

import base64
import csv
import io
import json
import os
import re
import time
import tomllib
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

REPO = "vision-last-exam/vision-last-exam"
STAGING_BRANCH = "v0.2-candidates"
REVIEWERS = [
    "lijm48",
    "tongxuluo",
    "WangRongsheng",
    "hxwxss",
    "haideraltahan",
    "Qiming-Zhu",
    "joeyyhu",
    "YihDu",
    "bijiaxihh",
    "hongxing-pan",
    "rosierao",
    "satsuki2486441738",
    "ydenisov8",
]
REVIEWER_CAPS: dict[str, int] = {}
DOMAIN_REVIEWERS = {
    "phys": ["lijm48", "tongxuluo"],
    "med": ["WangRongsheng"],
    "bio": ["hxwxss", "haideraltahan"],
    "ind": ["lijm48", "haideraltahan", "ydenisov8"],
    "geo": ["Qiming-Zhu", "joeyyhu"],
    "trans": ["YihDu", "Qiming-Zhu"],
    "sport": ["YihDu", "bijiaxihh"],
    "game": ["joeyyhu", "hongxing-pan"],
    "music": ["bijiaxihh", "YihDu"],
    "art": ["rosierao", "tongxuluo"],
    "comm": ["satsuki2486441738", "hongxing-pan"],
    "forensics": ["satsuki2486441738", "hongxing-pan"],
}
DOMAIN_SECOND_REVIEWERS = {
    "med": ["YihDu", "bijiaxihh", "rosierao"],
}
DESIGN_ADMINS = ["tongxuluo", "bijiaxihh"]
MERGE_MAINTAINERS = ["YihDu", "tongxuluo", "bijiaxihh", "WangRongsheng"]
REVERTED_PRS = {7, 9, 11, 45, 105, 140, 146, 196, 209}

DOMAIN_META = {
    "phys": ("D01", "Physical Sciences", "物理科学"),
    "med": ("D02", "Clinical Medicine", "临床医学"),
    "bio": ("D03", "Life Sciences & Agri-Food", "生命与农林"),
    "ind": ("D04", "Industrial Engineering", "工业工程"),
    "geo": ("D05", "Civil & Earth Sciences", "土木与地学"),
    "trans": ("D06", "Transportation & Aerospace", "交通与航宇"),
    "sport": ("D07", "Competitive Sports", "竞技体育"),
    "game": ("D08", "Games & Magic", "博弈与魔术"),
    "music": ("D09", "Music & Acoustics", "音乐与声学"),
    "art": ("D10", "Arts & Media", "艺术与传媒"),
    "comm": ("D11", "Human Communication", "人类交流"),
    "forensics": ("D12", "Forensics & Authentication", "刑侦与鉴伪"),
}

UMBRELLA_ISSUES = {"15", "24", "220", "350", "368", "373"}
# Targeted substantive defect issues on specific v0.1 tasks (excluding C1 cosmetic alias/hyphen issues like #341/#281)
C1_COSMETIC_ISSUES = {"281", "341"}
# Built-in empirical audit findings on v0.1 tasks (2026-12-30 calibration)
V01_AUDIT_RISKS = {
    "ind-pulley-phase-001": ("retired", "已在 PR #459 正式下线淘汰 (Retired in v0.2)"),
    "forensics-forensic-splicing-001": ("tier1_cv", "Tier1 经典CV满分：5行 JPEG ELA 在 13/15 宽参数拿 9/9 满分 (§2.1 #2)"),
    "geo-shaketable-drift-001": ("tier1_cv", "Tier1 经典CV满分：未调参光流/相位相关 + FFT 拿 7/7 满分 (§2.1 #2)"),
    "med-respiration-rate-001": ("tier1_cv", "Tier1 经典CV满分：全画幅光流 + 带通峰值计数 12/12 宽参数满分，且无传感器真值 (§2.1)"),
    "ind-composite-tap-001": ("tier1_shortcut", "Tier1 零像素捷径：仅凭题面查询点 x 坐标直接 8/8 满分 (#132 / Fix PR #274 待审)"),
    "forensics-foley-mismatch-001": ("tier1_shortcut", "Tier1 非视觉捷径：纯音频自相关 & MP4 AAC 包大小直接 10/10 满分 (#163, #273)"),
    "forensics-av-forgery-001": ("tier1_shortcut", "Tier1 非视觉捷径：仅读 MP4 AAC 包大小直接满分 (#273, #368)"),
    "sport-badminton-tension-001": ("tier1_shortcut", "Tier1 非视觉捷径：纯音频频谱排序 & AAC 包大小直接 7/7 满分 (#165, #273)"),
    "forensics-coin-ping-001": ("tier1_shortcut", "Tier1 非视觉捷径：纯音频一维 2-means 聚类直接 8/8 满分 (#165, #496)"),
    "geo-tile-hollow-001": ("tier1_shortcut", "Tier1 非视觉捷径：纯音频低频能量占比直接满分 (#165)"),
    "bio-bioscan-cryptic-001": ("static_wrapper", "静图分类套壳 (§2.1 #5)：9 张独立昆虫静图，未调参手工特征 + 3-NN/SVM 已达 8/9 (88.9%)"),
    "med-brain-mri-tumor-001": ("static_wrapper", "静图分类套壳 (§2.1 #5)：12 张独立脑 MRI 切片静态分类打包"),
    "med-chest-xray-001": ("static_wrapper", "静图分类套壳 (§2.1 #5)：12 张独立胸片静态分类打包"),
    "med-dermoscopy-lesion-001": ("static_wrapper", "静图分类套壳 (§2.1 #5)：12 张独立皮肤镜病变静态分类打包"),
    "med-fundus-dr-001": ("static_wrapper", "静图分类套壳 (§2.1 #5)：10 张独立眼底照 DR 分级静态打包"),
    "geo-disaster-damage-001": ("static_wrapper", "静图分类套壳 (§2.1 #5)：12 对独立灾前/灾后卫星图建筑损毁分级打包"),
    "ind-mvtec-defect-001": ("static_wrapper", "静图检测套壳 (§2.1 #5)：10 张独立 MVTec 公开工业零件静图打包"),
    "game-marble-collision-001": ("tier1_shortcut", "具体未关缺陷 (#495)：视频开头闪过碰撞后残影且 Round 1 真值矛盾"),
    "ind-pcb-defect-001": ("tier1_shortcut", "具体未关缺陷 (#494)：两张板子重复且 6 张均可从 P 图编辑痕迹破防"),
    "ind-mig-welding-001": ("tier2_watch", "具体未关缺陷 (#496)：场景周边背景线索泄露答案"),
    "phys-chladni-video-001": ("tier2_watch", "具体未关缺陷 (#496)：场景周边背景线索泄露答案"),
    "bio-bird-source-001": ("tier2_watch", "具体未关标注争议 (#137)：17.04s/19.31s 声源与目标指代争议"),
    "trans-rover-slip-001": ("tier2_watch", "Tier2 边界观察：纯视觉相位相关 + 匈牙利匹配达 24/30（已修 UTC 表 PR #155）"),
    "phys-photoelastic-stress-001": ("tier2_watch", "Tier2 边界观察：未调参全局梯度均值排序达 6/8 (τ=0.93)"),
    "forensics-ballistics-match-001": ("tier2_watch", "Tier2 边界观察：未调参极坐标 1D FFT 互相关达 7/12"),
    "phys-honeycomb-pressure-001": ("tier2_watch", "Tier2 边界观察：给 82 张标注参考图 + 候选表，需防几何特征+KNN破防"),
}

V02_WATCH_NOTES = {
    "comm-kana-collation-001": "PDF 内部复盘点名项（36 组日文假名翻转拼卡，未标 borderline，建议终选重点复核）",
    "forensics-photometric-toolmark-001": "高饱和观察：Astra xhigh 自测已达 63/64 (98.4%)，终选需看多模型跑分是否过饱和",
    "ind-steel-microstructure-001": "14 张跨显微镜独立静图分类套壳（Astra 8/14=57.1%，低于 75% 红线，留 borderline 候选）",
}

TASK_ID_RE = re.compile(r"\b(phys|med|bio|ind|geo|trans|sport|game|music|art|comm|forensics)-[a-z0-9-]+\b", re.I)
VERDICT_TAG_RE = re.compile(
    r"(?i)\[\s*(strong\s+accept|borderline|needs?\s*fix|(?:strong\s+)?reject)\s*\]"
)


def make_headers(token: str) -> dict[str, str]:
    h = {"Accept": "application/vnd.github+json", "User-Agent": "vle-ops-sync"}
    if token:
        h["Authorization"] = f"Bearer {token}"
    return h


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


def post_gql(query: str, variables: dict, hdrs: dict[str, str]) -> dict:
    body = json.dumps({"query": query, "variables": variables}).encode("utf-8")
    gql_hdrs = {**hdrs, "Content-Type": "application/json"}
    last_err: Exception | None = None
    for attempt in range(3):
        try:
            req = urllib.request.Request("https://api.github.com/graphql", data=body, headers=gql_hdrs, method="POST")
            with urllib.request.urlopen(req, timeout=40) as r:
                res = json.loads(r.read().decode("utf-8"))
            if res.get("errors") and not res.get("data"):
                raise RuntimeError(str(res["errors"]))
            return res
        except Exception as exc:
            last_err = exc
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"GraphQL failed: {last_err}")


def search_count(query: str, hdrs: dict[str, str]) -> int:
    q = urllib.parse.quote(query, safe="")
    try:
        data = get_json(f"https://api.github.com/search/issues?q={q}&per_page=1", hdrs)
        return int((data or {}).get("total_count", 0))  # type: ignore[union-attr]
    except Exception:
        return 0


def get_all(url: str, hdrs: dict[str, str], max_pages: int = 10) -> list[dict]:
    out: list[dict] = []
    for page in range(1, max_pages + 1):
        sep = "&" if "?" in url else "?"
        batch = get_json(f"{url}{sep}per_page=100&page={page}", hdrs)
        if not isinstance(batch, list) or not batch:
            break
        out.extend(batch)
        if len(batch) < 100:
            break
    return out


def infer_domain_key(task_id: str, title: str = "") -> str:
    if task_id and "-" in task_id:
        p = task_id.split("-", 1)[0].lower()
        if p in DOMAIN_META:
            return p
    m = TASK_ID_RE.search(f"{task_id} {title}")
    if m:
        return m.group(1).lower()
    return ""


def normalize_cap_short(cap: str) -> str:
    c = (cap or "").strip()
    cl = c.lower()
    if "micro" in cl or cl.startswith("i.") or cl.startswith("i "):
        return "I. Micro-Perception"
    if "hyper" in cl or cl.startswith("ii.") or cl.startswith("ii "):
        return "II. Hyper-Capacity"
    if "super" in cl or "decod" in cl or cl.startswith("iii.") or cl.startswith("iii "):
        return "III. Super-Decoding"
    return c


def parse_task_toml_bytes(raw_text: str) -> dict[str, str]:
    try:
        cfg = tomllib.loads(raw_text)
        meta = cfg.get("metadata") or {}
        return {
            "domain": str(meta.get("domain") or ""),
            "capability": normalize_cap_short(str(meta.get("capability") or "")),
            "modality": str(meta.get("modality") or ""),
            "source_platform": str(meta.get("source_platform") or ""),
            "source_license": str(meta.get("source_license") or ""),
            "face_policy": str(meta.get("face_policy") or ""),
        }
    except Exception:
        return {}


def fetch_task_toml_batch_gql(items: list[tuple[str, str, str]], hdrs: dict[str, str]) -> dict[str, dict[str, str]]:
    """Batch-fetch `tasks/<tid>/task.toml` at `<ref>` via GraphQL aliases (`key -> parsed metadata`)."""
    results: dict[str, dict[str, str]] = {}
    chunk_size = 35
    for start in range(0, len(items), chunk_size):
        chunk = items[start : start + chunk_size]
        fields = []
        alias_map = {}
        for idx, (cache_key, ref, tid) in enumerate(chunk):
            alias = f"f{idx}"
            expr = f"{ref}:tasks/{tid}/task.toml".replace('"', "")
            fields.append(f'{alias}: object(expression: "{expr}") {{ ... on Blob {{ text }} }}')
            alias_map[alias] = cache_key
        q = f'query {{ repository(owner: "vision-last-exam", name: "vision-last-exam") {{\n' + "\n".join(fields) + "\n} }"
        try:
            res = post_gql(q, {}, hdrs)
            repo_obj = ((res.get("data") or {}).get("repository")) or {}
            for alias, ckey in alias_map.items():
                blob = repo_obj.get(alias)
                if isinstance(blob, dict) and blob.get("text"):
                    results[ckey] = parse_task_toml_bytes(str(blob["text"]))
        except Exception as exc:
            print(f"::warning::Batch task.toml GraphQL chunk failed: {exc}")
    return results


def main() -> int:
    for k in ("http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY"):
        if os.environ.get(k):
            os.environ[k] = os.environ[k].strip()

    token = (os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN") or "").strip()
    if not token:
        raise RuntimeError("GH_TOKEN or GITHUB_TOKEN is required")
    hdrs = make_headers(token)

    out_path = Path("vle-ops-8k4m/data.json")
    prev_data: dict = {}
    if out_path.exists():
        try:
            prev_data = json.loads(out_path.read_text(encoding="utf-8"))
        except Exception:
            prev_data = {}

    # Fast-path fingerprint check (0.5s): skip heavy GraphQL sync if nothing changed on GitHub since last run
    def compute_repo_fingerprint() -> str:
        try:
            r_meta = get_json(f"https://api.github.com/repos/{REPO}", hdrs)
            latest_pr = get_json(f"https://api.github.com/repos/{REPO}/pulls?state=all&sort=updated&direction=desc&per_page=1", hdrs)
            latest_iss = get_json(f"https://api.github.com/repos/{REPO}/issues?state=all&sort=updated&direction=desc&per_page=1", hdrs)
            pr0 = latest_pr[0] if isinstance(latest_pr, list) and latest_pr else {}
            iss0 = latest_iss[0] if isinstance(latest_iss, list) and latest_iss else {}
            return "|".join([
                str((r_meta or {}).get("pushed_at") or ""),
                str(pr0.get("number") or ""),
                str(pr0.get("updated_at") or ""),
                str(iss0.get("number") or ""),
                str(iss0.get("updated_at") or ""),
            ])
        except Exception:
            return ""

    force_sync = os.environ.get("FORCE_SYNC", "").strip().lower() in ("1", "true", "yes")
    trigger_event = os.environ.get("TRIGGER_EVENT", "").strip().lower()
    details_path = Path("vle-ops-8k4m/details.json")

    # Pages-safe cooldown guard (GitHub Pages soft limit is 10 builds/hr):
    # - automated schedule / repository_dispatch: at least 10 min between snapshot commits (<= 6 builds/hr)
    # - manual workflow_dispatch: at least 3 min anti-spam guard
    prev_gen = prev_data.get("generated_at") or ""
    if prev_gen and details_path.exists():
        try:
            prev_dt = datetime.fromisoformat(str(prev_gen).replace("Z", "+00:00"))
            age_sec = (datetime.now(timezone.utc) - prev_dt).total_seconds()
            min_gap = 180 if (force_sync or trigger_event in ("manual", "workflow_dispatch")) else 600
            if age_sec < min_gap:
                print(
                    f"Cooldown active ({int(age_sec)}s < {min_gap}s for event={trigger_event or 'default'}); "
                    "skip sync to protect GitHub Pages build quota."
                )
                return 0
        except Exception:
            pass

    cur_fp = compute_repo_fingerprint()
    if (
        not force_sync
        and cur_fp
        and prev_data.get("repo_fingerprint") == cur_fp
        and details_path.exists()
    ):
        print(f"Repo fingerprint unchanged ({cur_fp}); skip heavy sync.")
        return 0

    # Cache (task_id@sha) -> metadata from previous snapshot to minimize GraphQL blob reads
    toml_cache: dict[str, dict[str, str]] = {}
    for old_pr in prev_data.get("prs") or []:
        if old_pr.get("taskId") and old_pr.get("headRefOid") and old_pr.get("modality"):
            toml_cache[f"{old_pr['taskId']}@{old_pr['headRefOid']}"] = {
                "domain": old_pr.get("domainLabel", ""),
                "capability": old_pr.get("capability", ""),
                "modality": old_pr.get("modality", ""),
                "source_platform": old_pr.get("sourcePlatform", ""),
                "source_license": old_pr.get("sourceLicense", ""),
                "face_policy": old_pr.get("facePolicy", ""),
            }

    # 1. Fetch ALL open PRs with labels, files, reviews, reviewRequests, timelineItems via GraphQL
    gql_open_prs = """
    query($cursor: String) {
      repository(owner: "vision-last-exam", name: "vision-last-exam") {
        pullRequests(states: OPEN, first: 40, after: $cursor, orderBy: {field: CREATED_AT, direction: DESC}) {
          pageInfo { hasNextPage endCursor }
          nodes {
            number
            title
            body
            isDraft
            url
            createdAt
            updatedAt
            baseRefName
            headRefOid
            headRepository { nameWithOwner }
            author { login }
            comments(last: 15) {
              totalCount
              nodes {
                createdAt
                updatedAt
                body
                author { login }
              }
            }
            assignees(first: 10) { nodes { login } }
            labels(first: 20) { nodes { name } }
            reviewRequests(first: 10) {
              nodes { requestedReviewer { ... on User { login } } }
            }
            reviews(last: 20) {
              nodes {
                state
                body
                submittedAt
                author { login }
                commit { oid }
              }
            }
            files(first: 100) {
              pageInfo { hasNextPage }
              nodes { path }
            }
            timelineItems(itemTypes: [LABELED_EVENT], last: 25) {
              nodes {
                ... on LabeledEvent {
                  createdAt
                  label { name }
                }
              }
            }
          }
        }
      }
    }
    """
    gql_nodes: list[dict] = []
    cursor = None
    for _ in range(12):
        res = post_gql(gql_open_prs, {"cursor": cursor}, hdrs)
        conn = ((res.get("data") or {}).get("repository") or {}).get("pullRequests") or {}
        gql_nodes.extend(conn.get("nodes") or [])
        pi = conn.get("pageInfo") or {}
        if not pi.get("hasNextPage"):
            break
        cursor = pi.get("endCursor")

    def extract_pr_detail_blob(node_obj: dict, pr_files: list[str] | None = None, changed_files: list[str] | None = None) -> dict:
        pr_author = ((node_obj.get("author") or {}).get("login")) or ""
        head_repo = ((node_obj.get("headRepository") or {}).get("nameWithOwner")) or REPO
        body_full = (node_obj.get("body") or "").strip()
        if len(body_full) > 8000:
            body_full = body_full[:8000] + "\n\n... (truncated, open on GitHub for full text)"

        ai_cmt = None
        human_cmts: list[dict] = []
        for c in ((node_obj.get("comments") or {}).get("nodes") or []):
            if not c:
                continue
            clogin = ((c.get("author") or {}).get("login")) or ""
            cbody = (c.get("body") or "").strip()
            if not cbody:
                continue
            if "<!-- vle-ai-prescreen" in cbody or "vle-prescreen-usage" in cbody or "## AI Pre-Screen" in cbody:
                ai_cmt = {
                    "author": clogin,
                    "updatedAt": c.get("updatedAt") or c.get("createdAt") or "",
                    "body": cbody[:12000],
                }
                continue
            if (
                "<!-- vle-pr-overview" in cbody
                or "<!-- vle-stale-reminder" in cbody
                or clogin in ("github-actions", "github-actions[bot]", "codecov", "dependabot[bot]")
                or clogin.endswith("[bot]")
            ):
                continue
            human_cmts.append({
                "author": clogin,
                "createdAt": c.get("createdAt") or "",
                "body": cbody[:2500],
            })

        human_revs: list[dict] = []
        for r in ((node_obj.get("reviews") or {}).get("nodes") or []):
            if not r:
                continue
            rlogin = ((r.get("author") or {}).get("login")) or ""
            rstate = r.get("state") or ""
            rbody = (r.get("body") or "").strip()
            if not rlogin or rlogin.endswith("[bot]") or rlogin == "copilot-pull-request-reviewer":
                continue
            if not rbody and rstate == "COMMENTED":
                continue
            tm = VERDICT_TAG_RE.search(rbody[:260])
            human_revs.append({
                "author": rlogin,
                "state": rstate,
                "tier": tm.group(1) if tm else "",
                "submittedAt": r.get("submittedAt") or "",
                "body": rbody[:4000],
            })

        res_obj = {
            "headRepo": head_repo,
            "headSha": node_obj.get("headRefOid") or "",
            "author": pr_author,
            "body": body_full,
            "files": pr_files if pr_files is not None else [f.get("path") or "" for f in ((node_obj.get("files") or {}).get("nodes") or []) if f.get("path")],
            "aiComment": ai_cmt,
            "reviews": human_revs[-12:],
            "comments": human_cmts[-8:],
        }
        if changed_files is not None:
            res_obj["prChangedFiles"] = changed_files
        return res_obj

    # Load previous details.json early so complete file lists per (pr_num, headSha) are cached
    prev_details: dict = {}
    if details_path.exists():
        try:
            prev_details = json.loads(details_path.read_text(encoding="utf-8"))
        except Exception:
            prev_details = {}
    prev_pr_details = prev_details.get("prs") or {}

    MEDIA_EXT_RE = re.compile(r"\.(mp4|webm|mov|m4v|mkv|avi|ogv|wav|mp3|flac|ogg|m4a|aac|png|jpe?g|webp|gif|bmp|tiff?|svg)$", re.I)

    def compact_task_files(all_paths: list[str], max_images: int = 80) -> list[str]:
        """Always preserve 100% of non-media files (instruction, gt, solve, eval, toml, authoring) and all videos/audio; cap huge frame bursts."""
        non_media: list[str] = []
        vids_auds: list[str] = []
        imgs: list[str] = []
        for p in sorted(set(all_paths)):
            if not p:
                continue
            low = p.lower()
            if re.search(r"\.(mp4|webm|mov|m4v|mkv|avi|ogv|wav|mp3|flac|ogg|m4a|aac)$", low):
                vids_auds.append(p)
            elif re.search(r"\.(png|jpe?g|webp|gif|bmp|tiff?|svg)$", low):
                imgs.append(p)
            else:
                non_media.append(p)
        if len(imgs) > max_images:
            # Keep evenly sampled frames including first and last
            step = (len(imgs) - 1) / max(1, max_images - 1)
            imgs = [imgs[round(i * step)] for i in range(max_images)]
        return sorted(set(non_media + vids_auds + imgs))

    def fetch_full_pr_files(pr_num: int, head_repo: str, head_sha: str, tids: list[str]) -> list[str]:
        """Fetch complete PR file list when GraphQL files(first: 100) was truncated."""
        out_paths: list[str] = []
        try:
            rest_files = get_all(f"https://api.github.com/repos/{REPO}/pulls/{pr_num}/files", hdrs, max_pages=4)
            out_paths = [str(f.get("filename") or "") for f in rest_files if isinstance(f, dict) and f.get("filename")]
        except Exception:
            pass
        # If PR has >300 files or still missing core task specs, read the fork's git tree directly (1 call!)
        bases = {p.split("/")[-1].lower() for p in out_paths}
        if (len(out_paths) >= 300 or "instruction.md" not in bases) and head_repo and head_sha and tids:
            try:
                tree_obj = get_json(f"https://api.github.com/repos/{head_repo}/git/trees/{head_sha}?recursive=1", hdrs)
                if isinstance(tree_obj, dict) and isinstance(tree_obj.get("tree"), list):
                    prefixes = tuple(f"tasks/{t}/" for t in tids)
                    tree_paths = [
                        str(it.get("path") or "")
                        for it in tree_obj["tree"]
                        if it.get("type") == "blob" and str(it.get("path") or "").startswith(prefixes)
                    ]
                    if tree_paths:
                        out_paths = sorted(set(out_paths) | set(tree_paths))
            except Exception:
                pass
        return out_paths

    # Collect missing task.toml blobs for open PRs & guarantee 100% untruncated file lists
    to_fetch_blobs: list[tuple[str, str, str]] = []
    pr_touched_map: dict[int, list[str]] = {}
    pr_details: dict[str, dict] = {}
    full_fetch_cnt = 0
    for node in gql_nodes:
        num = node["number"]
        sha = node.get("headRefOid") or ""
        head_repo = ((node.get("headRepository") or {}).get("nameWithOwner")) or REPO
        files_conn = node.get("files") or {}
        paths = [f.get("path") or "" for f in (files_conn.get("nodes") or []) if f.get("path")]
        has_more_files = bool(((files_conn.get("pageInfo") or {}).get("hasNextPage")))
        tids = sorted({p.split("/")[1] for p in paths if p.startswith("tasks/") and len(p.split("/")) >= 3 and p.split("/")[1] != "README.md"})
        if not tids:
            m = TASK_ID_RE.search(node.get("title") or "")
            if m:
                tids = [m.group(0).lower()]
        raw_changed_paths = list(paths)
        if has_more_files:
            old_det = prev_pr_details.get(str(num)) or {}
            if old_det.get("headSha") == sha and old_det.get("fullFilesFetched") and old_det.get("files"):
                paths = list(old_det["files"])
                if old_det.get("prChangedFiles"):
                    raw_changed_paths = list(old_det["prChangedFiles"])
            else:
                full_paths = fetch_full_pr_files(num, head_repo, sha, tids)
                if full_paths:
                    paths = compact_task_files(full_paths)
                    raw_changed_paths = list(full_paths[:80])
                    full_fetch_cnt += 1
        else:
            paths = compact_task_files(paths)
        det_blob = extract_pr_detail_blob(node, paths, changed_files=sorted(set(raw_changed_paths)) if len(raw_changed_paths) <= 40 else None)
        det_blob["fullFilesFetched"] = True
        pr_details[str(num)] = det_blob
        pr_touched_map[num] = tids
        if len(tids) == 1 and sha:
            ck = f"{tids[0]}@{sha}"
            if ck not in toml_cache:
                to_fetch_blobs.append((ck, sha, tids[0]))
    if full_fetch_cnt:
        print(f"Hydrated complete untruncated file lists for {full_fetch_cnt} large PR(s).")

    if to_fetch_blobs:
        toml_cache.update(fetch_task_toml_batch_gql(to_fetch_blobs, hdrs))

    wl_reviewers = {u: {"open_approved": 0, "open_changes": 0, "closed_reviewed": 0, "cap": REVIEWER_CAPS.get(u)} for u in REVIEWERS}
    approved_set: set[int] = set()
    prs: list[dict] = []

    for node in gql_nodes:
        num = node["number"]
        author = ((node.get("author") or {}).get("login")) or ""
        author_low = author.lower()
        lbl_names = [l["name"] for l in ((node.get("labels") or {}).get("nodes") or []) if l.get("name")]
        lbl_set = set(lbl_names)
        is_draft = bool(node.get("isDraft"))
        sha = node.get("headRefOid") or ""

        reqs = [
            rr["requestedReviewer"]["login"]
            for rr in ((node.get("reviewRequests") or {}).get("nodes") or [])
            if rr.get("requestedReviewer") and rr["requestedReviewer"].get("login")
        ]
        req_low = {u.lower() for u in reqs}

        revs = []
        latest_by_u: dict[str, str] = {}
        latest_tier_by_u: dict[str, str] = {}
        for r in ((node.get("reviews") or {}).get("nodes") or []):
            st = r.get("state") or ""
            login = ((r.get("author") or {}).get("login")) or ""
            if not login or login.lower() == author_low or login.endswith("[bot]") or login == "copilot-pull-request-reviewer":
                continue
            body_txt = r.get("body") or ""
            tm = VERDICT_TAG_RE.search(body_txt[:220])
            vtag = tm.group(1).lower().replace(" ", "-") if tm else ""
            if st in ("APPROVED", "CHANGES_REQUESTED"):
                oid = ((r.get("commit") or {}).get("oid")) or ""
                revs.append({"state": st, "author": {"login": login}, "commit": {"oid": oid}, "tier": vtag})
                latest_by_u[login] = st
                if vtag:
                    latest_tier_by_u[login] = vtag
            elif st == "DISMISSED":
                latest_by_u.pop(login, None)
                latest_tier_by_u.pop(login, None)

        if any(st == "APPROVED" for st in latest_by_u.values()):
            approved_set.add(num)

        is_workload_pr = (
            not is_draft
            and "design-todo" not in lbl_set
            and "infra" not in lbl_set
            and bool(lbl_set & {"task-fix", "new-task"})
        )
        if is_workload_pr:
            for login, st in latest_by_u.items():
                if login in wl_reviewers and login.lower() not in req_low:
                    if st == "APPROVED":
                        wl_reviewers[login]["open_approved"] += 1
                    elif st == "CHANGES_REQUESTED":
                        wl_reviewers[login]["open_changes"] += 1

        # Extract timeline label timestamps
        evs = ((node.get("timelineItems") or {}).get("nodes") or [])
        wait_rev_ts = [e["createdAt"] for e in evs if e and (e.get("label") or {}).get("name") == "waiting-on-reviewer" and e.get("createdAt")]
        wait_aut_ts = [e["createdAt"] for e in evs if e and (e.get("label") or {}).get("name") == "waiting-on-author" and e.get("createdAt")]

        ci_ok = None
        if bool(lbl_set & {"ready-to-merge", "v0.2-candidate"}) and sha:
            try:
                cr = get_json(f"https://api.github.com/repos/{REPO}/commits/{sha}/check-runs?per_page=50", hdrs).get("check_runs", [])  # type: ignore[union-attr]
                if cr:
                    ci_ok = all(c.get("conclusion") in ("success", "skipped", "neutral") for c in cr)
            except Exception:
                ci_ok = None

        tids = pr_touched_map.get(num) or []
        primary_tid = tids[0] if tids else ""
        tmeta = toml_cache.get(f"{primary_tid}@{sha}") or {}
        dkey = infer_domain_key(primary_tid, node.get("title") or "")
        ai_tier = (
            "strong-accept" if "ai:strong-accept" in lbl_set
            else ("borderline" if "ai:borderline" in lbl_set
            else ("needs-fix" if "ai:needs-fix" in lbl_set
            else ("reject" if "ai:reject" in lbl_set else "")))
        )

        prs.append({
            "number": num,
            "title": node.get("title") or "",
            "draft": is_draft,
            "url": node.get("url") or f"https://github.com/{REPO}/pull/{num}",
            "author": author,
            "baseRef": node.get("baseRefName") or "main",
            "createdAt": node.get("createdAt") or "",
            "updatedAt": node.get("updatedAt") or "",
            "waitingSince": max(wait_rev_ts) if wait_rev_ts else "",
            "authorWaitingSince": max(wait_aut_ts) if wait_aut_ts else "",
            "labels": lbl_names,
            "headRepo": ((node.get("headRepository") or {}).get("nameWithOwner")) or REPO,
            "headRefOid": sha,
            "ciOk": ci_ok,
            "taskId": primary_tid,
            "touchedTasks": tids,
            "domainKey": dkey,
            "domainLabel": tmeta.get("domain") or (f"{DOMAIN_META[dkey][0]} {DOMAIN_META[dkey][1]}" if dkey in DOMAIN_META else ""),
            "capability": tmeta.get("capability") or "",
            "modality": tmeta.get("modality") or "",
            "sourcePlatform": tmeta.get("source_platform") or "",
            "sourceLicense": tmeta.get("source_license") or "",
            "facePolicy": tmeta.get("face_policy") or "",
            "aiTier": ai_tier,
            "reviewTiers": latest_tier_by_u,
            "reviewRequests": [{"login": u} for u in reqs],
            "reviews": revs,
            "assignees": [{"login": a["login"]} for a in ((node.get("assignees") or {}).get("nodes") or []) if a.get("login")],
            "comments": int(((node.get("comments") or {}).get("totalCount")) or 0),
        })

    for u in REVIEWERS:
        closed_pr_cnt = search_count(f"repo:{REPO} is:pr is:closed -label:design-todo -label:infra reviewed-by:{u} -author:{u}", hdrs)
        closed_iss_cnt = search_count(f"repo:{REPO} is:issue is:closed label:task-fix -label:design-todo assignee:{u}", hdrs)
        wl_reviewers[u]["closed_reviewed"] = closed_pr_cnt + closed_iss_cnt

    wl_design = {
        "closed_total": search_count(f"repo:{REPO} label:design-todo is:closed", hdrs),
        "by_admin": {a: search_count(f"repo:{REPO} label:design-todo commenter:{a}", hdrs) for a in DESIGN_ADMINS},
    }

    # Fetch open issues with full body + human comments via GraphQL (1 lightweight call for ~25 open issues)
    gql_open_issues = """
    query($cursor: String) {
      repository(owner: "vision-last-exam", name: "vision-last-exam") {
        issues(states: OPEN, first: 50, after: $cursor, orderBy: {field: UPDATED_AT, direction: DESC}) {
          pageInfo { hasNextPage endCursor }
          nodes {
            number
            title
            body
            url
            createdAt
            updatedAt
            author { login }
            labels(first: 15) { nodes { name } }
            assignees(first: 10) { nodes { login } }
            comments(last: 15) {
              totalCount
              nodes {
                createdAt
                body
                author { login }
              }
            }
          }
        }
      }
    }
    """
    issue_nodes: list[dict] = []
    i_cur = None
    for _ in range(4):
        ires = post_gql(gql_open_issues, {"cursor": i_cur}, hdrs)
        iconn = ((ires.get("data") or {}).get("repository") or {}).get("issues") or {}
        issue_nodes.extend(iconn.get("nodes") or [])
        ipi = iconn.get("pageInfo") or {}
        if not ipi.get("hasNextPage"):
            break
        i_cur = ipi.get("endCursor")

    issues = []
    issue_details: dict[str, dict] = {}
    for i in issue_nodes:
        inum = i["number"]
        ibody = (i.get("body") or "").strip()
        mentioned = sorted({m.group(0).lower() for m in TASK_ID_RE.finditer(f"{i.get('title','')} {ibody[:8000]}")})
        ilbls = [l["name"] for l in ((i.get("labels") or {}).get("nodes") or []) if l.get("name")]
        iassignees = [{"login": a["login"]} for a in ((i.get("assignees") or {}).get("nodes") or []) if a.get("login")]
        iauthor = ((i.get("author") or {}).get("login")) or ""
        icmts_conn = i.get("comments") or {}
        human_icmts = []
        for c in (icmts_conn.get("nodes") or []):
            if not c:
                continue
            cl = ((c.get("author") or {}).get("login")) or ""
            cb = (c.get("body") or "").strip()
            if not cb or cl.endswith("[bot]") or cl == "github-actions":
                continue
            human_icmts.append({"author": cl, "createdAt": c.get("createdAt") or "", "body": cb[:2500]})
        issues.append({
            "number": inum,
            "title": i.get("title") or "",
            "url": i.get("url") or f"https://github.com/{REPO}/issues/{inum}",
            "author": iauthor,
            "updatedAt": i.get("updatedAt") or "",
            "labels": ilbls,
            "assignees": iassignees,
            "comments": int(icmts_conn.get("totalCount") or 0),
            "mentionedTasks": mentioned,
        })
        issue_details[str(inum)] = {
            "author": iauthor,
            "body": ibody[:10000],
            "mentionedTasks": mentioned,
            "comments": human_icmts[-10:],
        }

    # 2. Fetch v0.1 registry.json from main + v0.2-candidates tasks/ list + v01_audit.csv
    reg_meta = get_json(f"https://api.github.com/repos/{REPO}/contents/registry.json?ref=main", hdrs)
    reg_obj = json.loads(base64.b64decode(reg_meta["content"]).decode("utf-8"))  # type: ignore[index]
    v01_ids = sorted((reg_obj.get("releases", {}).get("v0.1", {}).get("tasks") or {}).keys())
    v01_id_set = set(v01_ids)

    # Fetch tasks/ directory entries on STAGING_BRANCH (v0.2-candidates)
    staging_tasks_dir = get_json(f"https://api.github.com/repos/{REPO}/contents/tasks?ref={STAGING_BRANCH}", hdrs)
    staging_dirs = sorted(
        item["name"]
        for item in (staging_tasks_dir if isinstance(staging_tasks_dir, list) else [])
        if isinstance(item, dict) and item.get("type") == "dir"
    )
    v02_branch_tids = [tid for tid in staging_dirs if tid not in v01_id_set]

    # Batch-fetch task.toml for v02_branch_tids (on STAGING_BRANCH) and v01_ids (on main, cached from prev_data)
    prev_v01_meta = {
        t["task_id"]: t
        for t in (prev_data.get("v01_tasks") or [])
        if t.get("task_id") and t.get("sourcePlatform")
    }
    blob_reqs: list[tuple[str, str, str]] = []
    for tid in v02_branch_tids:
        blob_reqs.append((f"v02:{tid}", STAGING_BRANCH, tid))
    for tid in v01_ids:
        if tid not in prev_v01_meta:
            blob_reqs.append((f"v01:{tid}", "main", tid))
    fetched_corpus_meta = fetch_task_toml_batch_gql(blob_reqs, hdrs) if blob_reqs else {}

    # Fetch exact commit SHAs + full file trees (with >19MB large-file flags) for main (v0.1) and STAGING_BRANCH (v0.2-candidates)
    def fetch_branch_head_sha(branch_ref: str) -> str:
        try:
            ref_obj = get_json(f"https://api.github.com/repos/{REPO}/git/ref/heads/{urllib.parse.quote(branch_ref, safe='')}", hdrs)
            sha = ((ref_obj.get("object") if isinstance(ref_obj, dict) else {}) or {}).get("sha") or ""
            return str(sha) if sha else branch_ref
        except Exception:
            return branch_ref

    def fetch_task_files_by_tree(branch_ref: str) -> tuple[dict[str, list[str]], dict[str, list[str]]]:
        by_tid: dict[str, list[str]] = {}
        large_by_tid: dict[str, list[str]] = {}
        try:
            tree_obj = get_json(f"https://api.github.com/repos/{REPO}/git/trees/{urllib.parse.quote(branch_ref, safe='')}?recursive=1", hdrs)
            for item in (tree_obj.get("tree") if isinstance(tree_obj, dict) else []) or []:
                if item.get("type") != "blob":
                    continue
                p = item.get("path") or ""
                if not p.startswith("tasks/"):
                    continue
                segs = p.split("/")
                if len(segs) >= 3:
                    by_tid.setdefault(segs[1], []).append(p)
                    if int(item.get("size") or 0) >= 19_000_000:
                        large_by_tid.setdefault(segs[1], []).append(p)
        except Exception as exc:
            print(f"::warning::Failed fetching tree for {branch_ref}: {exc}")
        return by_tid, large_by_tid

    main_head_sha = fetch_branch_head_sha("main")
    staging_head_sha = fetch_branch_head_sha(STAGING_BRANCH)
    main_task_files, main_large_files = fetch_task_files_by_tree(main_head_sha)
    staging_task_files, staging_large_files = fetch_task_files_by_tree(staging_head_sha)

    def build_base_task_entries(tids_list: list[str]) -> list[dict]:
        out = []
        seen = set()
        for tid in tids_list:
            if not tid or tid in seen:
                continue
            seen.add(tid)
            if tid in staging_task_files:
                out.append({
                    "taskId": tid,
                    "branch": STAGING_BRANCH,
                    "ref": staging_head_sha,
                    "files": compact_task_files(staging_task_files[tid]),
                    "largeFiles": staging_large_files.get(tid) or [],
                })
            elif tid in main_task_files:
                out.append({
                    "taskId": tid,
                    "branch": "main",
                    "ref": main_head_sha,
                    "files": compact_task_files(main_task_files[tid]),
                    "largeFiles": main_large_files.get(tid) or [],
                })
        return out

    # Match merged new-task PRs to v02_branch_tids so each branch candidate has PR #, author, AI comment & reviews
    merged_gql = """
    query($cursor: String) {
      repository(owner: "vision-last-exam", name: "vision-last-exam") {
        pullRequests(states: MERGED, first: 60, after: $cursor, orderBy: {field: UPDATED_AT, direction: DESC}) {
          pageInfo { hasNextPage endCursor }
          nodes {
            number title body url mergedAt
            author { login }
            labels(first: 15) { nodes { name } }
            files(first: 15) { nodes { path } }
            comments(last: 20) {
              nodes { createdAt updatedAt body author { login } }
            }
            reviews(last: 20) {
              nodes { state body submittedAt author { login } }
            }
          }
        }
      }
    }
    """
    merged_by_tid: dict[str, dict] = {}
    merged_fixes_by_tid: dict[str, list[int]] = {}
    m_cur = None
    for _ in range(4):
        m_res = post_gql(merged_gql, {"cursor": m_cur}, hdrs)
        m_conn = ((m_res.get("data") or {}).get("repository") or {}).get("pullRequests") or {}
        for mp in m_conn.get("nodes") or []:
            if mp["number"] in REVERTED_PRS:
                continue
            mlbls = [l["name"] for l in ((mp.get("labels") or {}).get("nodes") or [])]
            mt = str(mp.get("title") or "").lower()
            is_merged_fix = ("task-fix" in mlbls) or mt.startswith("[fix]") or mt.startswith("fix(")
            if is_merged_fix:
                for f in ((mp.get("files") or {}).get("nodes") or []):
                    segs = (f.get("path") or "").split("/")
                    if len(segs) >= 3 and segs[0] == "tasks" and segs[1] in v01_id_set:
                        lst = merged_fixes_by_tid.setdefault(segs[1], [])
                        if mp["number"] not in lst:
                            lst.append(mp["number"])
            if "new-task" not in mlbls and not mt.startswith("[task]"):
                continue
            for f in ((mp.get("files") or {}).get("nodes") or []):
                segs = (f.get("path") or "").split("/")
                if len(segs) >= 3 and segs[0] == "tasks" and segs[1] in v02_branch_tids and segs[1] not in merged_by_tid:
                    detail_mp = extract_pr_detail_blob(mp, staging_task_files.get(segs[1], []))
                    merged_by_tid[segs[1]] = {
                        "number": mp["number"],
                        "title": mp["title"],
                        "url": mp["url"],
                        "mergedAt": (mp.get("mergedAt") or "")[:10],
                        "author": ((mp.get("author") or {}).get("login")) or "",
                        "labels": mlbls,
                        "detail": detail_mp,
                    }
        mpi = m_conn.get("pageInfo") or {}
        if not mpi.get("hasNextPage"):
            break
        m_cur = mpi.get("endCursor")

    v02_details: dict[str, dict] = {}
    for tid in v02_branch_tids:
        mp = merged_by_tid.get(tid) or {}
        d = dict(mp.get("detail") or {})
        d["headRepo"] = REPO
        d["headSha"] = staging_head_sha
        d["branch"] = STAGING_BRANCH
        d["prNumber"] = mp.get("number")
        d["files"] = compact_task_files(staging_task_files.get(tid, d.get("files") or []))
        if staging_large_files.get(tid):
            d["largeFiles"] = staging_large_files[tid]
        v02_details[tid] = d

    v01_details: dict[str, dict] = {
        tid: {
            "headRepo": REPO,
            "headSha": main_head_sha,
            "branch": "main",
            "files": compact_task_files(main_task_files.get(tid, [])),
            **({"largeFiles": main_large_files[tid]} if main_large_files.get(tid) else {}),
        }
        for tid in v01_ids
    }

    # Hydrate baseTasks onto Fix PRs (and any PR touching existing tasks) + Open Issues,
    # AND backfill domain/capability/modality on Fix PRs from the base task's metadata!
    corpus_meta_by_tid: dict[str, dict[str, str]] = {}
    for tid in v02_branch_tids:
        corpus_meta_by_tid[tid] = fetched_corpus_meta.get(f"v02:{tid}") or {}
    for tid in v01_ids:
        if tid not in corpus_meta_by_tid:
            corpus_meta_by_tid[tid] = fetched_corpus_meta.get(f"v01:{tid}") or prev_v01_meta.get(tid) or {}

    for p in prs:
        pnum_s = str(p["number"])
        det_p = pr_details.get(pnum_s)
        if not det_p:
            continue
        pl = set(p.get("labels") or [])
        tl = (p.get("title") or "").lower()
        is_fix_pr = ("task-fix" in pl) or tl.startswith("[fix]") or tl.startswith("fix(")
        tids_all = list(p.get("touchedTasks") or [])
        if is_fix_pr:
            # Also scan title/body for any mentioned existing task IDs (e.g. if PR fixes multiple tasks)
            for m in TASK_ID_RE.finditer(f"{p.get('title','')} {(det_p.get('body') or '')[:3000]}"):
                cand = m.group(0).lower()
                if (cand in staging_task_files or cand in main_task_files) and cand not in tids_all:
                    tids_all.append(cand)
        base_entries = build_base_task_entries(tids_all)
        if base_entries and (is_fix_pr or not any("/environment/assets/" in fp for fp in (det_p.get("files") or []))):
            det_p["baseTasks"] = base_entries
            if not p.get("taskId"):
                p["taskId"] = base_entries[0]["taskId"]
            if not p.get("domainKey"):
                p["domainKey"] = infer_domain_key(base_entries[0]["taskId"], p.get("title") or "")
            bm = corpus_meta_by_tid.get(base_entries[0]["taskId"]) or {}
            if bm:
                if not p.get("capability"):
                    p["capability"] = normalize_cap_short(bm.get("capability") or "")
                if not p.get("modality"):
                    p["modality"] = bm.get("modality") or ""
                if not p.get("sourcePlatform"):
                    p["sourcePlatform"] = bm.get("source_platform") or bm.get("sourcePlatform") or ""
                if not p.get("sourceLicense"):
                    p["sourceLicense"] = bm.get("source_license") or bm.get("sourceLicense") or ""

    for inum_s, idet in issue_details.items():
        base_entries = build_base_task_entries(idet.get("mentionedTasks") or [])
        if base_entries:
            idet["baseTasks"] = base_entries

    v02_branch_tasks = []
    for tid in v02_branch_tids:
        tm = fetched_corpus_meta.get(f"v02:{tid}") or {}
        dkey = infer_domain_key(tid)
        mp = merged_by_tid.get(tid) or {}
        mlbls = set(mp.get("labels") or [])
        is_bl = "v0.2-borderline" in mlbls
        v02_branch_tasks.append({
            "task_id": tid,
            "source": "v0.2-candidates-branch",
            "domainKey": dkey,
            "domain": tm.get("domain") or (f"{DOMAIN_META[dkey][0]} {DOMAIN_META[dkey][1]}" if dkey in DOMAIN_META else dkey),
            "capability": tm.get("capability") or "",
            "modality": tm.get("modality") or "",
            "sourcePlatform": tm.get("source_platform") or "",
            "sourceLicense": tm.get("source_license") or "",
            "prNumber": mp.get("number"),
            "prUrl": mp.get("url") or (f"https://github.com/{REPO}/tree/{STAGING_BRANCH}/tasks/{tid}"),
            "treeUrl": f"https://github.com/{REPO}/tree/{STAGING_BRANCH}/tasks/{tid}",
            "author": mp.get("author") or "",
            "mergedAt": mp.get("mergedAt") or "",
            "tier": "borderline" if is_bl else "strong",
            "watchNote": V02_WATCH_NOTES.get(tid, ""),
        })

    # 3. Build enriched v0.1 122-task list (reading audit/v01_audit.csv from STAGING_BRANCH with main fallback)
    csv_rows_by_id: dict[str, dict] = {}
    for ref_try in (STAGING_BRANCH, "main"):
        try:
            csv_meta = get_json(f"https://api.github.com/repos/{REPO}/contents/audit/v01_audit.csv?ref={ref_try}", hdrs)
            csv_text = base64.b64decode(csv_meta["content"]).decode("utf-8")  # type: ignore[index]
            for row in csv.DictReader(io.StringIO(csv_text)):
                if row.get("task_id"):
                    csv_rows_by_id[row["task_id"]] = row
            break
        except Exception:
            continue

    # Map ONLY currently OPEN issues & open task-fix PRs to v0.1 tasks (ignore already-closed historical issues!)
    open_issue_num_set = {str(iss["number"]) for iss in issues}
    live_issues_by_tid: dict[str, set[str]] = {}
    for iss in issues:
        for tid in iss.get("mentionedTasks") or []:
            if tid in v01_id_set:
                live_issues_by_tid.setdefault(tid, set()).add(str(iss["number"]))
    open_fix_prs_by_tid: dict[str, list[int]] = {}
    for p in prs:
        pl = set(p.get("labels") or [])
        tl = (p.get("title") or "").lower()
        if "task-fix" in pl or tl.startswith("[fix]") or tl.startswith("fix("):
            for tid in p.get("touchedTasks") or []:
                if tid in v01_id_set:
                    open_fix_prs_by_tid.setdefault(tid, []).append(p["number"])

    v01_tasks = []
    for tid in v01_ids:
        crow = csv_rows_by_id.get(tid) or {}
        tm = fetched_corpus_meta.get(f"v01:{tid}") or prev_v01_meta.get(tid) or {}
        dkey = infer_domain_key(tid)
        csv_iss = {s.strip().lstrip("#") for s in (crow.get("linked_issues") or "").split(";") if s.strip()}
        # Only keep OPEN issues (drop closed issues that were already resolved!)
        all_open_iss = sorted(
            (csv_iss & open_issue_num_set) | live_issues_by_tid.get(tid, set()),
            key=lambda x: int(x) if x.isdigit() else 999999,
        )
        targeted_open_iss = [n for n in all_open_iss if n not in UMBRELLA_ISSUES and n not in C1_COSMETIC_ISSUES]
        risk_tier, risk_note = V01_AUDIT_RISKS.get(tid, ("", ""))
        active_in_v02 = tid in set(staging_dirs)
        if not active_in_v02 and not risk_tier:
            risk_tier, risk_note = ("retired", "已在 v0.2-candidates 分支下线")
        is_high_risk = bool(
            active_in_v02
            and (
                risk_tier in ("tier1_cv", "tier1_shortcut", "static_wrapper", "tier2_watch")
                or bool(targeted_open_iss)
            )
        )
        v01_tasks.append({
            "task_id": tid,
            "domainKey": dkey,
            "domain": crow.get("domain") or tm.get("domain") or (f"{DOMAIN_META[dkey][0]} {DOMAIN_META[dkey][1]}" if dkey in DOMAIN_META else dkey),
            "capability": normalize_cap_short(crow.get("capability") or tm.get("capability") or ""),
            "modality": crow.get("modality") or tm.get("modality") or "",
            "sourcePlatform": tm.get("source_platform") or tm.get("sourcePlatform") or "",
            "linked_issues": all_open_iss,
            "targeted_issues": targeted_open_iss,
            "open_fix_prs": sorted(set(open_fix_prs_by_tid.get(tid, []))),
            "merged_fix_prs": sorted(set(merged_fixes_by_tid.get(tid, []))),
            "status": "Drop" if not active_in_v02 else (crow.get("status") or ("Flagged" if is_high_risk else "Pending")),
            "auditor": crow.get("auditor") or "",
            "activeInV02": active_in_v02,
            "riskTier": risk_tier,
            "riskNote": risk_note,
            "isHighRisk": is_high_risk,
        })

    # 4. Queue health & anomaly snapshot
    ops_counts = {
        "waiting_reviewer": 0,
        "waiting_author": 0,
        "v02_candidate": 0,
        "ready_to_merge": 0,
        "design_todo": 0,
        "infra": 0,
        "drafts": 0,
        "pending_ci": 0,
        "no_queue_label": 0,
        "unassigned_reviewer": 0,
    }
    anomalies: dict[str, list[dict]] = {
        "no_queue_label": [],
        "pending_ci": [],
        "unassigned_reviewer": [],
        "closed_appeals": [],
    }
    for p in prs:
        pl = set(p.get("labels") or [])
        tl = (p.get("title") or "").lower()
        if p.get("draft"):
            ops_counts["drafts"] += 1
            continue
        if "infra" in pl or tl.startswith("[infra]"):
            ops_counts["infra"] += 1
            continue
        brief = {"number": p["number"], "title": p["title"], "url": p["url"]}
        if "design-todo" in pl:
            ops_counts["design_todo"] += 1
        elif "v0.2-candidate" in pl:
            ops_counts["v02_candidate"] += 1
        elif "ready-to-merge" in pl:
            ops_counts["ready_to_merge"] += 1
        elif "waiting-on-reviewer" in pl:
            ops_counts["waiting_reviewer"] += 1
            if not (p.get("reviewRequests") or []):
                ops_counts["unassigned_reviewer"] += 1
                anomalies["unassigned_reviewer"].append(brief)
        elif "waiting-on-author" in pl:
            ops_counts["waiting_author"] += 1
        elif "pending-ci" in pl:
            ops_counts["pending_ci"] += 1
            anomalies["pending_ci"].append(brief)
        else:
            ops_counts["no_queue_label"] += 1
            anomalies["no_queue_label"].append(brief)

    try:
        since_7d = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%d")
        q_rej = urllib.parse.quote(f"repo:{REPO} is:pr is:closed is:unmerged label:new-task updated:>={since_7d}", safe="")
        closed_rej_items = get_json(f"https://api.github.com/search/issues?q={q_rej}&per_page=40&sort=updated&order=desc", hdrs).get("items", [])  # type: ignore[union-attr]
        for it in closed_rej_items:
            if not it.get("comments") or not it.get("closed_at"):
                continue
            c_author = ((it.get("user") or {}).get("login") or "").lower()
            closed_at = it.get("closed_at") or ""
            if not c_author:
                continue
            cmts = get_json(f"https://api.github.com/repos/{REPO}/issues/{it['number']}/comments?per_page=30", hdrs)
            after_close = [
                c for c in (cmts if isinstance(cmts, list) else [])
                if (c.get("created_at") or "") > closed_at
                and ((c.get("user") or {}).get("login") or "").lower() != "github-actions[bot]"
            ]
            if after_close and ((after_close[-1].get("user") or {}).get("login") or "").lower() == c_author:
                anomalies["closed_appeals"].append({
                    "number": it["number"],
                    "title": it["title"],
                    "url": it["html_url"],
                    "author": (it.get("user") or {}).get("login", ""),
                    "commented_at": after_close[-1].get("created_at", ""),
                })
    except Exception:
        pass

    ops_health = {"counts": ops_counts, "anomalies": anomalies}

    # 5. AI Pre-Screen telemetry
    ps_path = Path("vle-ops-8k4m/prescreen_stats.json")
    prescreen_base = json.loads(ps_path.read_text(encoding="utf-8")) if ps_path.exists() else {}
    ai_tiers = {"strong_accept": 0, "borderline": 0, "needs_fix": 0, "reject": 0}
    for p in prs:
        pl = set(p.get("labels") or [])
        if "ai:strong-accept" in pl:
            ai_tiers["strong_accept"] += 1
        elif "ai:borderline" in pl:
            ai_tiers["borderline"] += 1
        elif "ai:needs-fix" in pl:
            ai_tiers["needs_fix"] += 1
        elif "ai:reject" in pl:
            ai_tiers["reject"] += 1
    closed_ai_reject = search_count(f"repo:{REPO} is:pr is:closed label:ai:reject", hdrs)
    closed_ai_other = sum(
        search_count(f"repo:{REPO} is:pr is:closed label:{lbl}", hdrs)
        for lbl in ("ai:strong-accept", "ai:borderline", "ai:needs-fix")
    )
    live_ai_labeled = sum(ai_tiers.values()) + closed_ai_reject + closed_ai_other
    usage_re = re.compile(r"<!--\s*vle-prescreen-usage:\s*(\{[^\n]+\})\s*-->")
    tracked_ids = set()
    tracked_in = tracked_out = tracked_tot = 0
    tracked_usd = 0.0
    try:
        for page in range(1, 5):
            batch = get_json(
                f"https://api.github.com/repos/{REPO}/issues/comments?sort=updated&direction=desc&per_page=100&page={page}",
                hdrs,
            )
            if not isinstance(batch, list) or not batch:
                break
            for c in batch:
                cid = c.get("id")
                if cid in tracked_ids:
                    continue
                m = usage_re.search(c.get("body") or "")
                if not m:
                    continue
                try:
                    u = json.loads(m.group(1))
                except Exception:
                    continue
                tracked_ids.add(cid)
                tracked_in += int(u.get("in") or 0)
                tracked_out += int(u.get("out") or 0)
                tracked_tot += int(u.get("total") or (int(u.get("in") or 0) + int(u.get("out") or 0)))
                tracked_usd += float(u.get("usd") or 0.0)
            if len(batch) < 100:
                break
    except Exception:
        pass
    tracked_runs = len(tracked_ids)
    base_labeled = int(prescreen_base.get("baseline_ai_labeled", 40))
    base_cnt = int(prescreen_base.get("baseline_count", prescreen_base.get("count", 0)))
    base_usd = float(prescreen_base.get("baseline_usd", prescreen_base.get("total_usd", 0.0)))
    est_low = float(prescreen_base.get("est_low_usd", 0.08))
    delta_online = max(0, live_ai_labeled - base_labeled)
    untracked_delta = max(0, delta_online - tracked_runs)
    tot_cnt = base_cnt + max(delta_online, tracked_runs)
    tot_usd = round(base_usd + tracked_usd + untracked_delta * est_low, 2)
    prescreen_meta = {
        "count": tot_cnt,
        "total_usd": tot_usd,
        "avg_usd": round(tot_usd / tot_cnt, 2) if tot_cnt else 0.0,
        "tracked_runs": tracked_runs,
        "tracked_in_tokens": tracked_in,
        "tracked_out_tokens": tracked_out,
        "tracked_total_tokens": tracked_tot,
        "tracked_usd": round(tracked_usd, 4),
        "live_ai_labeled": live_ai_labeled,
        "online_since_baseline": delta_online,
        "open_tiers": ai_tiers,
        "closed_reject": closed_ai_reject,
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
    }

    details_core = {"prs": pr_details, "v02": v02_details, "v01": v01_details, "issues": issue_details}
    details_changed = not prev_details or any(prev_details.get(k) != details_core[k] for k in details_core)

    core_new = {
        "staging_branch": STAGING_BRANCH,
        "prs": prs,
        "issues": issues,
        "approved_numbers": sorted(approved_set),
        "v01_tasks": v01_tasks,
        "v02_branch_tasks": v02_branch_tasks,
        "workload": {"reviewers": wl_reviewers, "design": wl_design, "caps": REVIEWER_CAPS},
        "domain_reviewers": DOMAIN_REVIEWERS,
        "prescreen": prescreen_meta,
        "ops_health": ops_health,
        "merge_maintainers": MERGE_MAINTAINERS,
    }
    data_changed = True
    if prev_data:
        old_core = {k: prev_data.get(k) for k in core_new}
        if old_core == core_new and prev_data.get("repo_fingerprint") == cur_fp:
            data_changed = False

    if not data_changed and not details_changed:
        print("No queue/workload/details changes; skip commit.")
        return 0

    now_iso = datetime.now(timezone.utc).isoformat()
    if data_changed:
        snapshot = {"generated_at": now_iso, "repo_fingerprint": cur_fp, **core_new}
        out_path.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    if details_changed:
        details_snap = {"generated_at": now_iso, **details_core}
        details_path.write_text(json.dumps(details_snap, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(
        f"Updated {out_path} & {details_path}: {len(prs)} open PRs, {len(v02_branch_tasks)} branch candidates, "
        f"{len(v01_tasks)} v0.1 tasks, {len(issues)} issues"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
