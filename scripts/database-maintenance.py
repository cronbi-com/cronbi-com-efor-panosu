"""Runner-only, read-only database maintenance. Never logs subprocess output."""
import base64
import datetime as dt
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile
import time

IMAGE = "public.ecr.aws/supabase/postgres@sha256:21ab971149317ea9cd12a8126fe4ebb34def08c8972956b0958cba0924409dab"
CA = Path(__file__).parent / "supabase-prod-ca.crt"
CA_HASH = "700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7"
MAGIC = b"CRONBI-BACKUP-1\n"
MAX_BYTES = 128 * 1024 * 1024
ANCHOR = dt.date(2026, 12, 8)
PULL_WAITS = (15, 45)  # Seconds between image download attempts.
# Exit codes are safe to report; tool output is not. 125: docker, 2: psql connection.
REASONS = {125: "container_start_failed", 2: "database_connection_failed"}


class MaintenanceError(Exception):
    pass


def due(day, interval):
    """Continuous UTC calendar days, including month/year boundaries."""
    return day >= ANCHOR and (day - ANCHOR).days % interval == 0


def plan(env, day):
    manual = env.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
    choice = env.get("MAINTENANCE_TASK", "all")
    if choice not in ("all", "backup", "ping"):
        raise MaintenanceError("invalid_task")
    return {
        task: env.get(flag) == "true"
        and ((choice in ("all", task)) if manual else due(day, days))
        for task, flag, days in (
            ("backup", "EFOR_BACKUP_ENABLED", 5),
            ("ping", "EFOR_KEEPALIVE_ENABLED", 3),
        )
    }


