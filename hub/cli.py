"""管理指令：python -m hub.cli <serve|member|token|invite|revoke|backup>"""
import argparse
import hashlib
import json
import shutil
import sqlite3
import sys
import tempfile
from datetime import datetime
from pathlib import Path

from .store import Store

ROOT = Path(__file__).resolve().parent.parent
DB = ROOT / "data" / "hub.db"
CONFIG = ROOT / "data" / "config.json"   # {"port": 9487, "allowed_hosts": [...], "backup_dir": "..."}
KEEP = 30


def backup(db: Path, dest: Path) -> Path:
    """先在本機做一致的快照，再複製到備份資料夾，最後讀回來比對；任何一步不對就報錯。"""
    dest.mkdir(parents=True, exist_ok=True)
    target = dest / f"hub-{datetime.now():%Y%m%d-%H%M%S}.db"
    with tempfile.TemporaryDirectory() as tmp:
        snap = Path(tmp) / "snap.db"
        src, out = sqlite3.connect(db), sqlite3.connect(snap)
        try:
            src.backup(out)
            if out.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise RuntimeError("快照完整性檢查失敗")
        finally:
            out.close()
            src.close()
        shutil.copyfile(snap, target)
        if hashlib.sha256(target.read_bytes()).digest() != hashlib.sha256(snap.read_bytes()).digest():
            raise RuntimeError(f"{target} 讀回來的內容與快照不同")
    for old in sorted(dest.glob("hub-*.db"))[:-KEEP]:
        old.unlink()
    return target


def main():
    p = argparse.ArgumentParser(prog="hub")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("serve")
    m = sub.add_parser("member")
    m.add_argument("name")
    m.add_argument("--company", action="store_true", help="可以看公司資料")
    for c in ("token", "invite", "revoke"):
        sub.add_parser(c).add_argument("name")
    sub.add_parser("backup")
    a = p.parse_args()
    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    store = Store(DB)
    if a.cmd == "serve":
        import uvicorn
        from .server import build_app
        if sys.stderr is None:  # pythonw 沒有主控台，記錄改寫檔案
            sys.stdout = sys.stderr = open(ROOT / "data" / "server.log", "a", encoding="utf-8", buffering=1)
        uvicorn.run(build_app(store, cfg["allowed_hosts"]), host="127.0.0.1", port=cfg["port"], access_log=False)
    elif a.cmd == "member":
        store.add_member(a.name, a.company)
    elif a.cmd == "backup":
        line = f"{datetime.now():%Y-%m-%d %H:%M:%S} "
        try:
            line += f"OK {backup(DB, Path(cfg['backup_dir']))}"
        except Exception as e:
            line += f"FAILED {e!r}"
            raise
        finally:
            with open(ROOT / "data" / "backup.log", "a", encoding="utf-8") as f:
                f.write(line + "\n")
    elif a.cmd == "revoke":
        store.revoke(a.name)
    else:
        print(store.issue_token(a.name) if a.cmd == "token" else store.invite(a.name))


if __name__ == "__main__":
    main()
