#!/usr/bin/env python3
"""Backup local de Google Authenticator: captura QR por cámara y cifra con GPG.

Sirve una página HTML local que usa la cámara de la Mac para leer los QR de
"Transferir cuentas -> Exportar cuentas" de Google Authenticator. Los secretos
solo existen en memoria: se envían por loopback al servidor local y se cifran
con GPG simétrico (AES-256) directo al USB. Nunca se escribe texto plano a
disco.
"""
from __future__ import annotations

import argparse
import base64
import datetime as _dt
import hashlib
import json
import os
import plistlib
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
MIN_PASSPHRASE_LEN = 12
MAX_BODY_BYTES = 2 * 1024 * 1024
MAX_PAYLOADS = 128

ALGORITHMS = {0: "SHA1", 1: "SHA1", 2: "SHA256", 3: "MD5", 4: "SHA512"}
DIGITS = {0: 6, 1: 6, 2: 8}
TYPES = {0: "totp", 1: "hotp", 2: "totp"}

_SAVE_LOCK = threading.Lock()


class DecodeError(ValueError):
    pass


# ---------------------------------------------------------------------------
# Decodificación otpauth-migration (misma lógica que decoder.js)
# ---------------------------------------------------------------------------

def _read_varint(buf: bytes, pos: int):
    result = 0
    shift = 0
    while pos < len(buf):
        b = buf[pos]
        pos += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80):
            return result, pos
        shift += 7
        if shift > 63:
            raise DecodeError("Varint demasiado largo.")
    raise DecodeError("Varint truncado.")


def _read_field(buf: bytes, pos: int):
    tag, pos = _read_varint(buf, pos)
    field = tag >> 3
    wire = tag & 7
    if wire == 0:
        value, pos = _read_varint(buf, pos)
        return field, wire, value, pos
    if wire == 1:
        end = pos + 8
        if end > len(buf):
            raise DecodeError("Campo de 64 bits truncado.")
        return field, wire, buf[pos:end], end
    if wire == 2:
        length, pos = _read_varint(buf, pos)
        end = pos + length
        if end > len(buf):
            raise DecodeError("Campo de longitud truncado.")
        return field, wire, buf[pos:end], end
    if wire == 5:
        end = pos + 4
        if end > len(buf):
            raise DecodeError("Campo de 32 bits truncado.")
        return field, wire, buf[pos:end], end
    raise DecodeError(f"Tipo de campo protobuf no soportado ({wire}).")


_B32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"


def base32_encode(data: bytes) -> str:
    value = 0
    bits = 0
    out = []
    for b in data:
        value = (value << 8) | b
        bits += 8
        while bits >= 5:
            out.append(_B32_ALPHABET[(value >> (bits - 5)) & 31])
            bits -= 5
        value &= (1 << bits) - 1 if bits else 0
    if bits:
        out.append(_B32_ALPHABET[(value << (5 - bits)) & 31])
    return "".join(out)


def build_otpauth_uri(account: dict) -> str:
    issuer = account.get("issuer") or ""
    label = account.get("name") or ""
    if issuer and label != issuer and not label.startswith(issuer + ":"):
        label = f"{issuer}:{label}"
    if not label:
        label = issuer or "Cuenta"
    params = [("secret", account["secret"])]
    if issuer:
        params.append(("issuer", issuer))
    params.append(("algorithm", account["algorithm"]))
    params.append(("digits", str(account["digits"])))
    if account["type"] == "hotp":
        params.append(("counter", str(account.get("counter", 0))))
    query = urllib.parse.urlencode(params, quote_via=urllib.parse.quote)
    return f"otpauth://{account['type']}/{urllib.parse.quote(label, safe='')}?{query}"


