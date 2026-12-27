"""Run with Python 3.10+. Synthetic, serialized events for one employee.

The runner's clock, costs, failure classifications and eligibility are inputs.
No network access, provider SDKs or billable work. A logged call is a simulated
admission. Each cost is a conservative reservation in cents until reconciled.
"""

from dataclasses import dataclass, field, replace
from fractions import Fraction
import unittest


@dataclass(frozen=True)
class Route:
    name: str
    pool: str
    level: int
    effort: int
    cost: int
    tools: bool = True


PRIMARY = Route("primary", "pool-a", 3, 3, 40)
ALIAS = Route("same account", "pool-a", 3, 3, 40)
BACKUP = Route("approved alternative", "pool-b", 3, 3, 35)
SMALL = Route("routine", "pool-c", 1, 1, 5)


@dataclass
class Work:
    key: str
    routes: tuple
    minimum: int = 1
    checkpoint: str = "start"
    waiting_for: str | None = None
    uncertain_effect: bool = False
    ceiling: Route = field(init=False)
    tried: set = field(default_factory=set)
    attempts: int = 0

    def __post_init__(self):
        self.ceiling = self.routes[0]  # User-selected default for this step

    def eligible(self, route):
        cap = self.ceiling
        return (route in self.routes and route.tools
                and self.minimum <= route.level <= cap.level
                and route.effort <= cap.effort and route.cost <= cap.cost)

    def downgrade(self, route):
        cap = self.ceiling
        if not self.eligible(route) or (route.level == cap.level and route.effort == cap.effort):
            raise ValueError("Outside the approved downgrade range")
        self.ceiling = route


class Allowance:
    """USD 20 ordinary, USD 4 protected. Only ordinary work is modeled."""

    def __init__(self):
        self.remaining = 2000
        self.burst = Fraction(100)
        self.at = 0

    def reserve(self, cents, now):
        if now < self.at or cents < 0:
            raise ValueError("Invalid time or cost")
        self.burst = min(100, self.burst + Fraction(250 * (now - self.at), 3600))
        self.at = now
        if cents > min(self.remaining, self.burst):
            return False
        self.remaining -= cents
        self.burst -= cents
        return True


class Runner:
    def __init__(self, *work):
        if len({job.key for job in work}) != len(work):
            raise ValueError("Duplicate work key")
        self.queue = work  # Already ordered by urgency and objective
        self.exhausted = set()
        self.cooldown = {}
        self.answers = set()
        self.allowance = Allowance()
        self.calls = []
        self.active = None
        self.policy_block = False

    def dispatch(self, now=0):
        if self.active or self.policy_block:
            return
        for job in self.queue:
            if job.uncertain_effect or (job.waiting_for and job.waiting_for not in self.answers):
                continue
            for route in job.routes:
                if not job.eligible(route) or route.pool in self.exhausted:
                    continue
                if route in job.tried or job.attempts >= 3:
                    continue
                if now < self.cooldown.get(route.pool, 0):
                    continue
                if not self.allowance.reserve(route.cost, now):
                    break  # A local budget limit is never a reason to switch
                # Every admission, including fallback, bounds retries of this step.
                job.ceiling = route
                job.attempts += 1
                self.calls.append((job.key, route.name, job.checkpoint))
                self.active = (len(self.calls), job, route)
                return

    def save(self, attempt, checkpoint):
        if not self.active or self.active[0] != attempt:
            raise ValueError("Stale attempt")
        self.active[1].checkpoint = checkpoint

    def deplete(self, attempt):
        if not self.active or self.active[0] != attempt:
            raise ValueError("Stale attempt")
        _, job, route = self.active
        self.exhausted.add(route.pool)
        job.tried.add(route)
        self.active = None

    def refill(self, pool):
        # A verified provider event starts a new availability window.
        self.exhausted.discard(pool)
        for job in self.queue:
            for route in job.routes:
                if route.pool == pool:
                    job.tried.discard(route)

    def finish(self, attempt):
        if not self.active or self.active[0] != attempt:
            return False  # Late or duplicate completion
        _, current, _ = self.active
        self.queue = tuple(w for w in self.queue if w is not current)
        self.active = None
        return True


