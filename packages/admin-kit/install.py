#!/usr/bin/env python3
"""공통 관리 화면 키트를 서비스 저장소에 설치한다.

  python3 install.py <저장소 경로> --service services/<id>.json [--admin-dir admin] [--data-prefix ""] [--pages pages.yml]

복사하는 것: <admin-dir>/{index.html,admin.css,admin.js,auth.js,service.json}, scripts/admin_status.py, .github/workflows/admin-status.yml
service.json 이 서비스마다 다른 유일한 파일이다(자료 경로·주기·KPI·링크).
"""
import argparse, json, shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent
V = "20261211a"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("target")
    ap.add_argument("--service", required=True)
    ap.add_argument("--admin-dir", default="admin")
    ap.add_argument("--pages", default="pages.yml")
    ap.add_argument("--no-workflow", action="store_true", help="상태 생성을 배포 워크플로 안에서 하는 서비스(캐시 복원 자료를 재야 할 때)")
    a = ap.parse_args()
    target, cfg = Path(a.target), json.loads(Path(a.service).read_text(encoding="utf-8"))
    admin = target / a.admin_dir
    admin.mkdir(parents=True, exist_ok=True)
    for name in ("admin.css", "admin.js", "auth.js"):
        shutil.copyfile(HERE / "template/admin" / name, admin / name)
    html = (HERE / "template/admin/index.html").read_text(encoding="utf-8").replace("__NAME__", cfg["name"]).replace("__V__", V)
    (admin / "index.html").write_text(html, encoding="utf-8")
    (admin / "service.json").write_text(json.dumps(cfg, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (target / "scripts").mkdir(exist_ok=True)
    script = (HERE / "template/scripts/admin_status.py").read_text(encoding="utf-8")
    if a.admin_dir != "admin":
        script = script.replace('ROOT / "admin" / "service.json"', f'ROOT / "{a.admin_dir}" / "service.json"')
    (target / "scripts/admin_status.py").write_text(script, encoding="utf-8")
    if a.no_workflow:
        print("설치 완료(워크플로 없음):", target)
        return
    wf = target / ".github/workflows"
    wf.mkdir(parents=True, exist_ok=True)
    (wf / "admin-status.yml").write_text((HERE / "template/.github/workflows/admin-status.yml").read_text(encoding="utf-8").replace("__PAGES__", a.pages), encoding="utf-8")
    print("설치 완료:", target)


if __name__ == "__main__":
    main()
