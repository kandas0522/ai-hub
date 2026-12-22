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
    s.add_member("win")
    s.add_member("mac")
    s.add_member("gem")
    return s


def test_only_one_of_many_simultaneous_claims_wins(store):
    # 兩台同時動手做同一件事，是要建這個服務的主因
    for _ in range(10):
        tid = store.create_task("win", "t", "d", acceptance="a")["id"]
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


def test_assigned_task_only_claimable_by_assignee(store):
    tid = store.create_task("win", "t", "d", acceptance="a", assignee="mac")["id"]
    with pytest.raises(HubError):
        store.claim("gem", tid)
    assert store.claim("mac", tid)["claimed_by"] == "mac"


def test_only_worker_reports_and_any_member_closes_with_conclusion(store):
    tid = store.create_task("win", "t", "d", acceptance="a")["id"]
    store.claim("mac", tid)
    with pytest.raises(HubError):
        store.update("gem", tid, "done", "冒名")
    store.update("mac", tid, "done", "做完了")
    with pytest.raises(HubError):
        store.close("win", tid, "  ")
    # 開單的都是使用者本人，哪一台都能結案，但代結要看得出是誰
    t = store.close("gem", tid, "採用")
    assert t["status"] == "closed" and t["conclusion"] == "採用\n（由 gem 結案）"
    with pytest.raises(HubError):
        store.close("win", tid, "再結一次")
    mine = store.create_task("win", "t2", "d", acceptance="a")["id"]
    assert store.close("win", mine, "好")["conclusion"] == "好"
    with pytest.raises(HubError):
        store.post("mac", tid, "補一句")


def test_owner_can_take_back_task_from_an_offline_machine(store):
    tid = store.create_task("win", "t", "d", acceptance="a")["id"]
    store.claim("mac", tid)
    store.update("win", tid, "open", "Mac 離線，收回")
    assert store.claim("gem", tid)["claimed_by"] == "gem"


def test_unread_counts_others_messages_until_read(store):
    tid = store.create_task("win", "t", "d", acceptance="a")["id"]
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
        # 派工的都是使用者本人，不分資料類別；舊參數照收但不影響
        tool(win, "task_create", title="報價", detail="d", data_class="company", auto=False, acceptance="a")
        t = json.loads(tool(mac, "task_get", task_id=1)["content"][0]["text"])
        assert (t["title"], t["auto"], t["folder"]) == ("報價", False, "AI-Hub/任務/0001_報價")
        r = tool(mac, "task_get", task_id=99)
        assert r["isError"] and "不存在" in r["content"][0]["text"]


def test_enroll_endpoint(store):
    with TestClient(build_app(store, ["hub.test"])) as c:
        code = store.invite("mac")
        assert store.authenticate(c.post("/enroll", json={"code": code}).json()["token"]) == "mac"
        assert c.post("/enroll", json={"code": code}).status_code == 403
        assert c.post("/enroll", content=b"junk").status_code == 400


def test_backup_is_restorable(store, tmp_path):
    store.create_task("win", "要救得回來", "d", acceptance="a")
    restored = Store(backup(tmp_path / "hub.db", tmp_path / "bk"))
    assert restored.list_tasks("win")[0]["title"] == "要救得回來"


SHA = "a" * 64


def test_auto_task_needs_acceptance_criteria(store):
    with pytest.raises(HubError, match="acceptance"):
        store.create_task("win", "t", "d")


def test_pending_offers_only_what_this_member_may_run(store):
    mk = lambda owner, title, who=None, full=False: store.create_task(owner, title, "d", who, acceptance="a", full=full)
    mk("mac", "給win", "win"); mk("mac", "誰都行"); mk("win", "自己開沒指定"); mk("win", "派給自己", "win")
    mk("mac", "給gem", "gem"); mk("mac", "要執行指令", "win", full=True)
    p = store.pending("win")
    assert [t["title"] for t in p["auto"]] == ["給win", "誰都行", "派給自己"]
    # 舊版小工具只認得 auto 與 manual：full 不能混進 auto，否則會被用精簡模式亂做
    assert [t["title"] for t in p["full"]] == [t["title"] for t in p["manual"]] == ["要執行指令"]
    done = store.claim("win", 1)["id"]
    store.update("win", done, "done", "ok")
    assert [t["id"] for t in store.pending("mac")["waiting_close"]] == [1]


def test_polling_does_not_fake_presence(store):
    tok = store.issue_token("mac")
    with TestClient(build_app(store, ["hub.test"])) as c:
        assert c.get("/pending", headers={"Authorization": f"Bearer {tok}"}).status_code == 200
        assert c.get("/pending").status_code == 401
    assert [m["last_seen"] for m in store.status("win")["members"] if m["name"] == "mac"] == [None]


@pytest.mark.parametrize("path", ["../x", "C:/x", "a/../../x", "ai-hub/系統/備份/hub.db", ""])
def test_task_rejects_escaping_or_system_paths(store, path):
    with pytest.raises(HubError):
        store.create_task("mac", "t", "d", files=[{"path": path, "sha256": SHA}], acceptance="a")


def test_model_and_effort_are_stored_and_validated(store):
    t = store.create_task("win", "t", "d", "mac", acceptance="a", model="opus", effort="High")
    assert (t["model"], t["effort"]) == ("opus", "high")
    assert store.pending("mac")["auto"][0]["model"] == "opus"  # 小工具要拿得到
    # 開頭是 - 的值會被 AI 的指令列當成選項
    for bad in ({"model": "--dangerously-skip-permissions"}, {"model": "a b"}, {"effort": "超強"}, {"effort": "--x"}):
        with pytest.raises(HubError):
            store.create_task("win", "t", "d", "mac", acceptance="a", **bad)
    with pytest.raises(HubError, match="assignee"):
        store.create_task("win", "t", "d", acceptance="a", model="opus")


def test_files_need_hash_except_shared_rules(store):
    with pytest.raises(HubError, match="sha256"):
        store.create_task("mac", "t", "d", files=[{"path": "Claude/a.pdf"}], acceptance="a")
    store.create_task("mac", "t", "d", files=[{"path": "AI-Hub/共用規則/用語.md"}], acceptance="a")


def test_folder_is_fixed_and_safe(store):
    t = store.create_task("win", 'A/B: "x"?', "d", acceptance="a")
    assert t["folder"] == "AI-Hub/任務/0001_A_B_ _x"


def test_long_message_is_refused_not_truncated(store):
    tid = store.create_task("win", "t", "d", acceptance="a")["id"]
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
    assert p["auto"] == p["full"] == [] and p["manual"][0]["title"] == "舊"
