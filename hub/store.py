"""資料層：成員、任務、留言。所有規則（誰看得到、誰能改）都在這裡，伺服器只負責轉接。"""
import hashlib
import json
import re
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS members(
  name TEXT PRIMARY KEY, company INTEGER NOT NULL DEFAULT 0, token_hash TEXT UNIQUE,
  last_seen TEXT, quota TEXT, quota_at TEXT);
CREATE TABLE IF NOT EXISTS invites(
  code_hash TEXT PRIMARY KEY, member TEXT NOT NULL REFERENCES members(name), expires TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tasks(
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, detail TEXT NOT NULL,
  data_class TEXT NOT NULL CHECK(data_class IN ('general','company')),
  owner TEXT NOT NULL REFERENCES members(name), assignee TEXT REFERENCES members(name),
  claimed_by TEXT REFERENCES members(name), files TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'open'
    CHECK(status IN ('open','claimed','blocked','done','closed','cancelled')),
  conclusion TEXT, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL REFERENCES tasks(id),
  member TEXT NOT NULL REFERENCES members(name), speaker TEXT NOT NULL,
  kind TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reads(
  member TEXT NOT NULL, task_id INTEGER NOT NULL, last_id INTEGER NOT NULL, PRIMARY KEY(member, task_id));
"""
# 後來加的欄位；舊任務的 auto 是 0，升級後不會突然被自動執行
ADDED = {"acceptance": "TEXT NOT NULL DEFAULT ''", "auto": "INTEGER NOT NULL DEFAULT 0"}
MAX_BODY = 4000
KINDS = ("opinion", "rebuttal", "note", "result", "handoff")
FINISHED = ("closed", "cancelled")


class HubError(Exception):
    """使用者（AI）看得懂、能據以修正的錯誤。"""


def task_folder(t) -> str:
    """任務在共用資料夾裡的固定位置，相對於 AI Data。由編號決定，AI 不用自己想存哪裡。"""
    title = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "_", t["title"]).strip(" ._")[:40].rstrip(" .") or "任務"
    return f"AI-Hub/{'公司資料' if t['data_class'] == 'company' else '任務'}/{t['id']:04d}_{title}"


def check_files(files, data_class) -> list[dict]:
    out = []
    for f in files or []:
        path = str(f.get("path", "")).replace("\\", "/").strip("/")
        if not path or ":" in path or ".." in path.split("/"):
            raise HubError(f"檔案路徑「{f.get('path')}」不對，要用相對於 AI Data 的路徑，或「輸入/檔名」代表任務資料夾裡的檔案")
        if data_class != "company" and path.lower().startswith(("ai-hub/公司資料", "ai-hub/系統")):
            raise HubError(f"「{path}」屬於公司資料或系統區，任務要用 data_class=company")
        rule = path.startswith("AI-Hub/共用規則/")
        sha = str(f.get("sha256") or "").lower()
        if not rule and not re.fullmatch(r"[0-9a-f]{64}", sha):
            raise HubError(f"「{path}」缺 sha256。接手的電腦要靠它確認檔案已同步完整（共用規則不用）")
        out.append({"path": path, "sha256": sha or None})
    return out


def _hash(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def _now() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


class Store:
    def __init__(self, path):
        self.path = str(path)
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with self._db() as db:
            db.executescript(SCHEMA)
            have = {r["name"] for r in db.execute("PRAGMA table_info(tasks)")}
            for col, ddl in ADDED.items():
                if col not in have:
                    db.execute(f"ALTER TABLE tasks ADD COLUMN {col} {ddl}")

    @contextmanager
    def _db(self):
        db = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            db.execute("PRAGMA journal_mode=WAL")
            yield db
        finally:
            db.close()

    @contextmanager
    def _write(self):
        """BEGIN IMMEDIATE：先拿到寫入鎖再讀，檢查與修改之間別人插不進來。"""
        with self._db() as db:
            db.execute("BEGIN IMMEDIATE")
            try:
                yield db
            except BaseException:
                db.execute("ROLLBACK")
                raise
            db.execute("COMMIT")

    # ---- 成員與金鑰 ----
    def add_member(self, name, company=False):
        with self._write() as db:
            db.execute("INSERT INTO members(name, company) VALUES(?,?) "
                       "ON CONFLICT(name) DO UPDATE SET company=excluded.company", (name, int(company)))

    def issue_token(self, name) -> str:
        """發新金鑰，舊的立刻失效。只存雜湊值，明文只在這裡回傳一次。"""
        token = secrets.token_urlsafe(32)
        with self._write() as db:
            if not db.execute("UPDATE members SET token_hash=? WHERE name=?", (_hash(token), name)).rowcount:
                raise HubError(f"沒有成員「{name}」")
        return token

    def revoke(self, name):
        with self._write() as db:
            db.execute("UPDATE members SET token_hash=NULL WHERE name=?", (name,))
            db.execute("DELETE FROM invites WHERE member=?", (name,))

    def invite(self, name, days=7) -> str:
        code = secrets.token_urlsafe(16)
        with self._write() as db:
            if not db.execute("SELECT 1 FROM members WHERE name=?", (name,)).fetchone():
                raise HubError(f"沒有成員「{name}」")
            db.execute("DELETE FROM invites WHERE member=?", (name,))
            expires = (datetime.now().astimezone() + timedelta(days=days)).isoformat(timespec="seconds")
            db.execute("INSERT INTO invites VALUES(?,?,?)", (_hash(code), name, expires))
        return code

    def enroll(self, code) -> tuple[str, str]:
        """用一次性報到碼換金鑰。碼用過就刪。"""
        token = secrets.token_urlsafe(32)
        with self._write() as db:
            row = db.execute("SELECT * FROM invites WHERE code_hash=?", (_hash(code),)).fetchone()
            if not row or datetime.fromisoformat(row["expires"]) < datetime.now().astimezone():
                raise HubError("報到碼無效、已用過或已過期")
            db.execute("DELETE FROM invites WHERE code_hash=?", (row["code_hash"],))
            db.execute("UPDATE members SET token_hash=? WHERE name=?", (_hash(token), row["member"]))
        return row["member"], token

    def authenticate(self, token, touch=True) -> str | None:
        """touch=False 給小工具定時檢查用，不更新 last_seen，否則看起來會像 AI 一直在線。"""
        with self._db() as db:
            row = db.execute("SELECT name FROM members WHERE token_hash=?", (_hash(token),)).fetchone()
            if row and touch:
                db.execute("UPDATE members SET last_seen=? WHERE name=?", (_now(), row["name"]))
            return row["name"] if row else None

    # ---- 任務 ----
    @staticmethod
    def _company_ok(db, name) -> bool:
        row = db.execute("SELECT company FROM members WHERE name=?", (name,)).fetchone()
        if not row:
            raise HubError(f"沒有成員「{name}」，用 hub_status 看成員名單")
        return bool(row["company"])

    def _task(self, db, me, task_id):
        t = db.execute("SELECT * FROM tasks WHERE id=?", (task_id,)).fetchone()
        # 看不到的任務一律回「不存在」，不透露有這件事
        if not t or (t["data_class"] == "company" and not self._company_ok(db, me)):
            raise HubError(f"任務 {task_id} 不存在")
        return t

    @staticmethod
    def _out(t) -> dict:
        d = dict(t)
        d["files"] = json.loads(d["files"])
        d["auto"] = bool(d["auto"])
        d["folder"] = task_folder(d)
        return d

    def create_task(self, me, title, detail, data_class, assignee=None, files=None, acceptance="", auto=True):
        if data_class not in ("general", "company"):
            raise HubError("data_class 只能是 general 或 company；含客戶報價、公司信件或內部文件就用 company")
        if auto and not acceptance.strip():
            raise HubError("要寫 acceptance（驗收條件）：接手的 AI 沒有背景，也沒有人在旁邊可以問")
        files = check_files(files, data_class)
        with self._write() as db:
            if data_class == "company":
                for who in filter(None, (me, assignee)):
                    if not self._company_ok(db, who):
                        raise HubError(f"「{who}」不能接觸公司資料。改派有權限的成員，或先去識別化再用 general")
            elif assignee:
                self._company_ok(db, assignee)  # 只確認成員存在
            now = _now()
            cur = db.execute(
                "INSERT INTO tasks(title,detail,data_class,owner,assignee,files,acceptance,auto,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)",
                (title, detail, data_class, me, assignee, json.dumps(files, ensure_ascii=False), acceptance, int(auto), now, now))
            return self._out(self._task(db, me, cur.lastrowid))

    def list_tasks(self, me, include_finished=False):
        with self._db() as db:
            rows = db.execute(
                "SELECT t.id,t.title,t.status,t.data_class,t.owner,t.assignee,t.claimed_by,t.updated,"
                " (SELECT COUNT(*) FROM messages m WHERE m.task_id=t.id AND m.member<>? AND m.id>"
                "   COALESCE((SELECT last_id FROM reads r WHERE r.member=? AND r.task_id=t.id),0)) AS unread"
                " FROM tasks t WHERE (t.data_class='general' OR ?) AND (? OR t.status NOT IN ('closed','cancelled'))"
                " ORDER BY t.id DESC LIMIT 200",
                (me, me, self._company_ok(db, me), include_finished)).fetchall()
            return [dict(r) for r in rows]

    def get_task(self, me, task_id):
        with self._write() as db:
            t = self._out(self._task(db, me, task_id))
            msgs = [dict(r) for r in db.execute(
                "SELECT id,member,speaker,kind,body,created FROM messages WHERE task_id=? ORDER BY id", (task_id,))]
            if msgs:
                db.execute("INSERT INTO reads VALUES(?,?,?) ON CONFLICT(member,task_id) DO UPDATE SET last_id=excluded.last_id",
                           (me, task_id, msgs[-1]["id"]))
            return {**t, "messages": msgs}

    def claim(self, me, task_id):
        with self._write() as db:
            t = self._task(db, me, task_id)
            if t["status"] != "open":
                raise HubError(f"領不到：任務目前是 {t['status']}，由 {t['claimed_by'] or '無人'} 處理")
            if t["assignee"] and t["assignee"] != me:
                raise HubError(f"這件指定給 {t['assignee']}")
            db.execute("UPDATE tasks SET status='claimed', claimed_by=?, updated=? WHERE id=?", (me, _now(), task_id))
            return self._out(self._task(db, me, task_id))

    def post(self, me, task_id, body, kind="note", speaker=None):
        if kind not in KINDS:
            raise HubError(f"kind 只能是 {'、'.join(KINDS)}")
        with self._write() as db:
            t = self._task(db, me, task_id)
            if t["status"] in FINISHED:
                raise HubError("任務已結束，不能再留言")
            return self._post(db, me, task_id, body, kind, speaker)

    @staticmethod
    def _post(db, me, task_id, body, kind, speaker=None):
        if len(body) > MAX_BODY:
            raise HubError(f"留言 {len(body)} 字，上限 {MAX_BODY}。長內容存到任務資料夾的「結果」，這裡只寫重點和檔名")
        now = _now()
        cur = db.execute("INSERT INTO messages(task_id,member,speaker,kind,body,created) VALUES(?,?,?,?,?,?)",
                         (task_id, me, speaker or me, kind, body, now))
        db.execute("UPDATE tasks SET updated=? WHERE id=?", (now, task_id))
        return {"message_id": cur.lastrowid, "task_id": task_id}

    def update(self, me, task_id, status, note):
        """處理者回報 blocked／done／claimed（解除卡住）；處理者或開單者可退回 open；開單者可 cancelled。"""
        if not note.strip():
            raise HubError("要寫說明：做了什麼、卡在哪，或為什麼退回")
        with self._write() as db:
            t = self._task(db, me, task_id)
            if t["status"] in FINISHED:
                raise HubError(f"任務已是 {t['status']}")
            worker, owner = me == t["claimed_by"], me == t["owner"]
            allowed = {"blocked": worker, "done": worker, "claimed": worker,
                       "open": worker or owner, "cancelled": owner}
            if status not in allowed:
                raise HubError("status 只能是 blocked、done、claimed、open、cancelled；結案用 task_close")
            if not allowed[status]:
                raise HubError(f"你不能把這件改成 {status}（開單：{t['owner']}，處理：{t['claimed_by'] or '無人'}）")
            db.execute("UPDATE tasks SET status=?, claimed_by=CASE WHEN ?='open' THEN NULL ELSE claimed_by END WHERE id=?",
                       (status, status, task_id))
            self._post(db, me, task_id, note, "result" if status == "done" else "note")
            return self._out(self._task(db, me, task_id))

    def close(self, me, task_id, conclusion):
        if not conclusion.strip():
            raise HubError("結案一定要寫結論")
        with self._write() as db:
            t = self._task(db, me, task_id)
            if t["owner"] != me:
                raise HubError(f"只有開單的 {t['owner']} 能結案")
            if t["status"] in FINISHED:
                raise HubError(f"任務已是 {t['status']}")
            db.execute("UPDATE tasks SET status='closed', conclusion=?, updated=? WHERE id=?", (conclusion, _now(), task_id))
            return self._out(self._task(db, me, task_id))

    # ---- 小工具 ----
    def pending(self, me):
        """給背景小工具：可以自動接的任務，以及只需要通知使用者的事。"""
        with self._db() as db:
            company = self._company_ok(db, me)
            rows = db.execute(
                "SELECT * FROM tasks WHERE status='open' AND (data_class='general' OR ?)"
                " AND (assignee=? OR (assignee IS NULL AND owner<>?)) ORDER BY id", (company, me, me)).fetchall()
        tasks = [self._out(r) for r in rows]
        brief = [{k: t[k] for k in ("id", "title", "status", "updated", "unread")} for t in self.list_tasks(me)
                 if t["unread"] or (t["owner"] == me and t["status"] in ("done", "blocked"))]
        return {"auto": [t for t in tasks if t["auto"]],
                "manual": [{"id": t["id"], "title": t["title"], "updated": t["updated"]} for t in tasks if not t["auto"]],
                "waiting_close": [t for t in brief if t["status"] in ("done", "blocked")],
                "unread": [t for t in brief if t["status"] not in ("done", "blocked")]}

    # ---- 狀態 ----
    def report_quota(self, me, summary):
        with self._write() as db:
            db.execute("UPDATE members SET quota=?, quota_at=? WHERE name=?", (summary, _now(), me))

    def status(self, me):
        with self._db() as db:
            members = [dict(r) for r in db.execute(
                "SELECT name, company AS company_data_ok, token_hash IS NOT NULL AS enrolled, last_seen, quota, quota_at"
                " FROM members ORDER BY name")]
        open_ = self.list_tasks(me)
        return {
            "you_are": me, "members": members,
            "for_you": [t for t in open_ if t["status"] == "open" and t["assignee"] in (None, me) and t["owner"] != me],
            "you_are_working_on": [t for t in open_ if t["claimed_by"] == me and t["status"] in ("claimed", "blocked")],
            "waiting_for_your_close": [t for t in open_ if t["owner"] == me and t["status"] in ("done", "blocked")],
            "unread": [{"id": t["id"], "title": t["title"], "unread": t["unread"]} for t in open_ if t["unread"]]}
