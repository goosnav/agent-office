"""Crash tests for one authorized Northstar order. Run with Python 3.10+.

One local writer, fixed valid decision and quote, integer USD cents. A separate
append-only supplier journal accepts every send, including duplicates. No
network, credentials, live billing, lease election or power-loss simulation.
"""

from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest


CAP = 7500
NEED = "C-01/example/sample-store/West/CARTON-1"
ORDER = ("A-9", NEED, "Sample Packaging", 4, "USD", 4800)
CRASH = 73


def reserve(db, order, decision):
    # Assume authorization was checked. One row is either a hold or a commitment.
    with db:
        return db.execute("""
            INSERT INTO orders
            SELECT ?, ?, ?, ?, ?, ?, ?, 'Reserved', NULL
            WHERE ? <= ? - (SELECT coalesce(sum(amount), 0) FROM orders)
            ON CONFLICT DO NOTHING
        """, (*order, decision, order[-1], CAP)).rowcount


def verify(db, receipt):
    with db:
        return db.execute("""
            UPDATE orders SET phase='Verified', receipt=?
            WHERE action=? AND need=? AND supplier=? AND quantity=?
              AND currency=? AND amount=? AND phase IN ('Submitted', 'Unknown')
        """, receipt).rowcount


def submit(db, journal, cut=None):
    # Only the writer that committed the transition may cross the boundary.
    with db:
        changed = db.execute("""
            UPDATE orders SET phase='Submitted'
            WHERE action='A-9' AND decision='D-9' AND phase='Reserved'
        """).rowcount
    if not changed:
        return
    if cut == "submitted":
        os._exit(CRASH)

    receipt = ("sample.supplier/PO-90", *ORDER)
    with journal.open("a", encoding="utf-8") as supplier:
        supplier.write(json.dumps(receipt) + "\n")
        supplier.flush()
        os.fsync(supplier.fileno())
    if cut == "accepted":
        os._exit(CRASH)
    verify(db, receipt)
    if cut == "verified":
        os._exit(CRASH)


def recover(db, journal, *, older_backup=False):
    # A live writer can resume a provably unsent, still-authorized reservation.
    # A restored snapshot cannot establish what happened after its capture.
    with db:
        db.execute("""
            UPDATE orders SET phase='Unknown'
            WHERE phase='Submitted' OR (phase='Reserved' AND ?)
        """, (older_backup,))
    submit(db, journal)


def crash_child(cut):
    if cut not in {"reserved", "submitted", "accepted", "verified"} or any(Path.cwd().iterdir()):
        raise ValueError("Crash child requires a known cut and an empty test directory")
    db = sqlite3.connect("office.db")
    db.execute("""
        CREATE TABLE orders(action TEXT PRIMARY KEY, need TEXT UNIQUE,
          supplier TEXT, quantity INTEGER, currency TEXT, amount INTEGER,
          decision TEXT UNIQUE, phase TEXT, receipt TEXT UNIQUE)
    """)
    reserve(db, ORDER, "D-9")
    if cut == "reserved":
        os._exit(CRASH)
    with closing(sqlite3.connect("snapshot.db")) as backup:
        db.backup(backup)
    submit(db, Path("supplier.jsonl"), cut)
    raise RuntimeError("Crash point was never reached")


class RecoveryTests(unittest.TestCase):
    def crash(self, cut, *, restore=False):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        result = subprocess.run(
            [sys.executable, "-I", "-B", str(Path(__file__).resolve()), "--crash", cut],
            cwd=root, timeout=10,
        )
        self.assertEqual(result.returncode, CRASH)
        self.journal = root / "supplier.jsonl"
        self.db = sqlite3.connect(root / ("snapshot.db" if restore else "office.db"))
        self.addCleanup(self.db.close)

    def check(self, phase, sends):
        rows = self.db.execute("SELECT phase, amount, receipt FROM orders").fetchall()
        ref = "sample.supplier/PO-90" if phase == "Verified" else None
        self.assertEqual(rows, [(phase, 4800, ref)])
        self.assertEqual(CAP - sum(row[1] for row in rows), 2700)
        other = ("A-10", "another need", "Sample Packaging", 1, "USD", 3000)
        self.assertEqual(reserve(self.db, other, "D-10"), 0)
        self.assertEqual(reserve(self.db, ORDER, "D-9"), 0)
        lines = self.journal.read_text(encoding="utf-8").splitlines() if self.journal.exists() else []
        self.assertEqual(len(lines), sends)

    def test_same_writer_resumes_unsent_reservation_once(self):
        self.crash("reserved")
        self.check("Reserved", 0)
        recover(self.db, self.journal)
        recover(self.db, self.journal)
        self.check("Verified", 1)

    def test_crash_before_send_is_still_ambiguous(self):
        self.crash("submitted")
        self.check("Submitted", 0)
        for _ in range(2):
            recover(self.db, self.journal)
            self.check("Unknown", 0)

    def reconcile(self):
        self.check("Unknown", 1)
        receipt = json.loads(self.journal.read_text(encoding="utf-8"))
        self.assertEqual(verify(self.db, [*receipt[:-1], 4900]), 0)
        self.check("Unknown", 1)
        self.assertEqual(verify(self.db, receipt), 1)
        self.assertEqual(verify(self.db, receipt), 0)
        recover(self.db, self.journal)
        self.check("Verified", 1)

    def test_lost_ack_requires_matching_receipt(self):
        self.crash("accepted")
        self.check("Submitted", 1)
        recover(self.db, self.journal)
        self.reconcile()

    def test_restored_reservation_may_already_have_been_sent(self):
        self.crash("accepted", restore=True)
        self.check("Reserved", 1)
        recover(self.db, self.journal, older_backup=True)
        self.reconcile()

    def test_verified_order_survives_restart(self):
        self.crash("verified")
        self.check("Verified", 1)
        recover(self.db, self.journal)
        self.check("Verified", 1)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--crash"]:
        crash_child(sys.argv[2])
    unittest.main(verbosity=2)
