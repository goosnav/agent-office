"""All-hands pause and resume contract, Python 3.10+.

Serialized events, one work slot per listener. The runner records simulated
model dispatches. No real inference, external actions or storage are involved.
A bulletin enters a listener's context without generating a model response.
"""

from dataclasses import dataclass, field
import unittest


@dataclass
class Listener:
    state: str = "idle"
    online: bool = True
    manual_pause: bool = False
    retired: bool = False
    checkpoint: str = "start"
    lease: int = 0
    submitted: str | None = None
    context: list = field(default_factory=list)


class Office:
    def __init__(self, size=1):
        self.staff = [Listener() for _ in range(size)]
        self.meeting = None
        self.closed = set()
        self.bulletins = {}
        self.stopped = False
        self.model_calls = []

    def dispatch(self):
        if self.meeting is not None or self.stopped:
            return
        for index, person in enumerate(self.staff):
            if person.retired or person.manual_pause or not person.online:
                continue
            if person.state != "ready" or person.submitted is not None:
                continue
            # Attach missed bulletins before the next ordinary turn.
            self.catch_up(person)
            person.state = "running"
            person.lease += 1
            self.model_calls.append((index, person.checkpoint, tuple(person.context)))

    def catch_up(self, person):
        for key in self.bulletins:
            if key not in person.context:
                person.context.append(key)

    def save(self, person, lease, checkpoint):
        if person.state != "running" or lease != person.lease:
            raise ValueError("Stale worker")
        person.checkpoint = checkpoint

    def begin(self, meeting):
        if meeting in self.closed or meeting == self.meeting:
            return
        if self.meeting is not None or self.stopped:
            raise ValueError("Cannot open another meeting")
        self.meeting = meeting
        for person in self.staff:
            if person.state == "running":
                # Fence the old attempt and retain its last committed checkpoint.
                person.lease += 1
                person.state = "reconcile" if person.submitted else "ready"

    def announce(self, meeting, message_id, text):
        key = (meeting, message_id)
        if key in self.bulletins:
            if self.bulletins[key] != text:
                raise ValueError("Conflicting bulletin")
            return
        if meeting != self.meeting or meeting is None or self.stopped:
            raise ValueError("No matching live meeting")
        self.bulletins[key] = text
        for person in self.staff:
            if person.online and not person.retired:
                self.catch_up(person)

    def dependency_ready(self, person):
        if person.state == "waiting":
            person.state = "ready"
            self.dispatch()

    def end(self, meeting):
        if meeting in self.closed:
            return
        if meeting != self.meeting or meeting is None:
            raise ValueError("Wrong meeting")
        self.closed.add(meeting)
        self.meeting = None
        self.dispatch()


class AllHandsTests(unittest.TestCase):
    def test_64_listeners_need_no_inference(self):
        office = Office(64)
        office.begin("A")
        office.announce("A", 1, "Friday review moved to noon")
        office.end("A")
        self.assertTrue(all(p.context == [("A", 1)] for p in office.staff))
        self.assertEqual(office.model_calls, [])

    def test_checkpoint_fence_and_duplicate_events(self):
        office = Office()
        person = office.staff[0]
        person.state = "ready"
        office.dispatch()
        old = person.lease
        office.save(person, old, "slide 3")
        office.begin("A")
        office.begin("A")
        office.announce("A", 1, "Use updated figures")
        office.announce("A", 1, "Use updated figures")
        office.dispatch()
        self.assertEqual(len(office.model_calls), 1)
        office.end("A")
        office.begin("A")
        office.end("A")
        office.announce("A", 1, "Use updated figures")
        self.assertEqual(office.model_calls[1:], [(0, "slide 3", (("A", 1),))])
        with self.assertRaises(ValueError):
            office.save(person, old, "stale result")
        with self.assertRaises(ValueError):
            office.announce("A", 1, "Different instruction")

    def test_submitted_effect_must_be_reconciled(self):
        office = Office()
        person = office.staff[0]
        person.state, person.submitted = "running", "shipment-9"
        office.begin("A")
        office.end("A")
        self.assertEqual((person.state, person.submitted), ("reconcile", "shipment-9"))
        self.assertEqual(office.model_calls, [])

    def test_dependency_arrives_during_pause(self):
        office = Office(2)
        first, second = office.staff
        first.state = second.state = "waiting"
        office.begin("A")
        office.dependency_ready(first)
        office.dependency_ready(first)
        self.assertEqual(office.model_calls, [])
        office.end("A")
        self.assertEqual(office.model_calls, [(0, "start", ())])
        self.assertEqual(second.state, "waiting")

    def test_end_preserves_manual_pause_and_retirement(self):
        office = Office(2)
        first, second = office.staff
        first.state = second.state = "ready"
        first.manual_pause = True
        office.begin("A")
        second.retired = True
        office.end("A")
        self.assertEqual(office.model_calls, [])

    def test_emergency_stop_overrides_resume(self):
        office = Office()
        office.staff[0].state = "ready"
        office.begin("A")
        office.stopped = True
        office.end("A")
        office.dispatch()
        self.assertEqual(office.model_calls, [])

    def test_absent_listener_gets_bulletins_before_work(self):
        office = Office()
        person = office.staff[0]
        person.online, person.state = False, "ready"
        office.begin("A")
        office.announce("A", 1, "Updated deadline")
        office.announce("A", 2, "New report attached")
        office.end("A")
        self.assertEqual(person.context, [])
        self.assertEqual(office.model_calls, [])
        person.online = True
        office.dispatch()
        self.assertEqual(office.model_calls, [(0, "start", (("A", 1), ("A", 2)))])


if __name__ == "__main__":
    unittest.main(verbosity=2)
