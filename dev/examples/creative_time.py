"""Meter one company day of optional creative inference. Python 3.10+.

The runner supplies eligible opportunities and enforces real timeouts. Each
successful admission represents a model call. Synthetic prices are one micro-
dollar per input token and two per output token. No real provider is contacted.
The general budget here excludes funds already protected for business work.
"""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
import json
from threading import RLock
import unittest


@dataclass
class Day:
    enabled: bool = False
    company_tokens: int = 1500
    general_micros: int = 5000
    personal: dict = field(default_factory=dict)
    busy: list = field(default_factory=list)
    paused: bool = False
    orders: dict = field(default_factory=dict)
    overrun: bool = False

    def __post_init__(self):
        self.lock = RLock()

    def remaining(self, employee):
        with self.lock:
            tokens, seconds = self.personal.get(employee, (1000, 300))
            pool, money = self.company_tokens, self.general_micros
            for order in self.orders.values():
                person, maximum, duration = order["request"]
                if order["usage"] is None:  # Hold the full amount until confirmed.
                    count, elapsed, cost = maximum, duration, 2 * maximum
                else:
                    incoming, outgoing, elapsed = order["usage"]
                    count, cost = incoming + outgoing, incoming + 2 * outgoing
                pool -= count
                money -= cost
                if employee == person:
                    tokens -= count
                    seconds -= elapsed
            return tokens, seconds, pool, money

    def admit(self, key, employee, tokens=600, seconds=60):
        """True exactly once per admitted opportunity. No calls for scenery."""
        with self.lock:
            request = [employee, tokens, seconds]
            if key in self.orders:
                if self.orders[key]["request"] != request:
                    raise ValueError("Conflicting request ID")
                return False
            if any(type(n) is not int or n <= 0 for n in (tokens, seconds)):
                raise ValueError("Require positive bounds")
            if not self.enabled or self.paused or self.overrun or employee in self.busy:
                return False
            if any(o["request"][0] == employee and o["usage"] is None
                   for o in self.orders.values()):
                return False
            left, time, pool, money = self.remaining(employee)
            if tokens > min(left, pool) or seconds > time or 2 * tokens > money:
                return False
            self.orders[key] = dict(request=request, usage=None, cancelled=False)
            return True

    def preempt(self, *, enabled=None, paused=None, busy=None):
        """Fence any interrupted creative result. Keep its usage reservation."""
        with self.lock:
            if enabled is not None:
                self.enabled = enabled
            if paused is not None:
                self.paused = paused
            if busy is not None:
                self.busy = list(busy)
            for order in self.orders.values():
                if order["usage"] is None and (
                        not self.enabled or self.paused or order["request"][0] in self.busy):
                    order["cancelled"] = True

    def settle(self, key, incoming, outgoing, elapsed):
        """Only a new, uninterrupted, within-bounds result is eligible to publish."""
        with self.lock:
            order = self.orders[key]
            receipt = [incoming, outgoing, elapsed]
            if any(type(n) is not int or n < 0 for n in receipt):
                raise ValueError("Invalid usage")
            if order["usage"] is not None:
                if order["usage"] != receipt:
                    raise ValueError("Conflicting meter receipt")
                return False
            order["usage"] = receipt
            _, maximum, seconds = order["request"]
            if incoming + outgoing > maximum or elapsed > seconds:
                self.overrun = True  # Preserve actual charge and stop new admissions.
            return not (order["cancelled"] or self.overrun)

    def restart(self):
        with self.lock:
            restored = Day(**json.loads(json.dumps(asdict(self))))
            for order in restored.orders.values():
                if order["usage"] is None:
                    order["cancelled"] = True
            return restored


class CreativeTimeTests(unittest.TestCase):
    def test_toggle_and_actual_usage(self):
        day = Day()
        self.assertFalse(day.admit("poem", "Marco"))
        self.assertFalse(day.orders)
        day.preempt(enabled=True)
        self.assertTrue(day.admit("poem", "Marco"))
        self.assertEqual(day.remaining("Marco"), (400, 240, 900, 3800))
        self.assertTrue(day.settle("poem", 180, 300, 45))
        self.assertEqual(day.remaining("Marco"), (520, 255, 1020, 4220))
        self.assertFalse(day.admit("poem", "Marco"))
        self.assertFalse(day.settle("poem", 180, 300, 45))
        with self.assertRaises(ValueError):
            day.settle("poem", 180, 290, 45)
        self.assertEqual(day.remaining("Marco"), (520, 255, 1020, 4220))

    def test_personal_and_general_limits(self):
        day = Day(enabled=True, personal={"Marco": (500, 30)}, general_micros=1150)
        self.assertFalse(day.admit("a", "Marco", 501, 1))
        self.assertFalse(day.admit("b", "Marco", 1, 31))
        self.assertFalse(day.admit("c", "Miles"))  # Worst-case cost exceeds headroom.
        self.assertTrue(day.admit("d", "Marco", 500, 30))
        day.settle("d", 250, 250, 30)
        self.assertFalse(day.admit("e", "Marco", 1, 1))

    def test_simultaneous_requests_cannot_overbook_pool(self):
        day = Day(enabled=True)
        with ThreadPoolExecutor(3) as workers:
            results = list(workers.map(lambda name: day.admit(name, name),
                                       ("Marco", "Miles", "Julian")))
        self.assertEqual(sum(results), 2)
        self.assertEqual(day.remaining("Marco")[2], 300)

    def test_stop_or_priority_interrupts_without_free_usage(self):
        for change in (dict(enabled=False), dict(paused=True), dict(busy=["Marco"])):
            with self.subTest(change=change):
                day = Day(enabled=True)
                self.assertTrue(day.admit("art", "Marco"))
                day.preempt(**change)
                self.assertEqual(day.remaining("Marco")[0], 400)
                self.assertFalse(day.settle("art", 100, 50, 8))
                self.assertEqual(day.remaining("Marco"), (850, 292, 1350, 4800))
                self.assertFalse(day.admit("again", "Marco"))

    def test_restart_preserves_unknown_charge_without_resending(self):
        day = Day(enabled=True)
        day.admit("draft", "Miles")
        restored = day.restart()
        self.assertFalse(restored.admit("draft", "Miles"))
        self.assertFalse(restored.admit("new", "Miles", 200, 30))
        self.assertEqual(restored.remaining("Miles"), (400, 240, 900, 3800))
        self.assertFalse(restored.settle("draft", 100, 100, 20))
        self.assertEqual(restored.remaining("Miles"), (800, 280, 1300, 4700))

    def test_unexpected_overrun_is_counted_and_stops_creative_work(self):
        day = Day(enabled=True)
        day.admit("draft", "Miles")
        self.assertFalse(day.settle("draft", 300, 310, 61))
        self.assertEqual(day.remaining("Miles"), (390, 239, 890, 4080))
        self.assertFalse(day.admit("new", "Julian"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
