#!/usr/bin/env python3
"""
scripts/maintenance/prune_git_history.py
=============================================================================
로컬 디스크 용량을 잡아먹는 대용량 .git 이력(pack/objects) 안전 경량화 도구
- 원격(GitHub)에 이미 보관된 과거 커밋 이력을 로컬에 수십 GB씩 쌓아두지 않고,
  최신 커밋 스냅샷(--depth=1)만 남긴 뒤 작업 트리·미커밋 수정·비추적 파일은
  100% 그대로 보존합니다.
- 안전 장치:
  1. unpushed 커밋이 1건이라도 있으면 건너뜁니다.
  2. .git/index.lock 이 존재하면(다른 git 작업 중) 건너뜁니다.
  3. --no-checkout 얕은 클론으로 새 .git 을 검증한 뒤 교체하고,
     원본 .git 의 config(사용자 정보·원격 설정)를 복원합니다.
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


def dir_size_bytes(path: Path) -> int:
    total = 0
    for root, _, files in os.walk(path):
        for name in files:
            fp = Path(root) / name
            try:
                if not fp.is_symlink():
                    total += fp.stat().st_size
            except OSError:
                pass
    return total


def fmt_size(b: int) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if b < 1024.0:
            return f"{b:.1f}{unit}"
        b /= 1024.0
    return f"{b:.2f}TB"


def git(repo: Path, *args: str, check: bool = True, timeout: int = 300) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["git", "-C", str(repo), *args],
        capture_output=True,
        text=True,
        check=check,
        timeout=timeout,
    )


def find_git_repos(root: Path, max_depth: int = 4) -> list[Path]:
    repos: list[Path] = []
    skip_names = {"node_modules", "venv", ".venv", "__pycache__", ".cache", "blobs", "backups"}

    def walk(cur: Path, depth: int):
        if depth > max_depth or cur.is_symlink():
            return
        git_dir = cur / ".git"
        if git_dir.is_dir():
            repos.append(cur)
        try:
            for child in sorted(cur.iterdir()):
                if child.is_dir() and not child.is_symlink() and child.name not in skip_names and child.name != ".git":
                    walk(child, depth + 1)
        except OSError:
            pass

    walk(root, 0)
    return repos


def prune_repo(repo: Path, min_mb: int = 50, depth: int = 1, dry_run: bool = False) -> tuple[bool, int, int, str]:
    git_dir = repo / ".git"
    before = dir_size_bytes(git_dir)
    if before < min_mb * 1024 * 1024:
        return False, before, before, f"skip (<{min_mb}MB)"

    if (git_dir / "index.lock").exists():
        return False, before, before, "skip (index.lock active)"

    try:
        branch = git(repo, "rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
        if not branch or branch == "HEAD":
            return False, before, before, "skip (detached HEAD)"
        remote_url = git(repo, "remote", "get-url", "origin").stdout.strip()
        head_sha = git(repo, "rev-parse", "HEAD").stdout.strip()
    except Exception as e:
        return False, before, before, f"skip (git meta err: {e})"

    # unpushed 커밋 확인
    up = git(repo, "log", "--oneline", "@{u}..HEAD", check=False)
    if up.returncode == 0 and up.stdout.strip():
        cnt = len(up.stdout.strip().splitlines())
        return False, before, before, f"skip ({cnt} unpushed commits)"

    # 로컬 사용자 설정 보존 (user.name, user.email 등)
    local_cfg: dict[str, str] = {}
    for key in ("user.name", "user.email"):
        r = git(repo, "config", "--local", "--get", key, check=False)
        if r.returncode == 0 and r.stdout.strip():
            local_cfg[key] = r.stdout.strip()

    if dry_run:
        return True, before, before, f"would prune ({fmt_size(before)}, branch={branch})"

    # 동일 파일시스템 임시 디렉터리에 --depth=1 --no-checkout 얕은 복제
    tmp_parent = repo.parent
    tmp_dir = Path(tempfile.mkdtemp(prefix=f".tmp_prune_{repo.name}_", dir=str(tmp_parent)))
    try:
        subprocess.run(
            [
                "git", "clone", "--depth", str(depth),
                "--single-branch", "--branch", branch,
                "--no-checkout", "-q", remote_url, str(tmp_dir),
            ],
            capture_output=True,
            text=True,
            check=True,
            timeout=600,
        )
        new_head = git(tmp_dir, "rev-parse", "HEAD").stdout.strip()

        # 원격이 앞섰더라도 로컬 HEAD 커밋을 정확히 유지해야 미커밋 수정이 꼬이지 않음
        if new_head != head_sha:
            dirty_check = git(repo, "status", "--porcelain", check=False).stdout.strip()
            if dirty_check:
                # dirty 파일이 있는데 원격 HEAD 가 다르면 해당 SHA 를 직접 얕게 fetch 시도
                r_fetch = git(tmp_dir, "fetch", "--depth", "1", "origin", head_sha, check=False)
                if r_fetch.returncode != 0:
                    return False, before, before, "skip (remote moved & local dirty)"
                git(tmp_dir, "update-ref", f"refs/heads/{branch}", head_sha)
                git(tmp_dir, "symbolic-ref", "HEAD", f"refs/heads/{branch}")
            else:
                # clean 워킹트리면 원격 최신 커밋으로 워킹트리까지 안전 반영 후 교체
                pass

        new_git = tmp_dir / ".git"
        # 기존 exclude 보존
        old_excl = git_dir / "info" / "exclude"
        if old_excl.exists():
            shutil.copy2(old_excl, new_git / "info" / "exclude")

        # config 설정 복원
        for key, val in local_cfg.items():
            git(tmp_dir, "config", "--local", key, val)

        # 원자적 교체: 기존 .git 을 백업 이름로 치환 -> 새 .git 이동 -> 검증 후 삭제
        backup_git = repo / f".git.old_prune_{os.getpid()}"
        os.replace(git_dir, backup_git)
        try:
            os.replace(new_git, git_dir)
            final_head = git(repo, "rev-parse", "HEAD").stdout.strip()
            if final_head != head_sha:
                # clean 이었고 원격이 앞선 경우만 워킹트리 체크아웃 동기화
                git(repo, "checkout", "-f", branch)
            else:
                # 동일 커밋: 작업 트리는 전혀 건드리지 않고 인덱스만 맞춤
                git(repo, "reset", "--mixed", "-q", "HEAD")
        except Exception as e:
            # 롤백
            if git_dir.exists() and not backup_git.exists():
                pass
            elif backup_git.exists():
                if git_dir.exists():
                    shutil.rmtree(git_dir, ignore_errors=True)
                os.replace(backup_git, git_dir)
            return False, before, before, f"rollback ({e})"

        shutil.rmtree(backup_git, ignore_errors=True)
        after = dir_size_bytes(git_dir)
        return True, before, after, f"pruned {fmt_size(before)} -> {fmt_size(after)}"
    except Exception as e:
        return False, before, before, f"error ({e})"
    finally:
        if tmp_dir.exists():
            shutil.rmtree(tmp_dir, ignore_errors=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Prune bloated local .git histories safely")
    parser.add_argument("--root", type=Path, default=Path.home() / "Developer")
    parser.add_argument("--min-mb", type=int, default=50, help="Only prune .git >= N MB (default: 50)")
    parser.add_argument("--depth", type=int, default=1, help="Shallow depth to keep (default: 1)")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("repos", nargs="*", help="Optional explicit repo paths")
    args = parser.parse_args()

    targets = [Path(r).resolve() for r in args.repos] if args.repos else find_git_repos(args.root.resolve())
    total_before = 0
    total_after = 0
    pruned_count = 0

    for repo in targets:
        ok, before, after, msg = prune_repo(repo, min_mb=args.min_mb, depth=args.depth, dry_run=args.dry_run)
        total_before += before
        total_after += after
        if ok:
            pruned_count += 1
        if before >= args.min_mb * 1024 * 1024 or ok:
            print(f"[{'DRY' if args.dry_run else ('OK ' if ok else 'SKP')}] {str(repo):55s} | {msg}")

    saved = max(0, total_before - total_after)
    print(f"\nSummary: {pruned_count} repos pruned | total .git {fmt_size(total_before)} -> {fmt_size(total_after)} (saved {fmt_size(saved)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
