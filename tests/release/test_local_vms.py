"""Lifecycle checks in a fresh directory, with no QEMU or network needed."""

from contextlib import chdir
from importlib import import_module
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import call, patch

vm = import_module("infra.local-vms.vm")


class LocalVMTests(unittest.TestCase):
    def setUp(self):
        area = self.enterContext(tempfile.TemporaryDirectory())
        self.state = Path(area).resolve()
        self.enterContext(chdir(self.state))
        self.enterContext(patch.object(vm, "STATE", self.state))
        self.enterContext(patch.dict(os.environ))
        os.environ.pop("PIANO_VM_BUILD", None)
        Path("build.id").write_text("a" * 32)
        Path("root.raw").touch()
        self.qmp = self.enterContext(patch.object(vm, "qmp", return_value={}))
        self.guest = self.enterContext(patch.object(vm, "guest"))
        self.command = self.enterContext(patch.object(vm.subprocess, "run"))

    def invoke(self, *args):
        with patch("sys.argv", ["vm.py", *args]):
            vm.main()

    def test_refuses_shared_or_stale_directory(self):
        self.state.chmod(0o755)
        with self.assertRaisesRegex(SystemExit, "private"):
            self.invoke("start", "server")
        self.state.chmod(0o700)
        os.environ["PIANO_VM_BUILD"] = "old state"
        with self.assertRaisesRegex(SystemExit, "differ"):
            self.invoke("quit", "agent")
        self.command.assert_not_called()
        self.qmp.assert_not_called()

    def test_clean_keeps_cache_and_refuses_active_or_redirected_paths(self):
        Path("cache").mkdir()
        Path("cache/blob").write_text("fixture")
        Path("agent.qmp").touch()
        with self.assertRaisesRegex(SystemExit, "Destroy"):
            self.invoke("clean")
        Path("agent.qmp").unlink()
        Path("kernel").symlink_to("cache/blob")
        with self.assertRaisesRegex(SystemExit, "symlink"):
            self.invoke("clean")
        self.assertTrue(Path("root.raw").exists())
        Path("kernel").unlink()
        self.invoke("clean")
        self.assertFalse(Path("root.raw").exists())
        self.assertEqual(Path("cache/blob").read_text(), "fixture")

    def test_failed_outage_check_still_resumes_the_guest_and_link(self):
        self.guest.side_effect = [None, TimeoutError()]
        with patch("builtins.print"), self.assertRaises(TimeoutError):
            self.invoke("drill")
        self.assertEqual(
            self.qmp.call_args_list,
            [
                call("server", "set_link", name="isolated", up=False),
                call("agent", "stop"),
                call("agent", "query-status"),
                call("agent", "cont"),
                call("server", "set_link", name="isolated", up=True),
            ],
        )