def parse_otp_parameters(buf: bytes) -> dict:
    secret_bytes = b""
    name = ""
    issuer = ""
    algorithm_code = 0
    digits_code = 0
    type_code = 0
    counter = 0
    pos = 0
    while pos < len(buf):
        field, wire, value, pos = _read_field(buf, pos)
        if field == 1 and wire == 2:
            secret_bytes = value
        elif field == 2 and wire == 2:
            name = value.decode("utf-8", errors="replace")
        elif field == 3 and wire == 2:
            issuer = value.decode("utf-8", errors="replace")
        elif field == 4 and wire == 0:
            algorithm_code = value
        elif field == 5 and wire == 0:
            digits_code = value
        elif field == 6 and wire == 0:
            type_code = value
        elif field == 7 and wire == 0:
            counter = value
    if not secret_bytes:
        raise DecodeError("Una cuenta del QR no tiene secreto.")
    account = {
        "issuer": issuer.strip(),
        "name": name.strip(),
        "secret": base32_encode(secret_bytes),
        "algorithm": ALGORITHMS.get(algorithm_code, "SHA1"),
        "digits": DIGITS.get(digits_code, 6),
        "type": TYPES.get(type_code, "totp"),
        "counter": counter if type_code == 1 else 0,
    }
    account["otpauth_uri"] = build_otpauth_uri(account)
    return account


def parse_migration_payload(buf: bytes) -> dict:
    version = 0
    batch_size = 0
    batch_index = 0
    batch_id = 0
    accounts = []
    pos = 0
    while pos < len(buf):
        field, wire, value, pos = _read_field(buf, pos)
        if field == 1 and wire == 2:
            accounts.append(parse_otp_parameters(value))
        elif field == 2 and wire == 0:
            version = value
        elif field == 3 and wire == 0:
            batch_size = value
        elif field == 4 and wire == 0:
            batch_index = value
        elif field == 5 and wire == 0:
            batch_id = value
    if not accounts:
        raise DecodeError("El QR no contiene cuentas.")
    return {
        "version": version,
        "batch_size": batch_size,
        "batch_index": batch_index,
        "batch_id": batch_id,
        "accounts": accounts,
    }


def decode_base64_data(raw: str) -> bytes:
    b64 = raw.strip().replace(" ", "+").replace("-", "+").replace("_", "/")
    b64 += "=" * ((4 - len(b64) % 4) % 4)
    try:
        return base64.b64decode(b64, validate=False)
    except Exception as exc:  # noqa: BLE001
        raise DecodeError("Base64 inválido en el QR.") from exc


def decode_migration_uri(uri: str) -> dict:
    if not isinstance(uri, str) or not uri.strip():
        raise DecodeError("QR vacío.")
    uri = uri.strip()
    parsed = urllib.parse.urlsplit(uri)
    if parsed.scheme.lower() != "otpauth-migration":
        raise DecodeError("Este QR no es una exportación de Google Authenticator.")
    qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
    data = qs.get("data", [""])[0]
    if not data:
        raise DecodeError("El QR no tiene el parámetro data.")
    payload = parse_migration_payload(decode_base64_data(data))
    payload["uri"] = uri
    return payload


def build_backup(payload_uris: list[str]) -> dict:
    if not isinstance(payload_uris, list) or not payload_uris:
        raise DecodeError("No hay ningún QR capturado.")
    if len(payload_uris) > MAX_PAYLOADS:
        raise DecodeError("Demasiados QR en una sola operación.")
    batches = []
    accounts = []
    seen_google_batches = set()
    seen_accounts = set()
    seen_uris = set()
    for uri in payload_uris:
        if not isinstance(uri, str):
            raise DecodeError("QR inválido.")
        if uri in seen_uris:
            continue
        seen_uris.add(uri)
        payload = decode_migration_uri(uri)
        batch_id = payload["batch_id"]
        batch_index = payload["batch_index"]
        batch_size = payload["batch_size"]
        # Evita duplicar el mismo QR (mismo lote e índice) si el cliente lo mandó dos veces.
        if batch_size > 0 and (batch_id != 0 or batch_index != 0):
            key = (batch_id, batch_index)
            if key in seen_google_batches:
                continue
            seen_google_batches.add(key)
        batches.append(
            {
                "batch_id": batch_id,
                "batch_index": batch_index,
                "batch_size": batch_size,
                "version": payload["version"],
                "account_count": len(payload["accounts"]),
            }
        )
        for account in payload["accounts"]:
            key = (
                account["issuer"],
                account["name"],
                account["secret"],
                account["algorithm"],
                account["digits"],
                account["type"],
                account["counter"],
            )
            if key in seen_accounts:
                continue
            seen_accounts.add(key)
            accounts.append(account)
    if not accounts:
        raise DecodeError("Los QR no contenían cuentas.")
    now = _dt.datetime.now().astimezone()
    return {
        "format": "google-authenticator-backup",
        "version": 1,
        "created_at": now.isoformat(timespec="seconds"),
        "source": "Google Authenticator / otpauth-migration",
        "accounts": accounts,
        "batches": batches,
    }


