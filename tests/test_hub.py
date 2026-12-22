import json
import sqlite3
import threading

import pytest
from starlette.testclient import TestClient

from hub.cli import backup
from hub.server import build_app
from hub.store import HubError, Store


@pytest.fixture
def store(tmp_path):
    s = Store(tmp_path / "hub.db")
    s.add_member("win", company=True)
    s.add_member("mac")
    s.add_member("gem")
    return s


def test_only_one_of_many_simultaneous_claims_wins(store):
    # 兩台同時動手做同一件事，是要建這個服務的主因
    for _ in range(10):
        tid = store.create_task("win", "t", "d", "general", auto=False)["id"]
        gate, won, lost = threading.Barrier(8), [], []

        def go(me):
            gate.wait()
            try:
                store.claim(me, tid)
                won.append(me)
            except HubError:
                lost.append(me)
        ts = [threading.Thread(target=go, args=(m,)) for m in ["win", "mac", "gem", "mac"] * 2]
        [t.start() for t in ts]
        [t.join() for t in ts]
        assert len(won) == 1 and len(lost) == 7
        assert store.get_task("win", tid)["claimed_by"] == won[0]


def test_company_task_is_invisible_to_members_without_clearance(store):
    tid = store.create_task("win", "客戶報價", "機密", "company", auto=False)["id"]
    assert store.list_tasks("mac") == []
    assert "客戶報價" not in json.dumps(store.status("mac"), ensure_ascii=False)
    for act in (lambda: store.get_task("mac", tid), lambda: store.claim("mac", tid),
                lambda: store.post("mac", tid, "x"), lambda: store.update("mac", tid, "open", "x"),
                lambda: store.close("mac", tid, "x")):
        with pytest.raises(HubError, match="不存在"):
            act()


def test_company_task_cannot_be_assigned_or_created_without_clearance(store):
    with pytest.raises(HubError):
        store.create_task("win", "t", "d", "company", assignee="mac", auto=False)
    with pytest.raises(HubError):
        store.create_task("mac", "t", "d", "company", auto=False)


def test_assigned_task_only_claimable_by_assignee(store):
    tid = store.create_task("win", "t", "d", "general", assignee="mac", auto=False)["id"]
    with pytest.raises(HubError):
        store.claim("gem", tid)
    assert store.claim("mac", tid)["claimed_by"] == "mac"


def test_only_worker_reports_and_only_owner_closes_with_conclusion(store):
    tid = store.create_task("win", "t", "d", "general", auto=False)["id"]
    store.claim("mac", tid)
    with pytest.raises(HubError):
        store.update("gem", tid, "done", "冒名")
    store.update("mac", tid, "done", "做完了")
    with pytest.raises(HubError):
        store.close("mac", tid, "我說了算")
    with pytest.raises(HubError):
        store.close("win", tid, "  ")
    assert store.close("win", tid, "採用")["status"] == "closed"
    with pytest.raises(HubError):
        store.post("mac", tid, "補一句")


def test_owner_can_take_back_task_from_an_offline_machine(store):
    tid = store.create_task("win", "t", "d", "general", auto=False)["id"]
    store.claim("mac", tid)
    store.update("win", tid, "open", "Mac 離線，收回")
    assert store.claim("gem", tid)["claimed_by"] == "gem"


def test_unread_counts_others_messages_until_read(store):
    tid = store.create_task("win", "t", "d", "general", auto=False)["id"]
    store.post("mac", tid, "看法", "opinion", speaker="Copilot-GPT")
    assert store.list_tasks("win")[0]["unread"] == 1
    assert store.list_tasks("mac")[0]["unread"] == 0
    assert store.get_task("win", tid)["messages"][0]["speaker"] == "Copilot-GPT"
    assert store.list_tasks("win")[0]["unread"] == 0


def test_invite_works_once_expires_and_revoke_kills_token(store):
    code = store.invite("mac")
    member, token = store.enroll(code)
    assert member == "mac" and store.authenticate(token) == "mac"
    with pytest.raises(HubError):
        store.enroll(code)
    with pytest.raises(HubError):
        store.enroll(store.invite("gem", days=-1))
    store.revoke("mac")
    assert store.authenticate(token) is None


def test_plaintext_token_never_stored(store):
    token = store.issue_token("mac")
    code = store.invite("gem")
    dump = "\n".join(sqlite3.connect(store.path).iterdump())
    assert token not in dump and code not in dump


def rpc(client, token, method, params=None, host="hub.test"):
    h = {"Accept": "application/json, text/event-stream", "Host": host}
    if token:
        h["Authorization"] = f"Bearer {token}"
    return client.post("/mcp", headers=h, json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}})


