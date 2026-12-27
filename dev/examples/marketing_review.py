"""Executable example for one Northstar review. Run with Python 3.10+.

One review period and one output per slot. File validation, actor IDs, time
and runner events are simulated inputs. No agents, network, file creation,
real authentication or integration tests run here.
"""

from dataclasses import asdict, dataclass, field
import json
import unittest


@dataclass
class Review:
    # IDs stand in for named employees. One Directory entry per employee.
    people: dict = field(default_factory=lambda: {
        "E-01": {"name": "Adam", "kind": "human", "jobs": ["CEO", "Designer"]},
        "E-02": {"name": "Julian", "kind": "AI", "jobs": ["Operations"]},
        "E-03": {"name": "Marco", "kind": "AI", "jobs": ["CMO"]},
        "E-17": {"name": "Miles", "kind": "AI", "jobs": ["Inventory analyst", "Reporting analyst"]},
    })
    directory_revision: int = 1
    tasks: dict = field(default_factory=dict)
    decisions: dict = field(default_factory=dict)
    cover_receipts: dict = field(default_factory=dict)
    required_art: bool = False

    def resolve(self, job):
        matches = [eid for eid, entry in self.people.items() if job in entry["jobs"]]
        if len(matches) != 1:
            raise ValueError("Resolve missing or conflicting service ownership")
        return matches[0]

    def transfer_ceo(self, successor):
        if successor not in self.people:
            raise ValueError("Unknown successor")
        previous = self.resolve("CEO")
        if previous != successor:
            self.people[previous]["jobs"].remove("CEO")
            self.people[successor]["jobs"].append("CEO")
            self.directory_revision += 1

    def request(self, slot, revision):
        # The parent and occurrence are fixed in this example. The output
        # slot is stable even when the display title or requester changes.
        if slot in self.tasks:
            return self.tasks[slot]
        if revision != self.directory_revision:
            raise ValueError("Refresh the Directory")
        service = {"cover": "Designer", "comparison": "Reporting analyst"}[slot]
        recipient = self.resolve(service)
        human = self.people[recipient]["kind"] == "human"
        if slot == "cover" and not human:
            raise ValueError("An original from a human designer is required")
        task = {"to": recipient, "status": "offered" if human else "in_progress"}
        self.tasks[slot] = task
        return task

    def decide(self, chair, decision_id):
        # A single issue was raised about incompatible reporting periods.
        if chair != self.resolve("CEO"):
            raise PermissionError("Current CEO authority required")
        if decision_id in self.decisions:
            decision = self.decisions[decision_id]
            if decision["chair"] != chair:
                raise ValueError("Decision ID already used by another chair")
            return decision
        self.request("comparison", self.directory_revision)
        self.decisions[decision_id] = {"chair": chair, "output": "comparison"}
        return self.decisions[decision_id]

    def cover(self, event, actor=None, verified_png=None, *, request_id=None):
        """Apply a serialized event from the assignee or the trusted runner."""
        task = self.tasks["cover"]
        status = task["status"]
        if event in ("submit", "veto"):
            if actor != task["to"] or actor != self.resolve("Designer"):
                raise PermissionError("Current assignee required")
        elif actor is not None:
            raise PermissionError("Only the runner can submit check or clock events")
        # One occurrence lets the example use the event name as a default ID.
        key = request_id if request_id is not None else event
        fingerprint = [event, actor, verified_png]
        if key in self.cover_receipts:
            if self.cover_receipts[key] != fingerprint:
                raise ValueError("Conflicting request ID")
            return
        if status == "submitted" and event == "deadline":
            pass  # On-time submission awaiting its own review cutoff
        elif status == "offered" and event == "submit":
            if not verified_png:
                raise ValueError("Supply a validated 1600 by 900 PNG")
            task.update(status="submitted", asset=verified_png)
        elif status in ("offered", "submitted") and event == "veto":
            task["status"] = "vetoed"
        elif status == "offered" and event == "deadline":
            task["status"] = "expired"
        elif status == "submitted" and event == "review_cutoff":
            task["status"] = "expired"
        elif status == "submitted" and event == "check_passed":
            task["status"] = "accepted"
        else:
            raise ValueError("Stale or incompatible event")
        self.cover_receipts[key] = fingerprint

    def verify_period(self):
        self.tasks["comparison"]["status"] = "accepted"

    def my_work(self, employee):
        return [key for key, t in self.tasks.items()
                if t["to"] == employee and t["status"] == "offered"]

    def deck_inputs(self):
        # The real builder and renderer must still verify the .pptx.
        if self.tasks.get("comparison", {}).get("status") != "accepted":
            return None
        art = self.tasks["cover"]
        if art["status"] == "accepted":
            return ("verified comparison", art["asset"])
        if art["status"] in ("vetoed", "expired") and not self.required_art:
            return ("verified comparison", "approved plain template")
        return None