# ---------------------------------------------------------------------------
# Destino (USB) y cifrado GPG
# ---------------------------------------------------------------------------

def detect_usb_dirs() -> list[Path]:
    """Volúmenes externos físico-extraíbles y escribibles montados en /Volumes."""
    found = []
    volumes = Path("/Volumes")
    if not volumes.is_dir():
        return found
    for path in sorted(volumes.iterdir()):
        if path.name == "Macintosh HD" or not path.is_dir():
            continue
        try:
            proc = subprocess.run(
                ["diskutil", "info", "-plist", str(path)],
                capture_output=True,
                timeout=3,
                check=False,
            )
            if proc.returncode != 0:
                continue
            info = plistlib.loads(proc.stdout)
        except Exception:  # noqa: BLE001
            continue
        if (
            info.get("Internal") is False
            and info.get("Ejectable") is True
            and info.get("WritableVolume") is True
        ):
            found.append(path)
    # Preferir un volumen con nombre distinto de "NO NAME" solo si hay varios:
    # en la práctica suele haber uno solo. Orden estable.
    return found


def is_writable_dir(path: Path) -> tuple[bool, str]:
    try:
        if not path.is_dir():
            return False, f"No existe el directorio {path}"
        fd, probe = tempfile.mkstemp(prefix=".auth-backup-probe-", dir=str(path))
        os.close(fd)
        os.unlink(probe)
        return True, ""
    except OSError as exc:
        return False, f"{exc.strerror or exc} ({path})"


def resolve_destination(out_dir: Path, fallback_dir: Path) -> dict:
    ok, err = is_writable_dir(out_dir)
    if ok:
        return {"dir": str(out_dir), "fallback": False, "error": ""}
    ok_fb, err_fb = is_writable_dir(fallback_dir)
    if ok_fb:
        return {
            "dir": str(fallback_dir),
            "fallback": True,
            "error": err,
            "requested_dir": str(out_dir),
        }
    return {
        "dir": "",
        "fallback": True,
        "error": err,
        "fallback_error": err_fb,
        "requested_dir": str(out_dir),
    }


def _atomic_write(path: Path, data: bytes) -> None:
    tmp = path.parent / f".{path.name}.tmp-{secrets.token_hex(4)}"
    try:
        with open(tmp, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, path)
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


def _gpg_run(args: list[str], passphrase: str, stdin_data: bytes | None = None):
    """Ejecuta gpg pasándole la passphrase por un pipe (nunca por argv)."""
    r, w = os.pipe()
    try:
        payload = passphrase.encode("utf-8") + b"\n"
        written = 0
        while written < len(payload):
            written += os.write(w, payload[written:])
        os.close(w)
        w = -1
        proc = subprocess.run(
            ["gpg", "--batch", "--no-tty", "--pinentry-mode", "loopback",
             "--passphrase-fd", str(r), *args],
            input=stdin_data,
            capture_output=True,
            pass_fds=(r,),
            check=False,
        )
    finally:
        if w != -1:
            try:
                os.close(w)
            except OSError:
                pass
        try:
            os.close(r)
        except OSError:
            pass
    return proc


