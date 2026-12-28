"""Integration tests that only touch a new temporary Journal profile and HOME."""
import http.client
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "project-journal"
PYTHON = [sys.executable, "-I", "-B"]
CORE = os.environ.get("JOURNAL_CORE")


def stop(process):
    if process.poll() is None:
        process.terminate()
        process.wait(timeout=5)
    if process.stdout:
        process.stdout.close()
    if process.stdin:
        process.stdin.close()


class Bridge(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name)
        self.session = self.home / "local" / "mcp-session.json"
        env = dict(os.environ, HOME=folder.name, USERPROFILE=folder.name, TMPDIR=folder.name,
                   HTTP_PROXY="http://127.0.0.1:1", NO_PROXY="")
        env.pop("JOURNAL_MCP_SESSION", None)
        self.env = env
        subprocess.run([*PYTHON, str(ROOT / "configure.py"), str(self.session)],
                       env=env, check=True, stdout=subprocess.DEVNULL)
        self.bridge = subprocess.Popen([*PYTHON, str(PLUGIN / "server.py")], env=env,
                                       stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.addCleanup(stop, self.bridge)
        self.index = 0
        init = self.rpc("initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                       "clientInfo": {"name": "fixture", "version": "1"}})
        self.assertEqual(init["result"]["protocolVersion"], "2025-06-18")
        self.bridge.stdin.write(b'{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
        self.bridge.stdin.flush()

    def rpc(self, method, params):
        self.index += 1
        message = {"jsonrpc": "2.0", "id": self.index, "method": method, "params": params}
        self.bridge.stdin.write(json.dumps(message).encode() + b"\n")
        self.bridge.stdin.flush()
        reply = json.loads(self.bridge.stdout.readline())
        self.assertEqual(reply["id"], self.index)
        return reply

    def call(self, name, error=False, **args):
        result = self.rpc("tools/call", {"name": name, "arguments": args})["result"]
        self.assertEqual(result.get("isError", False), error, result)
        if not error:
            return json.loads(result["content"][0]["text"])

    def test_offline(self):
        tools = self.rpc("tools/list", {})["result"]["tools"]
        self.assertEqual({t["name"] for t in tools}, {"search_projects", "get_project",
                         "get_proposal", "propose_note", "propose_deadline", "search_history", "review_period"})
        self.call("search_projects", error=True)
        for name, args in [("delete_project", {}), ("get_project", {"projectId": "p", "limit": True}),
                           ("search_projects", {"session": "override"}),
                           ("search_history", {"source": "daily"}),
                           ("search_history", {"source": "weekly", "projectId": "p"}),
                           ("search_history", {"source": "raw", "projectId": "p"}),
                           ("review_period", {"projectId": "p", "from": "2026-01-01", "to": "2025-12-31"}),
                           ("propose_note", dict(projectId="p", date="2026-02-30", text="a", revision="a"*64))]:
            error = self.rpc("tools/call", {"name": name, "arguments": args})["error"]
            self.assertEqual(error["code"], -32602)
        self.session.parent.mkdir()
        self.session.write_text(json.dumps({"url": "http://not-local.invalid", "token": "a"*64}))
        self.session.chmod(0o600)
        self.call("search_projects", error=True)

    @unittest.skipUnless(CORE, "Set JOURNAL_CORE to run with a freshly built local backend")
    def test_real_backend(self):
        app = subprocess.Popen([CORE, "--ui-only", "--no-open", "--window-url",
                                "--data-dir", str(self.home / "data"), "--auto-home", str(self.session.parent)],
                               stdout=subprocess.PIPE, env=self.env)
        self.addCleanup(stop, app)
        session = urlsplit(app.stdout.readline().decode().strip())
        self.assertEqual(session.hostname, "127.0.0.1")

        def ui(path, body=None, method="POST"):
            conn = http.client.HTTPConnection(session.hostname, session.port, timeout=5)
            try:
                conn.request(method if body else "GET", "/api/" + path,
                             json.dumps(body) if body else None, {"Content-Type": "application/json",
                             "X-Journal-Token": session.query.split("=")[1]})
                reply = conn.getresponse()
                data = json.loads(reply.read())
                self.assertEqual(reply.status, 200, data)
                return data
            finally:
                conn.close()

        envelope = ui("state")
        envelope["state"]["projects"] = [
            {"id": pid, "name": pid, "color": "#799b98", "deadlines": [], "note": "目标"}
            for pid in ["p", "secret"]
        ]
        envelope["state"]["entries"] = [
            dict(projectId="p", date="2026-12-01", note="进展", kind="none"),
        ]
        ui("state", envelope, "PUT")
        ui("mcp", {"projectIds": ["p"]})
        listing = self.call("search_projects")
        self.assertEqual([p["id"] for p in listing["projects"]], ["p"])
        self.call("get_project", projectId="secret", error=True)
        period = {"from": "2026-12-01", "to": "2026-12-01"}
        self.call("review_period", projectId="p", error=True, **period)
        self.call("search_history", source="daily", projectId="p", error=True)
        ui("mcp", {"projectIds": ["p"], "scopes": {"history": True}})
        self.call("search_history", source="daily", projectId="secret", error=True)
        hits = self.call("search_history", source="daily", projectId="p", query="进展", **period)
        self.assertEqual(hits["items"][0]["text"], "进展")
        self.assertEqual(self.call("review_period", projectId="p", **period)["total"]["noteDays"], 1)
        result = self.call("get_project", projectId="p")
        self.assertEqual(result["project"]["note"], "目标")
        args = dict(projectId="p", date="2026-12-01", revision=result["revision"], text="补充")
        self.call("propose_note", error=True, **args)
        ui("mcp", {"projectIds": ["p"], "allowProposals": True})
        proposal = self.call("propose_note", **args)
        self.assertEqual(proposal["status"], "pending")
        self.assertEqual(self.call("propose_note", **args), proposal)
        self.assertEqual(self.call("get_project", projectId="p")["entries"][0]["note"], "进展")
        ui("mcp/decide", {"id": proposal["id"], "approve": True})
        self.assertEqual(self.call("get_proposal", id=proposal["id"])["status"], "applied")
        self.call("propose_note", error=True, **args)
        latest = self.call("get_project", projectId="p")
        self.assertEqual(latest["entries"][0]["note"], "进展\n\n补充")
        deadline = self.call("propose_deadline", projectId="p", revision=latest["revision"],
                             title="提交报告", date="2026-12-31")
        ui("mcp/decide", {"id": deadline["id"], "approve": False})
        self.assertEqual(self.call("get_proposal", id=deadline["id"])["status"], "rejected")
        self.assertFalse(self.call("get_project", projectId="p")["deadlines"])
        ui("mcp", {"projectIds": []})
        self.call("search_projects", error=True)


if __name__ == "__main__":
    unittest.main()
