# Extracts one recorded run from a copy of the harness ledger: every event in ledger order, the stored
# bytes of each artifact, and the final task graph.
#   python3 scripts/harness-stage/extract.py <ledger copy .sqlite3> <scope prefix> <out.json>
import sqlite3, json, sys, base64, gzip, io, tarfile
DB, PREFIX, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
c = sqlite3.connect(DB)
sid = c.execute("select scope_id from harness_ledger_heads where scope_id like ?", (PREFIX + '%',)).fetchone()[0]
payload = {dg: data for dg, data in c.execute('select digest, data from harness_payloads where scope_id=?', (sid,))}
def blob(locator):
    b = payload.get(locator)
    if b is None: return None
    try: return json.loads(b)
    except Exception: return b.decode('utf-8', 'replace')
events, prev = [], {}
for lv, kind, rid, rver, data in c.execute("select ledger_version, kind, record_id, record_version, data from harness_events where scope_id=? order by ledger_version", (sid,)):
    d = json.loads(data) if data else {}
    if kind == 'task_graph':
        cmds = d.get('commands') or {}
        new = [k for k in cmds if k not in (prev.get('commands') or {})]
        tasks = {t: v.get('status') for t, v in (d.get('tasks') or {}).items()}
        for k in new or [None]:
            cmd = cmds.get(k) or {}
            events.append({'lv': lv, 'kind': kind, 'version': rver, 'command': k, 'request': cmd.get('request'), 'response': cmd.get('response'), 'tasks': tasks})
        if not new: events[-1]['action'] = 'create'
        prev = d
    else:
        loc = ((d.get('payload') or {}).get('locator')) if isinstance(d, dict) else None
        events.append({'lv': lv, 'kind': kind, 'record': rid, 'meta': d, 'bytes': blob(loc) if loc else None})
final = json.loads(c.execute("select data from harness_records where scope_id=? and kind='task_graph'", (sid,)).fetchone()[0])
json.dump({'scope': sid, 'events': events, 'final': final}, open(OUT, 'w'))
print('events', len(events), '->', OUT)