def encrypt_to_gpg(data: bytes, destination: Path, passphrase: str) -> None:
    tmp = destination.parent / f".{destination.name}.tmp-{secrets.token_hex(4)}"
    try:
        proc = _gpg_run(
            [
                "--yes",
                "--symmetric",
                "--cipher-algo", "AES256",
                "--digest-algo", "SHA512",
                "--s2k-mode", "3",
                "--s2k-cipher-algo", "AES256",
                "--s2k-digest-algo", "SHA512",
                "--s2k-count", "65011712",
                "--output", str(tmp),
            ],
            passphrase,
            stdin_data=data,
        )
        if proc.returncode != 0:
            stderr = proc.stderr.decode("utf-8", errors="replace").strip()
            raise RuntimeError(f"gpg falló al cifrar: {stderr or 'error desconocido'}")
        os.replace(tmp, destination)
    finally:
        if tmp.exists():
            try:
                tmp.unlink()
            except OSError:
                pass


def verify_gpg_file(path: Path, expected: bytes, passphrase: str) -> None:
    proc = _gpg_run(
        ["--decrypt", "--output", "-", str(path)],
        passphrase,
    )
    if proc.returncode != 0:
        stderr = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"No se pudo verificar el archivo cifrado: {stderr or 'gpg falló'}")
    if proc.stdout != expected:
        raise RuntimeError("La verificación falló: lo descifrado no coincide con el backup.")


def _next_free_path(directory: Path, base: str, suffix: str) -> Path:
    candidate = directory / f"{base}{suffix}"
    n = 2
    while candidate.exists():
        candidate = directory / f"{base}-{n}{suffix}"
        n += 1
    return candidate


def _write_readme(readme_path: Path, backup_filename: str, backup_data: dict, sha256: str, size: int) -> None:
    now = backup_data["created_at"]
    text = f"""BACKUP DE GOOGLE AUTHENTICATOR
================================
Archivo cifrado: {backup_filename}
Fecha: {now}
Cuentas: {len(backup_data['accounts'])}
QR capturados: {len(backup_data['batches'])}
Tamano: {size} bytes
SHA-256: {sha256}

La passphrase NO esta en este USB. Esta en tu gestor de contrasenas.
El archivo esta cifrado con GPG simetrico (AES-256).

Verificar integridad:
  shasum -a 256 {backup_filename}

Descifrar (Mac/Linux con gpg):
  gpg --decrypt {backup_filename} > cuentas.json
  (pide la passphrase; NO guardar cuentas.json en el USB ni en la nube)

cuentas.json contiene:
  - "accounts": issuer, name, secret (Base32), algorithm, digits, type y otpauth_uri
  - "batches": detalle de los QR exportados

Para restaurar en un autenticador (Aegis, 2FAS, Ente Auth, etc.):
  - Importar las URI otpauth:// (convertidas a QR) o usar el importador de la app.
  - Borrar cuentas.json al terminar.

ADVERTENCIA: quien tenga el archivo + la passphrase puede generar tus codigos 2FA.
Si perdes el USB, rotá las claves de las cuentas importantes.
"""
    _atomic_write(readme_path, text.replace("\n", "\r\n").encode("utf-8"))


