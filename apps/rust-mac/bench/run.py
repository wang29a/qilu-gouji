"""Run on a Retina Mac, with test windows visible. No user saves are used."""
from pathlib import Path
import argparse
import ctypes as ct
import hashlib
import json
import math
import os
import statistics
import subprocess
import time
import tempfile

os.chdir(Path(__file__).resolve().parents[1])
base = Path("build")
out = Path(tempfile.mkdtemp(prefix="ab-", dir=base)).resolve()
print(out, flush=True)
subprocess.run(["bash", "bench/reference.sh"], check=True)
subprocess.run(["node", "bench/events.mjs", out], check=True)
app = Path("dist/齐鲁够级 Metal.app/Contents")
exe = {"swift": base/"AppKit", "rust": app/"MacOS/qilu-metal"}
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
assert digest(app/"Resources/assets/game.js") == digest(base/"assets/game.js")
assert all(digest(p)==digest(app/"Resources/assets"/p.name) for p in (base/"assets").iterdir() if p.is_file())
parser = argparse.ArgumentParser()
parser.add_argument("--offline-only", action="store_true", help="skip live windows")
parser.add_argument("--cycles", type=int, default=1, help="pairs of forward and reverse replays")
parser.add_argument("--before", type=Path, help="prior app with original UI")
parser.add_argument("--control", type=Path, help="prior renderer built with the current UI and benchmark driver")
args = parser.parse_args()
if args.cycles < 1:
    parser.error("--cycles must be positive")
dirs = {mode: out for mode in exe}
for mode, path in (("control", args.control), ("before", args.before)):
    if not path:
        continue
    js = path/"Contents/Resources/assets/game.js"
    if mode == "control":
        assert digest(js) == digest(base/"assets/game.js")
    exe[mode] = path/"Contents/MacOS/qilu-metal"
    dirs[mode] = out/mode
    dirs[mode].mkdir()
    subprocess.run(["node","bench/events.mjs",dirs[mode],js],check=True)
lib = ct.CDLL('/usr/lib/libproc.dylib', use_errno=True)

def footprint(pid):
    # Darwin rusage_info_v2: uuid[16] followed by eight uint64_t through ri_phys_footprint.
    a = (ct.c_uint64*128)()
    if lib.proc_pid_rusage(pid, 2, ct.byref(a)):
        raise OSError(ct.get_errno())
    return round(a[9]/1048576, 2)

def summary(samples):
    if not samples:
        return None
    return dict(n=len(samples), median=round(statistics.median(samples),3),
                p95=round(sorted(samples)[math.ceil(0.95*len(samples))-1],3), maximum=round(max(samples),3))

def live(mode, index):
    p = subprocess.Popen([exe[mode],"--live",dirs[mode]],stdout=subprocess.PIPE, text=True)
    mem, runs = [], []
    try:
        for i in range(6):
            row=json.loads(p.stdout.readline())
            if i:
                runs.append(row)
            if i<5:
                time.sleep(.5)
                mem.append(footprint(p.pid))
        assert p.wait(timeout=8)==0
    finally:
        if p.poll() is None:
            p.terminate()
            p.wait()
    data = {"mib":mem, "runs":runs}
    (out/f"{mode}-live-{index}.json").write_text(json.dumps(data))
    print(mode,index,mem,[sum(1 for t,k in r['frames'] if t<1000 and k==16) if not r['hidden'] else 'hidden' for r in runs],flush=True)
    return data

def replay(mode,index):
    raw = subprocess.check_output([exe[mode],"--bench",dirs[mode]],timeout=90)
    (out/f"{mode}-replay-{index}.json").write_bytes(raw)
    rows = json.loads(raw)
    print(mode,index,len(rows),'events',flush=True)
    return rows

# Keep screen capture and file compression outside measured loops.
event_counts = {}
for mode,folder in dirs.items():
    script = folder/'events.jsonl'
    events = [json.loads(line) for line in script.read_text().splitlines()]
    script.write_text(''.join(json.dumps(e[:5]+[None])+'\n' for e in events))
    event_counts[mode] = len(events)
live_order = [] if args.offline_only else [list(exe), list(reversed(exe))]
order = []
for step in range(args.cycles):
    start = step % len(exe)
    rotated = list(exe)[start:] + list(exe)[:start]
    order.extend([rotated, list(reversed(rotated))])
windows = {k:[] for k in exe}
samples = {k:[] for k in exe}
for i,pair in enumerate(live_order):
    for mode in pair:
        if mode != "control":
            windows[mode].append(live(mode,i))
for i,pair in enumerate(order):
    for mode in pair:
        samples[mode].extend(replay(mode,i))
assert [(r[0],r[3]) for r in samples['swift']]==[(r[0],r[3]) for r in samples['rust']]
if "control" in exe:
    assert [(r[0],r[3]) for r in samples['control']]==[(r[0],r[3]) for r in samples['rust']]
result = dict(binaries={k:digest(v) for k,v in exe.items()},hardware=subprocess.check_output(['sysctl','-n','machdep.cpu.brand_string'],text=True).strip(),
              gameSHA256=digest(base/"assets/game.js"), swiftSHA256=digest(Path("bench/AppKit.swift")), mixerSHA256=digest(Path("TurnMixer.swift")),
              target=[2200,1300], liveOrder=[[m for m in seq if m != 'control'] for seq in live_order],
              order=order, eventsPerRun=event_counts)
for mode in exe:
    cases={}
    for phase in ['deal','pick','drag']:
        group=[r for r in samples[mode] if r[0]==phase]
        cases[phase]={'dispatchMs':summary([r[1] for r in group]),'renderMs':summary([r[2] for r in group]),
                      'combinedMs':summary([r[1]+r[2] for r in group])}
        if len(group[0]) > 4:
            cases[phase]['drawCalls'] = summary([r[4] for r in group])
    times=[];mem=[]
    for batch in windows[mode]:
        for r,m in zip(batch['runs'],batch['mib']):
            if not r['hidden']:
                times.append([t for t,k in r['frames'] if t<1000 and k==16])
                mem.append(m)
    if windows[mode]:
        cases['live']=dict(mib=summary(mem),counts=[len(r) for r in times],hidden=10-len(times),
            firstMs=summary([r[0] for r in times if r]),gapMs=summary([b-a for r in times for a,b in zip(r,r[1:])]))
    result[mode]=cases
(out/'summary.json').write_text(json.dumps(result,indent=2))
print(json.dumps(result,indent=2))
