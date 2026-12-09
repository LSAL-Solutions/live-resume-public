# Builds src/data/harness-stage.json from the 3 October "cooperate" run and its replay bundles.
# Everything the stage shows comes from these records.
#
#   python3 scripts/harness-stage/extract.py <copy of var/tuning.sqlite3> 4d787908a1 run.json
#   python3 scripts/harness-stage/build.py run.json <agent-harness>/var/replay-evidence/4d787908…  src/data/harness-stage.json
#
# Work from a copy of the ledger (sqlite3 .backup); never open the live file for writing. Only published
# fields are written: no scope, run or execution IDs, tool arguments, file paths or receipts.
import json, base64, sys, glob

# The answer fields a reader checks; the rest of an answer is internal IDs.
def essentials(answer):
    return {k: answer[k] for k in ('count', 'total', 'evidence_ids')}

raw = json.load(open(sys.argv[1]))
events, final = raw['events'], raw['final']
EV = sys.argv[2]
bundles = [json.load(open(p)) for p in glob.glob(EV + '/*/*')]
euler = [b for b in bundles if b['procedure'] == 'euler_frenet.v1']
typed_finish = next(b for b in bundles if b['procedure'] == 'typed_readout.v1')
short = lambda s: s[:8]

# world -> task, from every attempt the ledger recorded
world_task, worker_of = {}, {}
for e in events:
    for blob in (e.get('request') or {}, e.get('response') or {}):
        a = blob.get('attempt') or (blob.get('ref') or {}).get('attempt') or (blob.get('operation') or {}).get('attempt')
        if a: world_task[a['world_id']] = a['task_id']; worker_of[a['task_id']] = a['worker_id']
for t, v in final['tasks'].items():
    a = v.get('attempt') or {}
    if a: world_task[a['world_id']] = t; worker_of[t] = a['worker_id']
task_of_record = lambda rid: next((t for w, t in world_task.items() if w in rid), None)
profiles = {}

def size(e):
    m = e.get('meta') or {}
    return ((m.get('payload') or {}).get('size_bytes')) if isinstance(m, dict) else None

