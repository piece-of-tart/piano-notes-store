import os
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "deploy"))
from cluster import Cluster, FEATURE, REVISION, IMAGES, ORDER, render, validate_release  # noqa: E402

REGISTRY = "registry.test:5000/pianoforma"


def release(digit="1"):
    return {
        "revision": digit * 40,
        "schema": 5,
        "feature": "duration",
        "images": {name: f"{REGISTRY}/{name}@sha256:{digit * 64}" for name in IMAGES},
    }


class TestDelivery(unittest.TestCase):
    def setUp(self):
        with patch.dict(os.environ, KUBECONFIG="fake"):
            self.cluster = Cluster("local", "piano.test")
        self.previous = {name: release("2")["images"][name] for name in ORDER}
        self.cluster.snapshot = Mock(return_value=(self.previous, "legacy", "2" * 40))
        self.cluster.job = Mock()
        self.cluster.switch = Mock()

    def test_partial_deploy_is_not_a_rollback_point(self):
        del self.cluster.snapshot
        deployments = {
            obj["metadata"]["name"]: obj
            for obj in render("app", release(), "cluster.test")
            if obj["kind"] == "Deployment"
        }
        self.cluster.get = lambda resource: deployments[resource.split("/")[1]]
        self.assertEqual(self.cluster.snapshot()[1:], ("duration", "1" * 40))
        deployments["api"]["metadata"]["annotations"][REVISION] = "3" * 40
        self.assertEqual(
            deployments["web"]["metadata"]["annotations"][FEATURE], "duration"
        )
        with self.assertRaisesRegex(RuntimeError, "Interrupted release"):
            self.cluster.deliver(release())
        self.cluster.job.assert_not_called()
        self.cluster.switch.assert_not_called()
        self.cluster.deliver(release("2"), rollback=True)
        self.cluster.switch.assert_called_once_with(
            release("2")["images"], "duration", "2" * 40, ORDER[::-1]
        )

    def test_open_demo_must_fail_before_sending_a_password(self):
        from smoke import verify

        with (
            patch.dict(os.environ, DEMO_AUTH="reader:password"),
            patch("urllib.request.build_opener") as build,
        ):
            client = build.return_value
            client.open.return_value.__enter__.return_value.status = 200
            with self.assertRaisesRegex(RuntimeError, "expected 401"):
                verify("https://cluster.test", "duration")
            self.assertFalse(client.open.call_args.args[0].has_header("Authorization"))

    def test_mutable_init_image_fails_render(self):
        with patch(
            "cluster.subprocess.check_output",
            return_value=b"kind: Job\nspec: {template: {spec: {containers: [], initContainers: [{name: pg, image: pg:latest}]}}}",
        ):
            with self.assertRaisesRegex(ValueError, "Mutable image"):
                render("jobs", release(), "cluster.test")

    def test_digest_policy(self):
        validate_release(release(), REGISTRY)
        for ref in (
            "api:latest",
            "attacker/" + release()["images"]["api"],
            release()["images"]["web"],
        ):
            with self.subTest(ref=ref), self.assertRaises(ValueError):
                bad = release()
                bad["images"]["api"] = ref
                validate_release(bad, REGISTRY)

    def test_no_switch_after_failed_migration(self):
        self.cluster.job.side_effect = RuntimeError("migration")
        with self.assertRaisesRegex(RuntimeError, "migration"):
            self.cluster.deliver(release())
        self.cluster.switch.assert_not_called()

    def test_smoke_failure_restores_old_set_in_reverse(self):
        self.cluster.switch.side_effect = [RuntimeError("smoke"), None]
        with self.assertRaisesRegex(RuntimeError, "smoke"):
            self.cluster.deliver(release())
        self.cluster.job.assert_called_once_with(release(), "migrate")
        self.assertEqual(self.cluster.switch.call_count, 2)
        self.cluster.switch.assert_called_with(
            self.previous, "legacy", "2" * 40, ("web", "worker", "api")
        )

    def test_rollback_never_runs_migrations_or_seed(self):
        self.cluster.deliver(release(), rollback=True)
        self.cluster.job.assert_not_called()
        self.cluster.switch.assert_called_once_with(
            release()["images"], "duration", "1" * 40, ORDER[::-1]
        )

    def test_kustomize_substitutes_all_images_and_host(self):
        result = set()
        for stage in ("bootstrap", "app", "jobs", "data"):
            for resource in render(stage, release(), "cluster.test"):
                if resource["kind"] == "Ingress":
                    self.assertEqual(
                        resource["spec"]["tls"][0]["hosts"], ["cluster.test"]
                    )
                    self.assertEqual(
                        resource["spec"]["rules"][0]["host"], "cluster.test"
                    )
                if resource["kind"] not in ("Job", "Deployment", "StatefulSet"):
                    continue
                spec = resource["spec"]["template"]["spec"]
                if resource["kind"] == "Deployment":
                    (spread,) = spec["topologySpreadConstraints"]
                    self.assertEqual(spread["whenUnsatisfiable"], "DoNotSchedule")
                    self.assertEqual(spread["matchLabelKeys"], ["pod-template-hash"])
                self.assertEqual(spec["serviceAccountName"], "piano")
                self.assertTrue(spec["securityContext"]["runAsNonRoot"])
                for container in spec["containers"] + spec.get("initContainers", []):
                    name = container["name"]
                    self.assertIn("@sha256:", container["image"])
                    self.assertTrue(
                        container["securityContext"]["readOnlyRootFilesystem"]
                    )
                    if name in ("web", "api"):
                        drain = container["lifecycle"]["preStop"]["sleep"]["seconds"]
                        self.assertGreater(drain, 0)
                        self.assertGreater(
                            spec["terminationGracePeriodSeconds"], drain + 8
                        )
                    if name in IMAGES:
                        result.add(name)
                        self.assertEqual(container["image"], release()["images"][name])
        self.assertEqual(result, IMAGES)

    def test_wrong_live_digest_is_a_failure(self):
        import json

        self.cluster.get = Mock(return_value={"spec": {"replicas": 1}})
        self.cluster.kubectl = Mock(
            return_value=json.dumps(
                {
                    "items": [
                        {
                            "metadata": {"name": "api-1"},
                            "status": {
                                "containerStatuses": [
                                    {"name": "api", "ready": True, "imageID": "wrong"}
                                ]
                            },
                        }
                    ]
                }
            )
        )
        with self.assertRaisesRegex(RuntimeError, "mismatch"):
            self.cluster.check_pods("api", release()["images"]["api"])