class MarketingReviewTests(unittest.TestCase):
    def setUp(self):
        self.r = Review()
        self.r.transfer_ceo("E-02")
        self.r.request("cover", self.r.directory_revision)

    def test_transfer_preserves_design_job(self):
        self.assertEqual(self.r.resolve("CEO"), "E-02")
        self.assertEqual(self.r.people["E-01"]["jobs"], ["Designer"])
        self.assertEqual(self.r.my_work("E-01"), ["cover"])
        with self.assertRaises(PermissionError):
            self.r.decide("E-01", "correct-period")

    def test_decision_replay_requires_same_current_chair(self):
        first = self.r.decide("E-02", "correct-period")
        self.assertEqual(self.r.decide("E-02", "correct-period"), first)
        with self.assertRaises(PermissionError):
            self.r.decide("E-03", "correct-period")
        self.r.transfer_ceo("E-01")
        with self.assertRaises(PermissionError):
            self.r.decide("E-02", "correct-period")
        with self.assertRaises(ValueError):
            self.r.decide("E-01", "correct-period")
        self.assertEqual(self.r.decisions["correct-period"]["chair"], "E-02")

    def test_veto_replay_is_bound_to_actor_and_request_after_restore(self):
        self.r.cover("veto", "E-01", request_id="R1")
        restored = Review(**json.loads(json.dumps(asdict(self.r))))
        restored.cover("veto", "E-01", request_id="R1")
        with self.assertRaises(PermissionError):
            restored.cover("veto", "E-03", request_id="R1")
        with self.assertRaises(ValueError):
            restored.cover("submit", "E-01", "cover-v1", request_id="R1")
        self.assertEqual(restored.tasks["cover"]["status"], "vetoed")
        self.assertEqual(len(restored.cover_receipts), 1)

    def test_user_cannot_certify_own_submission(self):
        self.r.cover("submit", "E-01", "cover-v1")
        with self.assertRaises(PermissionError):
            self.r.cover("check_passed", "E-01")
        self.assertEqual(self.r.tasks["cover"]["status"], "submitted")

    def test_stale_directory_cannot_create_work(self):
        with self.assertRaises(ValueError):
            self.r.request("comparison", 1)
        self.assertNotIn("comparison", self.r.tasks)

    def test_ambiguous_roles_do_not_broadcast(self):
        self.r.people["E-03"]["jobs"].append("Reporting analyst")
        with self.assertRaises(ValueError):
            self.r.decide("E-02", "correct-period")
        self.assertFalse(self.r.decisions)
        self.assertNotIn("comparison", self.r.tasks)

    def test_unattended_meeting_and_deadline(self):
        self.r.decide("E-02", "correct-period")
        self.r.cover("deadline")
        self.assertFalse(self.r.my_work("E-01"))
        self.assertIsNone(self.r.deck_inputs())
        self.r.verify_period()
        self.assertEqual(self.r.deck_inputs()[1], "approved plain template")
        self.assertEqual(self.r.tasks["comparison"]["to"], "E-17")
        with self.assertRaises(ValueError):
            self.r.cover("submit", "E-01", "late-cover")

    def test_restart_preserves_veto_and_meeting_decision(self):
        self.r.cover("veto", "E-01")
        self.r.decide("E-02", "correct-period")
        restored = Review(**json.loads(json.dumps(asdict(self.r))))
        restored.decide("E-02", "correct-period")
        restored.request("cover", restored.directory_revision)
        restored.verify_period()
        self.assertEqual(len(restored.decisions), 1)
        self.assertEqual(len(restored.tasks), 2)
        self.assertFalse(restored.my_work("E-01"))
        self.assertEqual(restored.deck_inputs()[1], "approved plain template")

    def test_required_art_has_no_fallback(self):
        self.r.required_art = True
        self.r.cover("veto", "E-01")
        self.r.decide("E-02", "correct-period")
        self.r.verify_period()
        self.assertIsNone(self.r.deck_inputs())

    def test_review_timeout_cannot_release_two_versions(self):
        self.r.cover("submit", "E-01", "cover-v1")
        self.r.cover("deadline")
        self.r.decide("E-02", "correct-period")
        self.r.verify_period()
        self.assertIsNone(self.r.deck_inputs())
        self.r.cover("review_cutoff")
        with self.assertRaises(ValueError):
            self.r.cover("check_passed")
        self.assertEqual(self.r.deck_inputs()[1], "approved plain template")

    def test_invalid_and_duplicate_uploads(self):
        with self.assertRaises(PermissionError):
            self.r.cover("submit", "E-03", "wrong-assignee")
        with self.assertRaises(ValueError):
            self.r.cover("submit", "E-01")
        self.assertEqual(self.r.my_work("E-01"), ["cover"])
        self.r.cover("submit", "E-01", "cover-v1")
        self.r.cover("submit", "E-01", "cover-v1")
        self.r.cover("deadline")
        self.assertEqual(self.r.tasks["cover"]["status"], "submitted")
        self.r.cover("check_passed")
        self.r.decide("E-02", "correct-period")
        self.r.verify_period()
        self.assertEqual(self.r.deck_inputs(), ("verified comparison", "cover-v1"))
        self.assertFalse(self.r.my_work("E-01"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
