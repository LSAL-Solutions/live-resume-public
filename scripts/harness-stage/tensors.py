# The recorded run as the kernel's numerical team view, at every version of its task graph: the harness's own
# team_tensor_view (agent_harness/adapters/team_tensors.py) run on each recorded snapshot, so the page shows the
# exact tables a native supervisor would read, and the two-integer actions each one admits.
#
#   PYTHONPATH=<agent-harness>/src <agent-harness venv python> scripts/harness-stage/tensors.py \
#       <copy of var/tuning.sqlite3> 4d787908a1 <out.json>
#
# Work from a copy of the ledger (sqlite3 .backup); never open the live file. Only published fields are written:
# no scope, run, graph or attempt IDs.
import json, sqlite3, sys, tempfile
from pathlib import Path
from types import SimpleNamespace

from agent_harness.adapters.team_tensors import team_tensor_view
from agent_harness.backends.catalog import ArtifactCatalog
from agent_harness.backends.resident import ResidentBodyBackend
from agent_harness.backends.sqlite import SQLiteBackend
from agent_harness.contracts import Scope
from agent_harness.contracts.team_control import ACTIONS, FEATURES, STATES, WAIT_KINDS
from agent_harness.kernel.definitions import DefinitionCatalog
from agent_harness.kernel.supervisor import SupervisorService
from agent_harness.kernel.tasks import TaskService

DB, PREFIX, OUT = sys.argv[1], sys.argv[2], sys.argv[3]

# A real supervisor over an empty scratch store: its readiness and completion predicates read only the snapshot.
scratch = SQLiteBackend(Path(tempfile.mkdtemp()) / "scratch.sqlite3")
scratch.setup()
kernel = SupervisorService(TaskService(scratch, ArtifactCatalog(scratch, {scratch.backend_id: scratch})),
                           DefinitionCatalog(scratch, Scope("replay", "replay", "replay")), ResidentBodyBackend())


class Recorded:
    """The supervisor's view of one recorded snapshot: the lease check reads the recorded supervisor state."""
    def __init__(self, record):
        self.tasks = SimpleNamespace(snapshot=lambda graph: record)

    def check(self, lease, data=None, **_):
        return data["supervisor"]

    is_dispatchable = staticmethod(kernel.is_dispatchable)
    is_complete = staticmethod(kernel.is_complete)


c = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
sid = c.execute("select scope_id from harness_ledger_heads where scope_id like ?", (PREFIX + "%",)).fetchone()[0]
frames, static, last = [], None, None
for lv, version, data in c.execute(
        "select ledger_version, record_version, data from harness_events where scope_id=? and kind='task_graph' order by ledger_version", (sid,)):
    data = json.loads(data)
    sup = data.get("supervisor") or {}
    if "definition" not in sup or "epoch" not in sup:
        continue  # no controller bound yet: there is no team view to read
    view = team_tensor_view(Recorded(SimpleNamespace(data=data, version=version)), SimpleNamespace(graph=None, epoch=sup["epoch"]))
    shape = {"task_ids": list(view.task_ids), "agents": [list(a) for a in view.agent_refs], "tools": list(view.tool_ids),
             "dependencies": [list(r) for r in view.dependencies], "tool_mask": [list(r) for r in view.tool_mask]}
    if static is None:
        static = shape
    elif shape != static:
        raise SystemExit(f"the team's shape changed at v{lv}; this page draws one shape per run")
    frame = {"features": [list(r) for r in view.features], "dispatchable": list(view.dispatchable), "complete": view.complete,
             "epoch": view.controller_epoch}
    if frame != last:
        frames.append({"lv": lv, "version": version, **frame})
        last = frame

json.dump({"features": list(FEATURES), "states": STATES, "waits": WAIT_KINDS, "actions": ACTIONS, **static, "frames": frames},
          open(OUT, "w"), indent=1)
print(len(frames), "views ->", OUT)