def process_save(payload_uris: list[str], passphrase: str, out_dir: Path, fallback_dir: Path) -> dict:
    if not isinstance(passphrase, str):
        raise DecodeError("Falta la passphrase.")
    if len(passphrase) < MIN_PASSPHRASE_LEN:
        raise DecodeError(f"La passphrase tiene que tener al menos {MIN_PASSPHRASE_LEN} caracteres.")
    if len(passphrase) > 1024:
        raise DecodeError("La passphrase es demasiado larga.")
    if "\n" in passphrase or "\r" in passphrase:
        raise DecodeError("La passphrase no puede tener saltos de línea.")

    with _SAVE_LOCK:
        backup_data = build_backup(payload_uris)
        json_bytes = (json.dumps(backup_data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

        destination_info = resolve_destination(out_dir, fallback_dir)
        if not destination_info["dir"]:
            raise RuntimeError(
                "No hay un directorio escribible para guardar el backup: "
                f"{destination_info.get('error')}; fallback: {destination_info.get('fallback_error')}"
            )
        target_dir = Path(destination_info["dir"])

        now = _dt.datetime.now()
        base = f"google-authenticator-backup-{now.strftime('%Y-%m-%d')}"
        target = _next_free_path(target_dir, base, ".gpg")
        encrypt_to_gpg(json_bytes, target, passphrase)
        try:
            verify_gpg_file(target, json_bytes, passphrase)
        except Exception:
            try:
                target.unlink()
            except OSError:
                pass
            raise

        file_bytes = target.read_bytes()
        sha256 = hashlib.sha256(file_bytes).hexdigest()
        readme = _next_free_path(target_dir, target.stem + "-LEEME", ".txt")
        readme_warning = ""
        try:
            _write_readme(readme, target.name, backup_data, sha256, len(file_bytes))
        except OSError as exc:
            readme_warning = f"No se pudo escribir el LEEME: {exc}"
            readme = None

        return {
            "ok": True,
            "path": str(target),
            "filename": target.name,
            "dir": str(target_dir),
            "fallback": bool(destination_info.get("fallback")),
            "fallback_reason": destination_info.get("error", "") if destination_info.get("fallback") else "",
            "readme": str(readme) if readme else "",
            "readme_warning": readme_warning,
            "accounts": len(backup_data["accounts"]),
            "batches": len(backup_data["batches"]),
            "sha256": sha256,
            "size": len(file_bytes),
            "created_at": backup_data["created_at"],
        }


# ---------------------------------------------------------------------------
# Servidor HTTP local
# ---------------------------------------------------------------------------

class AppState:
    def __init__(self, token: str, out_dir: Path, fallback_dir: Path):
        self.token = token
        self.out_dir = out_dir
        self.fallback_dir = fallback_dir
        self.template = (BASE_DIR / "index.html").read_text(encoding="utf-8")

    def config(self) -> dict:
        dest = resolve_destination(self.out_dir, self.fallback_dir)
        return {
            "token": self.token,
            "destination": dest,
            "minPassphraseLen": MIN_PASSPHRASE_LEN,
        }

    def render_index(self) -> bytes:
        config_json = json.dumps(self.config(), ensure_ascii=False).replace("<", "\\u003c")
        html = self.template.replace("__APP_CONFIG__", config_json)
        return html.encode("utf-8")


class Handler(BaseHTTPRequestHandler):
    server_version = "AuthBackup/1.0"

    def log_message(self, fmt, *args):  # noqa: N802
        # Silenciar el log de cada request (puede haber polling de la cámara).
        pass

    @property
    def state(self) -> AppState:
        return self.server.state  # type: ignore[attr-defined]

    def _send(self, status: int, body: bytes, content_type: str, extra_headers: dict | None = None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for key, value in (extra_headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, status: int, obj: dict):
        self._send(status, json.dumps(obj, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def do_GET(self):  # noqa: N802
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path
        if path in ("/", "/index.html"):
            self._send(200, self.state.render_index(), "text/html; charset=utf-8")
            return
        if path == "/decoder.js":
            self._send_static("decoder.js", "application/javascript; charset=utf-8")
            return
        if path == "/app.js":
            self._send_static("app.js", "application/javascript; charset=utf-8")
            return
        if path == "/jsQR.js":
            self._send_static("jsQR.js", "application/javascript; charset=utf-8")
            return
        if path == "/favicon.ico":
            self._send(204, b"", "image/x-icon")
            return
        self._send_json(404, {"error": "No encontrado"})

    def _send_static(self, filename: str, content_type: str):
        try:
            body = (BASE_DIR / filename).read_bytes()
        except OSError:
            self._send_json(404, {"error": "Archivo no encontrado"})
            return
        self._send(200, body, content_type)

    def do_POST(self):  # noqa: N802
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path != "/api/save":
            self._send_json(404, {"error": "No encontrado"})
            return
        if self.headers.get("X-App-Token", "") != self.state.token:
            self._send_json(403, {"error": "Token inválido"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY_BYTES:
            self._send_json(413, {"error": "Tamaño de request inválido"})
            return
        try:
            body = self.rfile.read(length)
            req = json.loads(body.decode("utf-8"))
            payloads = req.get("payloads")
            passphrase = req.get("passphrase")
            result = process_save(payloads, passphrase, self.state.out_dir, self.state.fallback_dir)
        except (DecodeError, json.JSONDecodeError) as exc:
            self._send_json(400, {"error": str(exc) or "Datos inválidos"})
            return
        except RuntimeError as exc:
            self._send_json(500, {"error": str(exc)})
            return
        except Exception as exc:  # noqa: BLE001
            self._send_json(500, {"error": f"Error inesperado: {exc}"})
            return
        print(
            f"\n[ok] Backup guardado: {result['path']}\n"
            f"     {result['accounts']} cuentas, {result['batches']} QR, "
            f"sha256 {result['sha256'][:16]}…",
            flush=True,
        )
        if result.get("fallback"):
            print(
                f"     ATENCION: se guardo en {result['dir']} porque no se pudo escribir en el USB "
                f"({result.get('fallback_reason', '')}). Copialo manualmente al USB.",
                flush=True,
            )
        self._send_json(200, result)


class LocalServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address, handler, state: AppState):
        super().__init__(address, handler)
        self.state = state


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Captura los QR de exportación de Google Authenticator y guarda un backup cifrado con GPG."
    )
    parser.add_argument("--out-dir", type=Path, default=None, help="Directorio de salida (default: USB externo detectado)")
    parser.add_argument("--fallback-dir", type=Path, default=None, help="Directorio alternativo si el USB no es escribible (default: ~/Downloads)")
    parser.add_argument("--port", type=int, default=0, help="Puerto local (default: aleatorio)")
    parser.add_argument("--no-open", action="store_true", help="No abrir el navegador automáticamente")
    parser.add_argument("--token", default=None, help=argparse.SUPPRESS)
    args = parser.parse_args(argv)

    fallback_dir = (args.fallback_dir or (Path.home() / "Downloads")).expanduser()
    if args.out_dir is not None:
        out_dir = args.out_dir.expanduser()
    else:
        usbs = detect_usb_dirs()
        if usbs:
            out_dir = usbs[0]
        else:
            out_dir = fallback_dir
            print("No se detectó un USB externo escribible; se usará ~/Downloads si es posible.")

    if out_dir == fallback_dir:
        print("AVISO: out-dir y fallback-dir son el mismo directorio.")

    token = args.token or secrets.token_urlsafe(24)
    state = AppState(token=token, out_dir=out_dir, fallback_dir=fallback_dir)
    try:
        server = LocalServer(("127.0.0.1", args.port), Handler, state)
    except OSError as exc:
        print(f"No se pudo iniciar el servidor local en 127.0.0.1:{args.port}: {exc}", file=sys.stderr)
        return 1

    port = server.server_address[1]
    url = f"http://127.0.0.1:{port}/"
    dest = state.config()["destination"]
    print("=" * 64, flush=True)
    print(" Backup Google Authenticator -> USB", flush=True)
    if dest["fallback"]:
        print(f" Destino: {dest['dir']} (FALLBACK: no se puede escribir en {dest.get('requested_dir', out_dir)})", flush=True)
        if dest.get("error"):
            print(f"   Motivo: {dest['error']}", flush=True)
    else:
        print(f" Destino: {dest['dir']}", flush=True)
    print(f" Abrí esta URL en el navegador: {url}", flush=True)
    print(" Dejá esta ventana abierta mientras escaneás; Ctrl+C para salir.", flush=True)
    print("=" * 64, flush=True)

    if not args.no_open:
        try:
            webbrowser.open(url)
        except Exception:  # noqa: BLE001
            pass
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nCerrando servidor local…", flush=True)
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
