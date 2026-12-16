#!/usr/bin/env python3
"""Commit the current working tree to GitHub through the Git Data API.

This exists as a fallback for machines without a git executable.  It uses the
authenticated GitHub CLI (`gh auth token`) and the official REST API: blob,
tree, commit, then fast-forward `main`.  No token is written anywhere.

Examples:
    py tools/sync_github.py --dry-run
    py tools/sync_github.py -m "说明改动"
    py tools/sync_github.py -m "移除旧预览" --delete docs/preview-modern.png

Deletions are explicit on purpose: remote-only files are never removed by
accident, which protects hand-maintained files that might not be in a partial
working copy.  Changes are detected by comparing Git blob SHAs with the remote
`main` tree, so only modified/added files are uploaded.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPO = os.environ.get("ATLAS_GITHUB_REPO", "JerryGriffin/huaxia-atlas")
BRANCH = os.environ.get("ATLAS_GITHUB_BRANCH", "main")
API = "https://api.github.com"
IGNORE_DIRS = {".git", ".build", "node_modules"}
IGNORE_NAMES = {".DS_Store", "Thumbs.db"}


def gh_executable():
    for candidate in (
        os.environ.get("GH_BIN"),
        shutil.which("gh"),
        r"C:\Program Files\GitHub CLI\gh.exe",
    ):
        if candidate and Path(candidate).exists():
            return candidate
    raise SystemExit("找不到 gh CLI；请安装 GitHub CLI 并先执行 gh auth login")


def gh_token():
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    if token:
        return token.strip()
    run = subprocess.run([gh_executable(), "auth", "token"], capture_output=True, text=True, check=False)
    if run.returncode != 0 or not run.stdout.strip():
        raise SystemExit("gh 未登录或无法取得 token：" + (run.stderr or "").strip()[:300])
    return run.stdout.strip()


def request(token, method, path, payload=None):
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        API + path, data=data, method=method,
        headers={
            "Authorization": "Bearer " + token,
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "huaxia-atlas-sync",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            body = resp.read()
            return json.loads(body.decode("utf-8")) if body else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:1200]
        raise SystemExit("GitHub API %s %s -> HTTP %s\n%s" % (method, path, exc.code, detail))


def blob_sha(data: bytes) -> str:
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def local_tree():
    found = {}
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = sorted(d for d in dirnames if d not in IGNORE_DIRS)
        for name in sorted(filenames):
            if name in IGNORE_NAMES or name.endswith(".log"):
                continue
            path = Path(dirpath) / name
            rel = path.relative_to(ROOT).as_posix()
            data = path.read_bytes()
            found[rel] = {"sha": blob_sha(data), "size": len(data), "path": path}
    return found


def current_ref(token):
    ref = request(token, "GET", "/repos/%s/git/ref/heads/%s" % (REPO, BRANCH))
    parent = ref["object"]["sha"]
    commit = request(token, "GET", "/repos/%s/git/commits/%s" % (REPO, parent))
    tree = request(token, "GET", "/repos/%s/git/trees/%s?recursive=1" % (REPO, commit["tree"]["sha"]))
    if tree.get("truncated"):
        raise SystemExit("远程 tree 过大被截断，当前同步脚本不支持")
    blobs = {item["path"]: item for item in tree["tree"] if item["type"] == "blob"}
    return parent, commit["tree"]["sha"], blobs


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true", help="只列出将上传/删除的文件，不创建提交")
    parser.add_argument("-m", "--message", default="", help="提交说明")
    parser.add_argument("--delete", action="append", default=[], metavar="PATH", help="明确指定要从远程删除的文件，可重复")
    args = parser.parse_args()

    token = gh_token()
    local = local_tree()
    parent, base_tree, remote = current_ref(token)
    changed = [p for p, m in local.items() if p not in remote or remote[p]["sha"] != m["sha"]]
    deleted = []
    for p in args.delete:
        p = p.replace("\\", "/").lstrip("/")
        if p in local:
            raise SystemExit("--delete 指定的文件仍在本地工作树：%s" % p)
        if p in remote and p not in deleted:
            deleted.append(p)

    print("仓库 %s @ %s；父提交 %s" % (REPO, BRANCH, parent[:12]))
    print("新增/修改 %d 个，删除 %d 个" % (len(changed), len(deleted)))
    for p in changed:
        tag = "A" if p not in remote else "M"
        print("  %s %s (%d bytes)" % (tag, p, local[p]["size"]))
    for p in deleted:
        print("  D %s" % p)
    if args.dry_run:
        return
    if not changed and not deleted:
        print("远程 main 已与本地一致，无需同步。")
        return
    if not args.message.strip():
        raise SystemExit("实际同步需要 -m/--message，提交说明不能为空")

    uploaded = {}
    for path in changed:
        data = local[path]["path"].read_bytes()
        blob = request(token, "POST", "/repos/%s/git/blobs" % REPO,
                       {"content": base64.b64encode(data).decode("ascii"), "encoding": "base64"})
        uploaded[path] = blob["sha"]
        print("blob", path, uploaded[path][:12])

    entries = []
    for path in changed:
        entries.append({
            "path": path,
            "mode": remote.get(path, {}).get("mode", "100644"),
            "type": "blob",
            "sha": uploaded[path],
        })
    for path in deleted:
        entries.append({"path": path, "mode": remote.get(path, {}).get("mode", "100644"), "type": "blob", "sha": None})

    tree = request(token, "POST", "/repos/%s/git/trees" % REPO, {"base_tree": base_tree, "tree": entries})
    user = request(token, "GET", "/user")
    ident = {
        "name": user.get("name") or user.get("login") or "GitHub Sync",
        "email": "%s+%s@users.noreply.github.com" % (user.get("id", 0), user.get("login", "user")),
    }
    commit = request(token, "POST", "/repos/%s/git/commits" % REPO, {
        "message": args.message.strip(), "tree": tree["sha"], "parents": [parent],
        "author": ident, "committer": ident,
    })
    request(token, "PATCH", "/repos/%s/git/refs/heads/%s" % (REPO, BRANCH),
            {"sha": commit["sha"], "force": False})
    # Verify the branch tip is the commit we just created.
    for _ in range(10):
        tip = request(token, "GET", "/repos/%s/git/ref/heads/%s" % (REPO, BRANCH))["object"]["sha"]
        if tip == commit["sha"]:
            print("已同步：%s / %s" % (REPO, BRANCH))
            print("提交：https://github.com/%s/commit/%s" % (REPO, commit["sha"]))
            return
        time.sleep(1)
    raise SystemExit("提交已创建但远程 ref 校验失败：%s" % commit["sha"])


if __name__ == "__main__":
    main()