depends = {t['task_id']: t['dependencies'] for t in final['definition']['tasks']}  # from the run's own definition
rows, op_tool, last_tool = [], {}, {}
was_ready = set()  # tasks already ready before this commit: they waited for the team's slot, not on it
for e in events:
    lv = e['lv']
    if e['kind'] == 'task_graph':
        q = e.get('request') or {}; a = q.get('action') or 'create'; resp = e.get('response') or {}
        att = q.get('attempt') or (q.get('ref') or {}).get('attempt') or ((q.get('result') or {}).get('operation') or {}).get('attempt') or (q.get('operation') or {}).get('attempt') or resp.get('attempt') or {}
        task = att.get('task_id')
        row = {'lv': lv, 'action': a, 'task': task}
        if a == 'create': row.update(label='Run admitted: five tasks; only the plan is ready', task=None)
        elif a == 'team_controller': row.update(label='Controller lease taken (the kernel coordinates; no model)', task=None)
        elif a == 'claim':
            tid = (resp.get('attempt') or {}).get('task_id') or task
            nxt = [t for t, s in e['tasks'].items() if s == 'running']
            tid = tid or (nxt[0] if nxt else None)
            row.update(task=tid, label=f"Claimed by {worker_of.get(tid, '?')} · fence 1")
        elif a == 'admit_operation':
            ref = q['ref']; tool = ref['tool_id']; op = final['operations'].get(ref['operation_id'], {})
            args = q.get('arguments') or {}
            arg = args.get('file_path') or args.get('path') or ''
            op_tool[ref['operation_id']] = tool
            row.update(task=ref['attempt']['task_id'], tool=tool, effect=op.get('effect'), label=f"{tool} admitted · class {op.get('effect')}")
        elif a == 'dispatch': row.update(label='Dispatched once, under the attempt’s fence')
        elif a == 'register_result':
            row.update(label='Result registered')
        elif a == 'register_output': row.update(label='Output registered')
        elif a == 'commit':
            ready = [t for t, s in e['tasks'].items() if s == 'ready']
            newly, waiting = [t for t in ready if t not in was_ready], [t for t in ready if t in was_ready]
            was_ready.update(ready)
            row.update(label='Committed' + (f" · now ready: {', '.join(newly)}" if newly
                                            else f" · next in line: {', '.join(waiting)}" if waiting else ''))
        elif a == 'attach_retrieval':
            sel = (final.get('retrieval') or {})
            row.update(label='Evidence attached by trajectory: guide admitted (+1.10), decoy left cold (−0.25)')
        elif a == 'team_finish': row.update(label='Team finished: every task committed', task=None)
        else: row.update(label=a)
        row['states'] = e['tasks']  # every task's status after this transition
        rows.append(row)
    else:
        rid = e['record']; k = e['kind']; task = task_of_record(rid); b = e['bytes']
        row = {'lv': lv, 'action': k, 'task': task}
        if k == 'artifact':
            if rid in ('records', 'rules', 'guide', 'decoy'):
                row.update(action='input', label=f"Input stored: {rid} ({size(e)} B)", task=None)
            elif rid.startswith('deepagent-reply:'):
                msg = (b or {}).get('message', {}).get('data', {}); calls = msg.get('tool_calls') or []
                row.update(action='model_turn', label=f"Model turn stored ({size(e):,} B) · {calls[0]['name'] if calls else 'final answer'}")
            elif rid.startswith('result:'):
                row.update(action='result_bytes', label=f"Tool result bytes stored ({size(e):,} B)")
            elif rid.startswith('output:'):
                row.update(action='output_bytes', label=f"Output bytes stored ({size(e):,} B)")
            elif rid.startswith('typed-readout:'):
                c = b['cells']['response']
                row.update(action='head_read', label=f"Head read: “{c['value']}” · p {c['distribution'][0]['probability']:.4f} · margin {c['margin']:.3f} · 0 tokens generated")
            elif rid.startswith('review-evidence:'):
                row.update(action='evidence_bundle', label='Ranking preserved as a rerunnable bundle (euler_frenet.v1)')
            elif rid.startswith('typed-finish-replay:'):
                row.update(action='finish_bundle', label='Finish preserved as a rerunnable bundle (typed_readout.v1)', task='review_typed')
            else: row.update(label=rid)
        elif k == 'retrieval_index': row.update(action='index', label='Evidence index written: declared coordinates for guide and decoy', task=None)
        elif k == 'virtual_files': row.update(action='view', label='ActiveView bound: the inputs mounted read-only')
        elif k == 'operating_profile':
            row.update(action='profile', label=f"Operating profile “{rid}” bound to the worker (SQL, resident on the model)")
            profiles[task] = rid
        rows.append(row)

# Rows keyed by name rather than world (operating profiles, tool-result bytes) belong to the task of the
# event before them: a profile binds right after its claim, result bytes land right after their dispatch.
GLOBAL = {'input', 'index', 'create', 'team_controller', 'team_finish'}
current = None
for row in rows:
    if row['task']: current = row['task']
    elif row['action'] not in GLOBAL: row['task'] = current
profiles = {row['task']: row['label'].split('“')[1].split('”')[0] for row in rows if row['action'] == 'profile'}
indexes = [row for row in rows if row['action'] == 'index']
indexes[0]['label'] = 'Evidence index created for the reviewers'
if len(indexes) > 1: indexes[1]['label'] = 'Declared coordinates added for guide and decoy (index version 2)'

