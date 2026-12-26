"""No cloud access: scheduling, authenticated encryption, fail-closed uploads."""
import datetime as dt
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[2] / "scripts/database-maintenance.py"
spec = importlib.util.spec_from_file_location("maintenance", SCRIPT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


class MaintenanceTests(unittest.TestCase):
    def test_intervals_cross_month_year_and_leap_day(self):
        for interval in (3, 5):
            days = [m.ANCHOR + dt.timedelta(days=n) for n in range(900)]
            selected = [day for day in days if m.due(day, interval)]
            self.assertTrue(all((b - a).days == interval for a, b in zip(selected, selected[1:])))
        self.assertFalse(m.due(m.ANCHOR - dt.timedelta(days=1), 3))

    def test_dispatch_and_independent_flags(self):
        env = {"EFOR_BACKUP_ENABLED": "true", "EFOR_KEEPALIVE_ENABLED": "true"}
        self.assertEqual(m.plan(env, m.ANCHOR + dt.timedelta(days=3)), {"backup": False, "ping": True})
        self.assertEqual(m.plan(env, m.ANCHOR + dt.timedelta(days=5)), {"backup": True, "ping": False})
        env.update(GITHUB_EVENT_NAME="workflow_dispatch", MAINTENANCE_TASK="backup")
        self.assertEqual(m.plan(env, m.ANCHOR + dt.timedelta(days=1)), {"backup": True, "ping": False})
        env["EFOR_BACKUP_ENABLED"] = "false"
        self.assertEqual(m.plan(env, m.ANCHOR), {"backup": False, "ping": False})
        self.assertEqual(m.plan({}, m.ANCHOR), {"backup": False, "ping": False})

    def test_authenticated_encryption_and_random_salt(self):
        password, plain = "synthetic-test-passphrase-" * 3, b"private dump contents"
        a, b = m.seal(plain, password), m.seal(plain, password)
        self.assertNotEqual(a, b)
        self.assertNotIn(plain, a)
        self.assertEqual(m.unseal(a, password), plain)
        for changed in (a[:-1], a + b"=", a + b"\n", a[:30] + bytes([a[30] ^ 1]) + a[31:]):
            with self.assertRaises(m.MaintenanceError):
                m.unseal(changed, password)
        # Even a permissive downstream decoder must never see invalid encoding.
        with patch("cryptography.fernet.Fernet.decrypt", return_value=plain) as decoder:
            with self.assertRaises(m.MaintenanceError):
                m.unseal(a[:-1], password)
            decoder.assert_not_called()
        with self.assertRaises(m.MaintenanceError):
            m.unseal(a, "different-test-passphrase-" * 3)
        with self.assertRaises(m.MaintenanceError):
            m.seal(plain, "short")

    def test_connection_requires_tls_readonly_and_no_secrets_in_arguments(self):
        env = {"EFOR_DB_HOST": "aws-0-eu-central-1.pooler.supabase.com",
               "EFOR_DB_USER": "postgres." + "a" * 20, "EFOR_DB_PASSWORD": "private-marker"}
        command, child = m.database_command("psql", [], env)
        self.assertNotIn(env["EFOR_DB_PASSWORD"], " ".join(command))
        self.assertEqual(child["PGSSLMODE"], "verify-full")
        self.assertIn("default_transaction_read_only=on", child["PGOPTIONS"])
        for host in ("localhost", "attacker.example", "x.pooler.supabase.com.evil.test"):
            with self.assertRaises(m.MaintenanceError):
                m.database_command("psql", [], {**env, "EFOR_DB_HOST": host})

    def test_subprocess_errors_do_not_expose_private_output(self):
        import subprocess
        with patch.object(m.subprocess, "run", return_value=subprocess.CompletedProcess([], 1, b"private-output", b"private-error")):
            with self.assertRaisesRegex(m.MaintenanceError, "^database_tool_failed$"):
                m.run(["fixture"])

    def test_image_pull_is_retried_before_failing(self):
        import subprocess
        ok, bad = subprocess.CompletedProcess([], 0, b"", b""), subprocess.CompletedProcess([], 1, b"", b"private-error")
        with patch.object(m.time, "sleep") as sleep:
            with patch.object(m.subprocess, "run", side_effect=[bad, bad, ok]) as execute:
                m.pull_image()
                self.assertEqual(execute.call_count, 3)
                self.assertEqual(execute.call_args.args[0], ["docker", "pull", "--quiet", m.IMAGE])
            self.assertEqual(sleep.call_count, 2)
            with patch.object(m.subprocess, "run", return_value=bad) as execute:
                with self.assertRaisesRegex(m.MaintenanceError, "^image_download_failed$"):
                    m.pull_image()
                self.assertEqual(execute.call_count, len(m.PULL_WAITS) + 1)

    def test_failure_reason_separates_container_and_connection(self):
        import subprocess
        for code, reason in ((125, "container_start_failed"), (2, "database_connection_failed"), (3, "database_tool_failed")):
            with patch.object(m.subprocess, "run", return_value=subprocess.CompletedProcess([], code, b"private-output", b"private-error")):
                with self.assertRaisesRegex(m.MaintenanceError, f"^{reason}$"):
                    m.run(["fixture"])

    def test_ping_and_backup_download_image_first(self):
        for mode in ("ping", "backup"):
            with patch.object(m.sys, "argv", ["maintenance", mode]), patch.object(m, "pull_image", side_effect=m.MaintenanceError("image_download_failed")), patch.object(m, "query") as query, patch.object(m, "backup") as backup:
                with self.assertRaisesRegex(m.MaintenanceError, "^image_download_failed$"):
                    m.main()
                query.assert_not_called()
                backup.assert_not_called()

    def test_backup_only_publishes_after_validation_and_roundtrip(self):
        env = {"EFOR_BACKUP_PASSPHRASE": "synthetic-test-passphrase-" * 3}
        def execute(args, **kwargs):
            if kwargs.get("output"):
                kwargs["output"].write(b"PGDMPsynthetic-test-archive")
                return None
            return b"TABLE auth users owner\nTABLE efor_private runtime_state owner\n"
        with tempfile.TemporaryDirectory() as folder, patch.object(m, "database_command", return_value=(["fixture"], {})), patch.object(m, "query", return_value=b"[]"), patch.object(m, "run", side_effect=execute):
            target = Path(folder) / "encrypted"
            m.backup(env, target)
            self.assertEqual({p.name for p in target.iterdir()}, {"database.tar.gz.enc", "SHA256SUMS"})
            decrypted = m.unseal((target / "database.tar.gz.enc").read_bytes(), env["EFOR_BACKUP_PASSPHRASE"])
            with tarfile.open(fileobj=io.BytesIO(decrypted), mode="r:gz") as tar:
                self.assertEqual(set(tar.getnames()), {"application-auth.dump", "role-names.json", "manifest.json"})
                manifest = json.load(tar.extractfile("manifest.json"))
                self.assertEqual(manifest["schemas"], ["auth", "public", "efor_private"])
            with patch.object(m, "unseal", side_effect=m.MaintenanceError("failed_verification")):
                rejected = Path(folder) / "rejected"
                with self.assertRaises(m.MaintenanceError):
                    m.backup(env, rejected)
                self.assertFalse(rejected.exists())
            with patch.object(m, "run", return_value=b"invalid archive"):
                rejected = Path(folder) / "bad-dump"
                with self.assertRaises(m.MaintenanceError):
                    m.backup(env, rejected)
                self.assertFalse(rejected.exists())


if __name__ == "__main__":
    unittest.main()
