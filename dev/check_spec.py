"""Check the design record and run its offline examples. Python 3.10+."""

import csv
import io
import json
from pathlib import Path
import re
import sys
import unittest
from xml.etree import ElementTree

DEV = Path(__file__).resolve().parent
EXAMPLES = DEV / "examples"


def require(condition, explanation):
    if not condition:
        raise ValueError(explanation)


def text(name):
    return (DEV / name).read_text(encoding="utf-8")


def check_matrix():
    """Validate historical baseline 1.3 requirements and release-gate coverage."""
    requirements = re.findall(r"^\| (AO-\d+) \| [^|]+ \| ([T0-9, ]+) \|$",
                              text("archive/requirements-1.3.md"), re.M)
    cases = re.findall(r"^\| (T\d+) · [^|]+ \| [^|]+ \| [^|]+ \|$",
                       text("archive/acceptance-1.3.md"), re.M)
    gates = re.findall(r"^\| (M\d+) \| [^|]+ \| ([T0-9, ]+) \|$",
                       text("archive/roadmap-1.3.md"), re.M)
    for prefix, rows, count in (("AO-", requirements, 43), ("M", gates, 7)):
        width = 2 if prefix == "AO-" else 1
        expected = [f"{prefix}{i:0{width}d}" for i in range(1, count + 1)]
        require([key for key, _ in rows] == expected, f"Missing or reordered {prefix} rows")
    require(cases == [f"T{i:02}" for i in range(1, 67)], "Missing or reordered test cases")
    for table, rows in (("Requirements", requirements), ("Roadmap", gates)):
        refs = [item for _, cell in rows for item in cell.split(", ")]
        mismatch = set(refs) ^ set(cases)
        require(not mismatch, f"{table} has unmatched test IDs: {sorted(mismatch)}")
        if table == "Roadmap":
            duplicates = {item for item in refs if refs.count(item) > 1}
            require(not duplicates, f"Multiple gates for {duplicates}")
    print(f"Archived baseline 1.3: {len(requirements)} requirements, {len(cases)} acceptance cases, {len(gates)} gates")


def check_links_and_plans():
    for page in [DEV.parent / "README.md", *DEV.rglob("*.md")]:
        content = page.read_text(encoding="utf-8")
        require(content.count("```") % 2 == 0, f"Open code block in {page.name}")
        for ref in re.findall(r"\]\(([^)]+)\)", content):
            target = ref.split("#")[0]
            if target and "://" not in target:
                require((page.parent / target).is_file(), f"{page.name}: missing {target}")

    plans = ElementTree.parse(DEV / "figures/choose-size.svg").findall(".//*[@data-plan]")
    require([p.get("data-plan") for p in plans] == ["16", "32", "64"], "Size picker")
    full = ElementTree.parse(DEV / "figures/office-plan.svg").getroot()
    for plan in [*plans, full]:
        size = int(plan.get("data-plan", 64))
        stations = [node.get("data-seat") for node in plan.iter() if "data-seat" in node.attrib]
        expected = {f"O{i:02}" for i in range(1, size // 4)} | {"R01"}
        expected.update(f"C{i:02}" for i in range(1, 3 * size // 4 + 1))
        require(len(stations) == size and set(stations) == expected, f"{size} stations")
        rooms = [node.get("data-room") for node in plan.iter() if "data-room" in node.attrib]
        require(sorted(rooms) == ["Conference N", "Conference S"], f"{size} conference rooms")
        services = [(node.get("data-service"), node.get("data-wall", ""))
                    for node in plan.iter() if "data-service" in node.attrib]
        require(sorted(services) == [("Server Rack", "west"), ("Supplies", "east")],
                f"{size} dedicated service rooms")
    for fixture in ("break-room", "file-room", "outbox", "library", "principles"):
        require(len(full.findall(f".//*[@id='{fixture}']")) == 1, f"South wing: {fixture}")
    print("Local Markdown links, office sizes, station IDs, conference rooms and services checked")


def check_stock():
    data = json.loads(text("examples/stock-check.json"))
    company, employee, work, action = (data[key] for key in ("company", "employee", "work", "proposal"))
    require(company["mode"] == "example" and not company["realCredentials"]
            and not company["externalNetwork"], "Example must stay offline")
    require((company["positions"], employee["station"], employee["desk"]) == (64, "C16", "B4"),
            "Northstar station")
    views = data["selectionByView"]
    require(set(views) == {"Office", "Floor", "Logic"}, "Missing view")
    for name, state in views.items():
        locator = "node" if name == "Logic" else "desk"
        require(state[locator] == employee[locator] and state["employee"] == employee["id"]
                and state["action"] == action["id"] and state["work"] == work["id"], name)

    inputs = work["inputs"]
    key = "/".join((company["id"], company["mode"], company["store"], inputs["location"], inputs["sku"]))
    require(action["businessKey"] == key, "Obligation changed with the observation")
    evidence, = csv.DictReader(io.StringIO(work["evidence"]["content"]))
    for column, field in (("target", "target"), ("available", "available"),
                          ("distinct_outstanding", "distinctOutstanding")):
        require(int(evidence[column]) == inputs[field], f"Stale stock.csv {column}")
    for sample, expected in ((inputs, 4), (data["nextCheck"], 0)):
        gap = max(0, sample["target"] - sample["available"] - sample["distinctOutstanding"])
        require(gap == expected, "Outstanding order counted incorrectly")
    require(int(evidence["shortfall"]) == action["quantity"] == 4, "Replenishment quantity")
    total = action["quantity"] * action["unitPriceMinor"]
    total += sum(action[k] for k in ("taxMinor", "feesMinor", "shippingMinor"))
    require(total == action["totalMinor"] == 4800, "Quote amount")
    trace = data["expectedTrace"]
    require([event["dispatches"] for event in trace] == [0, 0, 1, 1, 1, 1], "Duplicate order")
    for event, phase in zip(trace, (None, "reserved", "reserved", "reserved", "committed", "settled")):
        for column in ("reserved", "committed", "settled"):
            require(event[column] == (total if column == phase else 0), event["event"])
        require(event["remaining"] == company["dailyCapMinor"] - (total if phase else 0), "Exposure")
    print("Offline fixture, three selections, stock evidence and order trace checked")


if __name__ == "__main__":
    check_matrix()
    check_links_and_plans()
    check_stock()
    suite = unittest.defaultTestLoader.discover(str(EXAMPLES), pattern="*.py")
    require(suite.countTestCases() > 0, "No reference tests found")
    sys.exit(0 if unittest.TextTestRunner().run(suite).wasSuccessful() else 1)