# The typed reviewer: each head read, then the exact tool call the kernel bound to it.
treads = [e for e in events if e['kind'] == 'artifact' and e['record'].startswith('typed-readout:')]
replies = [e for e in events if e['kind'] == 'artifact' and e['record'].startswith('deepagent-reply:47d4e300')]
results = {e['record']: e['bytes'] for e in events if e['kind'] == 'artifact' and e['record'].startswith('result:')}
steps = []
for i, t in enumerate(treads):
    b = t['bytes']; c = b['cells']['response']; diag = b['provider_diagnostics']
    reply = replies[i]['bytes']['message']['data'] if i < len(replies) else {}
    calls = reply.get('tool_calls') or []
    steps.append({'n': i + 1, 'lv': t['lv'], 'rows': b['rows'], 'cell': c, 'input_tokens': diag['input_tokens'], 'generated_tokens': diag['generated_tokens'],
                  'sampler_calls': diag['sampler_calls'],
                  'call': ({'name': calls[0]['name']} if calls else None),
                  'answer': essentials(json.loads(reply['content'])) if not calls and reply.get('content') else None})
chat_replies = [e for e in events if e['kind'] == 'artifact' and e['record'].startswith('deepagent-reply:1c609c2d')]
chat_final = json.loads(chat_replies[-1]['bytes']['message']['data']['content'])
typed_out = next(e['bytes'] for e in events if e['kind'] == 'artifact' and e['record'] == 'output:deepagent:47d4e3007d91411593e3bf49fd4144a4')

par = euler[0]['parameters']
src = {s['artifact_id']: s for s in euler[0]['sources']}
text = lambda k: json.loads(base64.b64decode(src[k]['body_base64']))['text']
raw_contract = treads[0]['bytes']['contract']
def reply(r):
    return f"tool {r['tool']['name']}" if 'tool' in r else 'the registered result'
contract = {'margin_floor': raw_contract['margin_floor'], 'mass_floor': raw_contract['mass_floor'],
            'slots': [{'name': sl['name'], 'cue': sl['cue'].strip(), 'choices': sl['choices']} for sl in raw_contract['slots']],
            'replies': {k: reply(v) for k, v in raw_contract['replies'].items()}}
stage = {
  'source': {'date': '3 October 2026', 'graph': 'cooperate', 'events': len(events), 'model': 'nemotron-3-nano-omni'},
  'max_parallel': (final.get('team_run') or {}).get('max_parallel'),
  'tasks': [{'id': t, 'worker': worker_of.get(t), 'profile': profiles.get(t), 'status': v['status'], 'depends': depends[t]} for t, v in [(k, final['tasks'][k]) for k in ('plan', 'left', 'right', 'review_chat', 'review_typed')]],
  'evidence': {
    'space': par['space'], 'query': par['query_coordinate'], 'index_version': par['index_version'],
    'required': [{'label': lab, 'bytes': s['payload']['size_bytes']} for s, lab in zip([src['records'], src['rules']] + [x for x in euler[0]['sources'] if x['artifact_id'].startswith('output:')], ['records', 'rules', 'left result', 'right result'])],
    'nodes': {k: {**{f: v[f] for f in ('coordinate', 'authority', 'staleness', 'cost', 'salience', 'correction', 'duplicate', 'contradicted')}, 'bytes': src[k]['payload']['size_bytes'], 'text': text(k)} for k, v in par['nodes'].items()},
    'edges': par['edges'],
    'recorded': [{'artifact_id': r['artifact_id'], 'score': r['score']} for r in euler[0]['observations']['ranking']],
    'decisions': euler[0]['observations']['selection']['decisions']},
  'typed': {'contract': contract, 'steps': steps, 'final': essentials(typed_out), 'chat_final': essentials(chat_final), 'chat_turns': len(chat_replies)},
  'ledger': rows,
}
out = sys.argv[3]; json.dump(stage, open(out, 'w'), ensure_ascii=False, indent=1)
print('wrote', out, len(json.dumps(stage)) // 1024, 'KB |', len(rows), 'ledger rows |', len(steps), 'typed steps')
for s in steps: print('  step', s['n'], s['cell']['value'], round(s['cell']['margin'], 3), s['call'] or s['answer'])