class DispatchTests(unittest.TestCase):
    def test_duplicate_work_key_rejected_before_admission(self):
        with self.assertRaisesRegex(ValueError, "Duplicate work key"):
            Runner(Work("deck", (PRIMARY,)), Work("deck", (BACKUP,)))

    def test_late_and_duplicate_completion_cannot_finish_other_attempts(self):
        job = Work("deck", (PRIMARY, BACKUP))
        runner = Runner(job)
        runner.dispatch()
        runner.deplete(1)
        runner.dispatch()
        self.assertFalse(runner.finish(1))
        self.assertEqual(runner.active, (2, job, BACKUP))
        self.assertEqual(runner.queue, (job,))
        self.assertTrue(runner.finish(2))
        self.assertFalse(runner.finish(2))
        self.assertFalse(runner.queue)

    def test_fallback_prevents_cost_or_capability_increase_after_refill(self):
        for alternative in (BACKUP, SMALL, replace(SMALL, cost=PRIMARY.cost)):
            with self.subTest(alternative=alternative):
                runner = Runner(Work("deck", (PRIMARY, alternative)))
                for attempt in (1, 2):
                    runner.dispatch()
                    runner.deplete(attempt)
                runner.refill(PRIMARY.pool)
                runner.dispatch(400)  # Enough burst capacity for either route
                self.assertEqual(len(runner.calls), 2)
                runner.refill(alternative.pool)
                runner.dispatch(400)
                self.assertEqual(runner.active[2], alternative)

    def test_effort_only_downgrade_keeps_same_model(self):
        lower = replace(PRIMARY, effort=1)
        job = Work("draft", (PRIMARY, lower))
        job.downgrade(lower)
        runner = Runner(job)
        runner.dispatch()
        self.assertEqual(runner.active[2], lower)
        with self.assertRaises(ValueError):
            job.downgrade(PRIMARY)

    def test_pool_exhaustion_resumes_same_step_and_fences_late_result(self):
        runner = Runner(Work("deck", (PRIMARY, ALIAS, BACKUP)))
        runner.dispatch()
        runner.save(1, "slide 5")
        runner.deplete(1)
        runner.dispatch()
        self.assertEqual(runner.calls, [("deck", "primary", "start"),
                                        ("deck", "approved alternative", "slide 5")])
        with self.assertRaises(ValueError):
            runner.save(1, "late result")
        self.assertEqual(runner.allowance.remaining, 1925)
        runner.refill("pool-a")
        runner.dispatch()
        self.assertEqual(len(runner.calls), 2)

    def test_unknown_send_blocks_replay_but_other_work_runs(self):
        job = Work("send", (PRIMARY, BACKUP))
        runner = Runner(job, Work("sort", (SMALL,)))
        runner.dispatch()
        job.uncertain_effect = True
        runner.deplete(1)
        runner.dispatch()
        self.assertEqual(runner.calls[-1][:2], ("sort", "routine"))
        runner.finish(2)
        runner.dispatch()
        self.assertEqual(len(runner.calls), 2)

    def test_all_credits_gone_then_one_verified_refill(self):
        runner = Runner(Work("deck", (PRIMARY, BACKUP)))
        for attempt in (1, 2):
            runner.dispatch()
            runner.deplete(attempt)
        for _ in range(100):
            runner.dispatch()
        self.assertEqual(len(runner.calls), 2)
        runner.refill("pool-b")
        # Only 25 cents of burst allowance remain. Refill does not
        # bypass pacing. The additional 10 cents take 144 seconds.
        runner.dispatch(143)
        self.assertEqual(len(runner.calls), 2)
        runner.dispatch(144)
        runner.dispatch(144)
        self.assertEqual(len(runner.calls), 3)
        runner.deplete(3)
        runner.refill("pool-b")
        runner.dispatch(3600)
        self.assertEqual(len(runner.calls), 3)

    def test_no_upgrade_or_loss_of_capability(self):
        more_effort = Route("bad effort", "pool-d", 2, 4, 10)
        no_tools = Route("text only", "pool-e", 2, 2, 10, False)
        job = Work("report", (PRIMARY, SMALL, more_effort, no_tools), minimum=2)
        for route in (SMALL, more_effort, no_tools, BACKUP):
            with self.assertRaises(ValueError):
                job.downgrade(route)
        runner = Runner(job)
        runner.exhausted.add(PRIMARY.pool)
        runner.dispatch()
        self.assertFalse(runner.calls)

    def test_voluntary_downgrade_cannot_bounce_back(self):
        job = Work("draft", (PRIMARY, BACKUP, SMALL))
        job.downgrade(SMALL)
        runner = Runner(job)
        runner.dispatch()
        runner.deplete(1)
        runner.dispatch()
        self.assertEqual(runner.calls, [("draft", "routine", "start")])
        with self.assertRaises(ValueError):
            job.downgrade(PRIMARY)

    def test_wait_runs_other_work_then_sleeps_and_wakes_once(self):
        job = Work("review", (PRIMARY,), waiting_for="comparison:v2")
        runner = Runner(job, Work("triage", (SMALL,)))
        runner.dispatch()
        self.assertEqual(runner.calls[0][:2], ("triage", "routine"))
        runner.finish(1)
        runner.answers.add("comparison:v1")
        for _ in range(100):
            runner.dispatch()
        self.assertEqual(len(runner.calls), 1)
        for _ in range(2):
            runner.answers.add("comparison:v2")
            runner.dispatch()
        self.assertEqual(len(runner.calls), 2)
        self.assertEqual(runner.calls[-1][0], "review")

    def test_throttle_respects_shared_reset(self):
        runner = Runner(Work("check", (PRIMARY, ALIAS)))
        runner.cooldown["pool-a"] = 30
        runner.dispatch(29)
        self.assertFalse(runner.calls)
        runner.dispatch(30)
        self.assertEqual(len(runner.calls), 1)

    def test_policy_cap_cannot_trigger_paid_fallback(self):
        runner = Runner(Work("check", (PRIMARY, SMALL)))
        runner.allowance.remaining = 10
        runner.dispatch()
        self.assertFalse(runner.calls)
        runner.policy_block = True
        runner.allowance.remaining = 100
        runner.dispatch()
        self.assertFalse(runner.calls)

    def test_burst_does_not_drain_the_day(self):
        budget = Allowance()
        self.assertEqual(sum(budget.reserve(40, 0) for _ in range(10)), 2)
        self.assertFalse(budget.reserve(40, 287))
        self.assertTrue(budget.reserve(40, 288))
        self.assertEqual(budget.remaining, 1880)


if __name__ == "__main__":
    unittest.main(verbosity=2)
