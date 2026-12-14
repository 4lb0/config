import base64
import importlib.util
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("auth_backup_server", BASE_DIR / "server.py")
srv = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(srv)


def varint(n: int) -> bytes:
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def f_varint(field: int, value: int) -> bytes:
    return varint((field << 3) | 0) + varint(value)


def f_bytes(field: int, data: bytes) -> bytes:
    return varint((field << 3) | 2) + varint(len(data)) + data


def make_account(secret=b"12345678901234567890", name="user@example.com", issuer="Google",
                 algorithm=1, digits=1, type_=2, counter=0) -> bytes:
    body = f_bytes(1, secret) + f_bytes(2, name.encode()) + f_bytes(3, issuer.encode())
    body += f_varint(4, algorithm) + f_varint(5, digits) + f_varint(6, type_)
    if type_ == 1:
        body += f_varint(7, counter)
    return body


def make_payload(accounts: list[bytes], batch_size=1, batch_index=0, batch_id=1234, version=1) -> bytes:
    body = b"".join(f_bytes(1, a) for a in accounts)
    body += f_varint(2, version) + f_varint(3, batch_size) + f_varint(4, batch_index) + f_varint(5, batch_id)
    return body


def make_uri(payload: bytes) -> str:
    data = base64.b64encode(payload).decode()
    return "otpauth-migration://offline?data=" + urllib.parse.quote(data, safe="")


class DecodeTests(unittest.TestCase):
    def test_decode_one_account(self):
        uri = make_uri(make_payload([make_account()]))
        p = srv.decode_migration_uri(uri)
        self.assertEqual(p["batch_size"], 1)
        self.assertEqual(p["batch_index"], 0)
        self.assertEqual(p["batch_id"], 1234)
        self.assertEqual(len(p["accounts"]), 1)
        acc = p["accounts"][0]
        self.assertEqual(acc["issuer"], "Google")
        self.assertEqual(acc["name"], "user@example.com")
        self.assertEqual(acc["secret"], "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")
        self.assertEqual(acc["algorithm"], "SHA1")
        self.assertEqual(acc["digits"], 6)
        self.assertEqual(acc["type"], "totp")
        parts = urllib.parse.urlsplit(acc["otpauth_uri"])
        self.assertEqual(parts.scheme, "otpauth")
        self.assertEqual(parts.netloc, "totp")
        q = urllib.parse.parse_qs(parts.query)
        self.assertEqual(q["secret"][0], acc["secret"])
        self.assertEqual(q["issuer"][0], "Google")

    def test_decode_hotp_and_algo(self):
        acc = make_account(secret=b"abcdefghij", name="ops", issuer="", algorithm=2, digits=2, type_=1, counter=7)
        p = srv.decode_migration_uri(make_uri(make_payload([acc])))
        a = p["accounts"][0]
        self.assertEqual(a["type"], "hotp")
        self.assertEqual(a["counter"], 7)
        self.assertEqual(a["digits"], 8)
        self.assertEqual(a["algorithm"], "SHA256")
        self.assertTrue(a["otpauth_uri"].startswith("otpauth://hotp/"))
        self.assertIn("counter=7", a["otpauth_uri"])

    def test_build_backup_dedup(self):
        uri1 = make_uri(make_payload([make_account(name="a@example.com")], batch_size=2, batch_index=1, batch_id=99))
        uri2 = make_uri(make_payload([make_account(secret=b"zzzzzzzz", name="b@example.com")], batch_size=2, batch_index=0, batch_id=99))
        backup = srv.build_backup([uri1, uri1, uri2, uri2])
        self.assertEqual(len(backup["accounts"]), 2)
        self.assertEqual(len(backup["batches"]), 2)
        self.assertEqual(backup["format"], "google-authenticator-backup")

    def test_reject_non_migration(self):
        with self.assertRaises(srv.DecodeError):
            srv.decode_migration_uri("https://example.com")
        with self.assertRaises(srv.DecodeError):
            srv.decode_migration_uri("otpauth-migration://offline?data=")


class SaveTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.out = Path(self.tmp.name) / "usb"
        self.fallback = Path(self.tmp.name) / "fallback"
        self.out.mkdir()
        self.fallback.mkdir()
        self.payloads = [
            make_uri(make_payload([make_account(name="a@example.com")], batch_size=2, batch_index=0, batch_id=42)),
            make_uri(make_payload([make_account(secret=b"othersecret", name="b@example.com")], batch_size=2, batch_index=1, batch_id=42)),
        ]
        self.passphrase = "correct horse battery staple"

    def tearDown(self):
        self.tmp.cleanup()

    def test_save_encrypts_and_verifies(self):
        res = srv.process_save(self.payloads, self.passphrase, self.out, self.fallback)
        self.assertTrue(res["ok"])
        self.assertFalse(res["fallback"])
        self.assertEqual(res["accounts"], 2)
        self.assertEqual(res["batches"], 2)
        path = Path(res["path"])
        self.assertTrue(path.exists())
        self.assertTrue(path.name.startswith("google-authenticator-backup-"))
        self.assertTrue(path.name.endswith(".gpg"))
        self.assertEqual(path.parent, self.out)
        data = path.read_bytes()
        self.assertNotIn(b"GEZDGNBVGY3TQOJQ", data)
        self.assertNotIn(b"example.com", data)
        # Se descifra con la passphrase correcta
        proc = srv._gpg_run(["--decrypt", "--output", "-", str(path)], self.passphrase)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        decoded = json.loads(proc.stdout.decode())
        self.assertEqual(len(decoded["accounts"]), 2)
        # Falla con otra passphrase
        bad = srv._gpg_run(["--decrypt", "--output", "-", str(path)], "wrong passphrase 123")
        self.assertNotEqual(bad.returncode, 0)
        readme = Path(res["readme"])
        self.assertTrue(readme.exists())
        content = readme.read_text(encoding="utf-8")
        self.assertIn(res["filename"], content)
        self.assertIn(res["sha256"], content)
        self.assertNotIn("GEZDGNBVGY3TQOJQ", content)

    def test_collision_suffix(self):
        res1 = srv.process_save(self.payloads, self.passphrase, self.out, self.fallback)
        res2 = srv.process_save(self.payloads, self.passphrase, self.out, self.fallback)
        self.assertNotEqual(res1["path"], res2["path"])
        self.assertTrue(res2["filename"].endswith("-2.gpg"))
        self.assertTrue(Path(res2["readme"]).name.endswith("-2-LEEME.txt"))

    def test_fallback_and_bad_passphrase(self):
        missing = Path(self.tmp.name) / "no-existe"
        res = srv.process_save(self.payloads, self.passphrase, missing, self.fallback)
        self.assertTrue(res["fallback"])
        self.assertEqual(Path(res["dir"]), self.fallback)
        self.assertTrue(Path(res["path"]).exists())
        with self.assertRaises(srv.DecodeError):
            srv.process_save(self.payloads, "short", self.out, self.fallback)
        with self.assertRaises(srv.DecodeError):
            srv.process_save([], self.passphrase, self.out, self.fallback)


class HttpTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.out = Path(self.tmp.name)
        token = "test-token-123"
        state = srv.AppState(token=token, out_dir=self.out, fallback_dir=self.out)
        self.server = srv.LocalServer(("127.0.0.1", 0), srv.Handler, state)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.port}"
        self.token = token
        self.payload_uri = make_uri(make_payload([make_account()]))

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        self.tmp.cleanup()

    def test_index_and_static(self):
        with urllib.request.urlopen(self.base + "/") as r:
            html = r.read().decode()
        self.assertIn(self.token, html)
        self.assertNotIn("__APP_CONFIG__", html)
        for asset in ("/app.js", "/decoder.js", "/jsQR.js"):
            with urllib.request.urlopen(self.base + asset) as r:
                self.assertEqual(r.status, 200)
                self.assertGreater(len(r.read()), 100)

    def test_save_endpoint(self):
        body = json.dumps({"payloads": [self.payload_uri], "passphrase": "correct horse battery staple"}).encode()
        req = urllib.request.Request(
            self.base + "/api/save",
            data=body,
            headers={"Content-Type": "application/json", "X-App-Token": self.token},
            method="POST",
        )
        with urllib.request.urlopen(req) as r:
            res = json.loads(r.read())
        self.assertTrue(res["ok"])
        self.assertEqual(res["accounts"], 1)
        self.assertTrue(Path(res["path"]).exists())

    def test_save_requires_token(self):
        body = json.dumps({"payloads": [self.payload_uri], "passphrase": "correct horse battery staple"}).encode()
        req = urllib.request.Request(
            self.base + "/api/save",
            data=body,
            headers={"Content-Type": "application/json", "X-App-Token": "wrong"},
            method="POST",
        )
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(req)
        self.assertEqual(ctx.exception.code, 403)


if __name__ == "__main__":
    unittest.main()
