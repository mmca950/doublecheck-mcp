"""Connector test: python3 test_send.py [url] [tool] [json-arguments]
The token is read from .env. With no arguments, sends a text with 2 errors to the default reviewers."""
import json, sys, time, urllib.request, pathlib

url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8790/mcp"
tool = sys.argv[2] if len(sys.argv) > 2 else "doublecheck_send"
env = dict(l.split("=", 1) for l in pathlib.Path(".env").read_text().splitlines() if "=" in l)
txt = ("The supplier charges $1,200 and grants a 15% discount, which brings the invoice to $1,080. "
       "Mount Everest, in the Andes, rises to about 8,849 m.")
args = json.loads(sys.argv[3]) if len(sys.argv) > 3 else {"content": txt, "type": "business"}
body = {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": tool, "arguments": args}}
req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={
    "Authorization": "Bearer " + env["DOUBLECHECK_MCP_TOKEN"].strip().strip('"\''),
    "User-Agent": "doublecheck-test/1.0",
    "Content-Type": "application/json", "Accept": "application/json, text/event-stream"})
t0 = time.time()
r = json.load(urllib.request.urlopen(req, timeout=320))
res = r["result"]
print(f"{time.time() - t0:.0f} s, isError={res.get('isError')}")
print(res["content"][0]["text"][:6000])
