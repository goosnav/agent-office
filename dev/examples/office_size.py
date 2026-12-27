"""Seat allocation example for the creation wizard. Run with Python 3.10+.

One human CEO is included. Occupied maps employee IDs to stable station IDs.
This models one serialized allocation transaction, without any rendering.
"""

import unittest


def stations(size):
    if type(size) is not int or size not in (16, 32, 64):
        raise ValueError("Choose 16, 32 or 64")
    return {
        "leadership": [f"O{i:02}" for i in range(1, size // 4)],
        "general": [f"C{i:02}" for i in range(1, 3 * size // 4 + 1)],
        "reception": ["R01"],
    }


def allocate(size, requests, occupied=None):
    """Return a new seating map. The caller commits only a complete result."""
    plan = stations(size)
    seat_class = {seat: kind for kind, seats in plan.items() for seat in seats}
    result = dict(occupied or {})
    used = set(result.values())
    if len(result) != len(used) or not used <= seat_class.keys():
        raise ValueError("Invalid existing seating")
    for employee, kind in requests:
        if employee in result or kind not in plan:
            raise ValueError("Duplicate employee or unknown station class")
        choices = plan[kind]
        if kind == "leadership":
            choices = choices + plan["general"]
        seat = next((s for s in choices if s not in used), None)
        if seat is None:
            raise ValueError("Needs space")
        result[employee] = seat
        used.add(seat)
    return result


class SetupTests(unittest.TestCase):
    def test_explicit_choice(self):
        for value in (None, 0, 15, 24, 65, 128, True, 16.0):
            with self.subTest(value=value), self.assertRaises(ValueError):
                stations(value)

    def test_each_plan_includes_the_human(self):
        for size, counts in ((16, (3, 12, 1)), (32, (7, 24, 1)), (64, (15, 48, 1))):
            with self.subTest(size=size):
                plan = stations(size)
                self.assertEqual(tuple(map(len, plan.values())), counts)
                initial = allocate(size, [("Alex", "leadership")])
                self.assertEqual(initial, {"Alex": "O01"})
                self.assertEqual(size - len(initial), size - 1)
                staff = [(seat, kind) for kind, seats in plan.items()
                         for seat in seats if seat != "O01"]
                filled = allocate(size, staff, initial)
                self.assertEqual(len(set(filled.values())), size)
                with self.assertRaisesRegex(ValueError, "Needs space"):
                    allocate(size, [("extra", "general")], filled)

    def test_reserved_seats_and_rollback(self):
        initial = allocate(16, [("Alex", "leadership")])
        too_many = [(str(i), "general") for i in range(13)]
        with self.assertRaisesRegex(ValueError, "Needs space"):
            allocate(16, too_many, initial)
        self.assertEqual(initial, {"Alex": "O01"})

    def test_resize_preserves_identity_or_refuses(self):
        staff = [("Alex", "leadership")] + [(str(i), "general") for i in range(18)]
        current = allocate(32, staff)
        self.assertEqual(set(allocate(64, staff)), set(current))
        with self.assertRaisesRegex(ValueError, "Needs space"):
            allocate(16, staff)
        self.assertEqual(current, allocate(32, staff))


if __name__ == "__main__":
    unittest.main(verbosity=2)