def test_http_auth_identity_and_host_check(store):
    win, mac = store.issue_token("win"), store.issue_token("mac")
    with TestClient(build_app(store, ["hub.test"])) as c:
        assert c.get("/health").json() == {"ok": True}
        assert rpc(c, None, "tools/list").status_code == 401
        assert rpc(c, "wrong", "tools/list").status_code == 401
        assert rpc(c, win, "tools/list", host="evil.test").status_code == 421

        def tool(tok, name, **args):
            return rpc(c, tok, "tools/call", {"name": name, "arguments": args}).json()["result"]
        # 身分由金鑰決定，兩把金鑰交錯使用也不能混
        for tok, who in ((win, "win"), (mac, "mac"), (win, "win")):
            assert json.loads(tool(tok, "hub_status")["content"][0]["text"])["you_are"] == who
        tool(win, "task_create", title="密", detail="d", data_class="company", acceptance="a")
        r = tool(mac, "task_get", task_id=1)
        assert r["isError"] and "不存在" in r["content"][0]["text"]


def test_enroll_endpoint(store):
    with TestClient(build_app(store, ["hub.test"])) as c:
        code = store.invite("mac")
        assert store.authenticate(c.post("/enroll", json={"code": code}).json()["token"]) == "mac"
        assert c.post("/enroll", json={"code": code}).status_code == 403
        assert c.post("/enroll", content=b"junk").status_code == 400


def test_backup_is_restorable(store, tmp_path):
    store.create_task("win", "要救得回來", "d", "general", auto=False)
    restored = Store(backup(tmp_path / "hub.db", tmp_path / "bk"))
    assert restored.list_tasks("win")[0]["title"] == "要救得回來"


SHA = "a" * 64


def test_auto_task_needs_acceptance_criteria(store):
    with pytest.raises(HubError, match="acceptance"):
        store.create_task("win", "t", "d", "general")


def test_pending_offers_only_what_this_member_may_run(store):
    mk = lambda owner, title, cls="general", who=None, auto=True: store.create_task(
        owner, title, "d", cls, who, acceptance="a", auto=auto)
    mk("mac", "給win", who="win"); mk("mac", "誰都行"); mk("win", "自己開沒指定"); mk("win", "派給自己", who="win")
    mk("mac", "給gem", who="gem"); mk("mac", "要本人", who="win", auto=False); mk("win", "密", "company", "win")
    p = store.pending("win")
    assert [t["title"] for t in p["auto"]] == ["給win", "誰都行", "派給自己", "密"]
    assert [t["title"] for t in p["manual"]] == ["要本人"]
    assert "密" not in json.dumps(store.pending("gem"), ensure_ascii=False)
    done = store.claim("win", 1)["id"]
    store.update("win", done, "done", "ok")
    assert [t["id"] for t in store.pending("mac")["waiting_close"]] == [1]


def test_polling_does_not_fake_presence(store):
    tok = store.issue_token("mac")
    with TestClient(build_app(store, ["hub.test"])) as c:
        assert c.get("/pending", headers={"Authorization": f"Bearer {tok}"}).status_code == 200
        assert c.get("/pending").status_code == 401
    assert [m["last_seen"] for m in store.status("win")["members"] if m["name"] == "mac"] == [None]


@pytest.mark.parametrize("path", ["../x", "C:/x", "a/../../x", "AI-Hub/公司資料/1/x", "ai-hub/系統/備份/hub.db", ""])
def test_general_task_rejects_escaping_or_protected_paths(store, path):
    with pytest.raises(HubError):
        store.create_task("mac", "t", "d", "general", files=[{"path": path, "sha256": SHA}], acceptance="a")


def test_files_need_hash_except_shared_rules(store):
    with pytest.raises(HubError, match="sha256"):
        store.create_task("mac", "t", "d", "general", files=[{"path": "Claude/a.pdf"}], acceptance="a")
    store.create_task("mac", "t", "d", "general", files=[{"path": "AI-Hub/共用規則/用語.md"}], acceptance="a")


def test_folder_is_fixed_safe_and_separates_company_data(store):
    t = store.create_task("win", 'A/B: "x"?', "d", "general", acceptance="a")
    assert t["folder"] == "AI-Hub/任務/0001_A_B_ _x"
    assert store.create_task("win", "報價", "d", "company", acceptance="a")["folder"] == "AI-Hub/公司資料/0002_報價"


def test_long_message_is_refused_not_truncated(store):
    tid = store.create_task("win", "t", "d", "general", auto=False)["id"]
    with pytest.raises(HubError, match="上限"):
        store.post("mac", tid, "字" * 4001)


def test_upgrade_keeps_old_tasks_and_never_auto_runs_them(tmp_path):
    db = sqlite3.connect(tmp_path / "old.db")
    from hub.store import SCHEMA
    db.executescript(SCHEMA)
    db.execute("INSERT INTO members(name) VALUES('a'),('b')")
    db.execute("INSERT INTO tasks(title,detail,data_class,owner,assignee,created,updated) VALUES('舊','d','general','a','b','x','x')")
    db.commit(); db.close()
    p = Store(tmp_path / "old.db").pending("b")
    assert p["auto"] == [] and p["manual"][0]["title"] == "舊"