def run(args, *, env=None, data=None, output=None):
    try:
        result = subprocess.run(
            args, env=env, input=data, stdout=output or subprocess.PIPE,
            stderr=subprocess.PIPE, timeout=600, check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        raise MaintenanceError("tool_unavailable_or_timeout") from None
    if result.returncode:
        # pg_dump/psql errors can contain private schema/data. Do not emit them.
        raise MaintenanceError(REASONS.get(result.returncode, "database_tool_failed"))
    return result.stdout


def pull_image():
    """Download first, so a registry outage is retried and never looks like a database error."""
    for wait in (*PULL_WAITS, None):
        try:
            run(["docker", "pull", "--quiet", IMAGE])
            return
        except MaintenanceError:
            if wait is None:
                raise MaintenanceError("image_download_failed") from None
            time.sleep(wait)


def database_command(program, args, env):
    host = env.get("EFOR_DB_HOST", "")
    user = env.get("EFOR_DB_USER", "")
    if not re.fullmatch(r"aws-[a-z0-9-]+\.pooler\.supabase\.com", host):
        raise MaintenanceError("invalid_database_host")
    if not re.fullmatch(r"postgres\.[a-z]{20}", user):
        raise MaintenanceError("invalid_database_user")
    if not env.get("EFOR_DB_PASSWORD"):
        raise MaintenanceError("missing_database_password")
    if hashlib.sha256(CA.read_bytes()).hexdigest() != CA_HASH:
        raise MaintenanceError("invalid_ca")
    child = os.environ.copy()
    child.update(
        PGPASSWORD=env["EFOR_DB_PASSWORD"], PGHOST=host, PGUSER=user,
        PGPORT="5432", PGDATABASE="postgres", PGSSLMODE="verify-full",
        PGSSLROOTCERT="/supabase-ca.crt", PGCONNECT_TIMEOUT="30",
        PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=300000",
        PGAPPNAME="cronbi-actions-maintenance",
    )
    names = ("PGPASSWORD", "PGHOST", "PGUSER", "PGPORT", "PGDATABASE",
             "PGSSLMODE", "PGSSLROOTCERT", "PGCONNECT_TIMEOUT", "PGOPTIONS", "PGAPPNAME")
    command = ["docker", "run", "--rm", "--read-only", "--cap-drop=ALL",
               "--security-opt=no-new-privileges", "--mount",
               f"type=bind,src={CA.resolve()},dst=/supabase-ca.crt,readonly"]
    for name in names:
        command.extend(("--env", name))
    command.extend(("--entrypoint", program, IMAGE, "--no-password", *args))
    return command, child


def query(sql, env):
    command, child = database_command("psql", ["-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], env)
    return run(command, env=child).strip()


def key(password, salt):
    if len(password.encode()) < 32 or "\n" in password or "\r" in password:
        raise MaintenanceError("backup_passphrase_must_be_at_least_32_bytes")
    return base64.urlsafe_b64encode(hashlib.scrypt(
        password.encode(), salt=salt, n=32768, r=8, p=1, dklen=32, maxmem=128 * 1024 * 1024,
    ))


def seal(payload, password):
    from cryptography.fernet import Fernet
    if len(payload) > MAX_BYTES:
        raise MaintenanceError("backup_too_large")
    salt = os.urandom(16)
    return MAGIC + salt + Fernet(key(password, salt)).encrypt(payload)


def unseal(payload, password):
    from cryptography.fernet import Fernet, InvalidToken
    if not payload.startswith(MAGIC) or len(payload) > MAX_BYTES * 2:
        raise MaintenanceError("invalid_backup_format")
    salt, token = payload[len(MAGIC):len(MAGIC) + 16], payload[len(MAGIC) + 16:]
    try:
        # Some Python/Fernet versions accept omitted padding or alternate base64
        # spellings. Require the exact encoding emitted by seal on every version.
        decoded = base64.b64decode(token, altchars=b"-_", validate=True)
        if base64.urlsafe_b64encode(decoded) != token:
            raise ValueError("noncanonical_token")
        return Fernet(key(password, salt)).decrypt(token)
    except (InvalidToken, ValueError):
        raise MaintenanceError("backup_authentication_failed") from None


def backup(env, destination):
    password = env.get("EFOR_BACKUP_PASSPHRASE", "")
    key(password, b"configuration-ok")  # Validate before connecting to production.
    if destination.exists():
        raise MaintenanceError("output_already_exists")
    with tempfile.TemporaryDirectory(prefix="cronbi-backup-") as temporary:
        dump = Path(temporary) / "application-auth.dump"
        command, child = database_command("pg_dump", [
            "--format=custom", "--lock-wait-timeout=5s",
            "--schema=auth", "--schema=public", "--schema=efor_private",
        ], env)
        with dump.open("xb") as output:
            run(command, env=child, output=output)
        if not 0 < dump.stat().st_size <= MAX_BYTES:
            raise MaintenanceError("invalid_dump_size")
        archive = dump.read_bytes()
        toc = run(["docker", "run", "--rm", "-i", "--network=none", "--read-only",
                   "--entrypoint", "pg_restore", IMAGE, "--list"], data=archive)
        if not archive.startswith(b"PGDMP") or b"TABLE auth users " not in toc or b"TABLE efor_private runtime_state " not in toc:
            raise MaintenanceError("invalid_dump_contents")
        roles = query("select coalesce(json_agg(json_build_object('name',rolname,'inherit',rolinherit,'bypassrls',rolbypassrls) order by rolname),'[]'::json) from pg_roles where rolname !~ '^pg_';", env)
        json.loads(roles)
        manifest = json.dumps({
            "format": 1, "createdAt": dt.datetime.now(dt.timezone.utc).isoformat(),
            "commit": env.get("GITHUB_SHA"), "runId": env.get("GITHUB_RUN_ID"),
            "schemas": ["auth", "public", "efor_private"],
            "dumpSha256": hashlib.sha256(archive).hexdigest(),
            "postgresImage": IMAGE, "validation": "archive TOC and encryption round trip; no automatic restore test",
            "excludes": ["Storage objects", "Edge secrets", "platform settings"],
        }, indent=2).encode()
        buffer = io.BytesIO()
        with tarfile.open(fileobj=buffer, mode="w:gz") as tar:
            for name, data in (("application-auth.dump", archive), ("role-names.json", roles), ("manifest.json", manifest)):
                info = tarfile.TarInfo(name)
                info.size, info.mode = len(data), 0o600
                tar.addfile(info, io.BytesIO(data))
        plain = buffer.getvalue()
        encrypted = seal(plain, password)
        if unseal(encrypted, password) != plain:
            raise MaintenanceError("encryption_check_failed")
        destination.mkdir(mode=0o700, parents=True)
        (destination / "database.tar.gz.enc").write_bytes(encrypted)
        digest = hashlib.sha256(encrypted).hexdigest()
        (destination / "SHA256SUMS").write_text(digest + "  database.tar.gz.enc\n")


def main():
    os.umask(0o077)
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    if mode == "plan":
        tasks = plan(os.environ, dt.datetime.now(dt.timezone.utc).date())
        with open(os.environ["GITHUB_OUTPUT"], "a") as output:
            for task, enabled in tasks.items():
                output.write(f"{task}={str(enabled).lower()}\n")
        print("Takvim kontrol edildi: " + ", ".join(k for k, v in tasks.items() if v))
    elif mode == "ping":
        pull_image()
        if query("select count(*) from efor_private.runtime_state where singleton;", os.environ) != b"1":
            raise MaintenanceError("runtime_record_missing")
        print("Veritabanı TLS bağlantısı ve salt okunur uygulama sorgusu başarılı.")
    elif mode == "backup":
        pull_image()
        backup(os.environ, Path(os.environ["RUNNER_TEMP"]) / "efor-backup-encrypted")
        print("Veritabanı yedeği alındı; arşiv ve şifreleme doğrulandı. Yalnız şifreli paket yüklenebilir.")
    elif mode == "decrypt" and len(sys.argv) == 4:
        from getpass import getpass
        source, destination = Path(sys.argv[2]), Path(sys.argv[3])
        if destination.exists():
            raise MaintenanceError("output_already_exists")
        plain = unseal(source.read_bytes(), getpass("Yedek açma parolası (görünmez): "))
        with destination.open("xb") as output:
            output.write(plain)
        print("Şifreli paket doğrulandı ve açıldı; veritabanına yükleme yapılmadı.")
    else:
        raise MaintenanceError("invalid_command")


if __name__ == "__main__":
    try:
        main()
    except MaintenanceError as error:
        print("Bakım tamamlanamadı: " + str(error), file=sys.stderr)
        sys.exit(1)
    except (Exception, KeyboardInterrupt):
        print("Bakım tamamlanamadı; özel hata ayrıntıları gizlendi.", file=sys.stderr)
        sys.exit(1)
