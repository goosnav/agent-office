"""All-hands pause and resume contract, Python 3.10+.

Serialized events, one work slot per listener. A fixed concurrency limit
stands in for the full scheduler. No real inference, external actions or
storage are involved. Bulletin references cost no model turns.
"""

from dataclasses import dataclass, field
import unittest


@dataclass
class Listener:
    employee_id: int
    state: str = "idle"
    online: bool = True
    can_listen: bool = True
    manual_pause: bool = False
    retired: bool = False
    checkpoint: str = "start"
    lease: int = 0
    submitted: str | None = None
    context: list = field(default_factory=list)


class Office:
    def __init__(self, size=1, max_active=4):
        if max_active < 1:
            raise ValueError("At least one slot required")
        self.max_active = max_active
        self.staff = [Listener(i) for i in range(size)]
        self.next_id = size
        self.meeting = None
        self.audience = set()
        self.closed = set()
        self.bulletins = {}
        self.stopped = False
        self.model_calls = []

    def hire(self):
        person = Listener(self.next_id)
        self.next_id += 1
        self.staff.append(person)
        return person

    def eligible(self):
        return {p.employee_id for p in self.staff if p.can_listen and not p.retired}

    def dispatch(self):
        if self.meeting is not None or self.stopped:
            return
        slots = self.max_active - sum(p.state == "running" for p in self.staff)
        for person in self.staff:
            if slots <= 0:
                return
            if person.retired or person.manual_pause or not person.online:
                continue
            if person.state != "ready" or person.submitted is not None:
                continue
            # Attach missed bulletins before the next ordinary turn.
            self.catch_up(person)
            person.state = "running"
            person.lease += 1
            self.model_calls.append((person.employee_id, person.checkpoint, tuple(person.context)))
            slots -= 1

    def catch_up(self, person):
        # Rebuild the visible references from original and current rights.
        person.context = [key for key, (_, audience) in self.bulletins.items()
                          if person.can_listen and not person.retired
                          and person.employee_id in audience]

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
        self.audience = self.eligible()
        for person in self.staff:
            if person.state == "running":
                # Fence the old attempt and retain its last committed checkpoint.
                person.lease += 1
                person.state = "reconcile" if person.submitted else "ready"

    def announce(self, meeting, message_id, text):
        key = (meeting, message_id)
        if key in self.bulletins:
            if self.bulletins[key][0] != text:
                raise ValueError("Conflicting bulletin")
            return
        if meeting != self.meeting or meeting is None or self.stopped:
            raise ValueError("No matching live meeting")
        self.bulletins[key] = (text, self.audience & self.eligible())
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
        self.audience.clear()
        self.dispatch()


class AllHandsTests(unittest.TestCase):
    def test_adjournment_releases_only_available_slots(self):
        office = Office(64, max_active=3)
        office.begin("A")
        for person in office.staff:
            person.state = "ready"
        office.end("A")
        office.dispatch()
        self.assertEqual(len(office.model_calls), 3)
        self.assertEqual(sum(p.state == "ready" for p in office.staff), 61)
        office.staff[0].state = "idle"
        office.dispatch()
        self.assertEqual([call[0] for call in office.model_calls], [0, 1, 2, 3])

    def test_new_hires_cannot_read_past_or_in_progress_meetings(self):
        office = Office()
        office.begin("A")
        during = office.hire()
        office.announce("A", 1, "Original audience only")
        office.end("A")
        after = office.hire()
        during.state = after.state = "ready"
        office.dispatch()
        self.assertEqual(office.staff[0].context, [("A", 1)])
        self.assertEqual([call[2] for call in office.model_calls], [(), ()])

    def test_permissions_checked_at_start_publication_and_use(self):
        office = Office(3)
        original, late_grant, pending = office.staff
        late_grant.can_listen = False
        pending.online = False
        office.begin("A")
        late_grant.can_listen = True
        pending.can_listen = False
        office.announce("A", 1, "Restricted")
        self.assertEqual(original.context, [("A", 1)])
        original.can_listen = False
        pending.can_listen = pending.online = True
        for person in office.staff:
            person.state = "ready"
        office.end("A")
        self.assertEqual([call[2] for call in office.model_calls], [(), (), ()])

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
