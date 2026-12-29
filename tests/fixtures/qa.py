"""Generate a small two-track SMF with a known tempo boundary and a damaged counterpart."""
import json
from pathlib import Path
from struct import pack

here = Path(__file__).parent

def vlq(n):
    b = [n & 127]
    while n > 127:
        n >>= 7
        b.insert(0, 128 | (n & 127))
    return bytes(b)


def track(events):
    data = b""
    last = 0
    for tick, raw in events:
        data += vlq(tick - last) + bytes.fromhex(raw)
        last = tick
    return b"MTrk" + pack(">I", len(data)) + data


header = b"MThd" + pack(">IHHH", 6, 1, 2, 480)
conductor = [(0,"ff510307a120"), (960,"ff51030f4240"), (4320,"ff2f00")]
piano = [
    (0,"903c50"), (0,"4040"), (0,"4340"),
    (480,"b0407f"), (720,"803c00"), (720,"4000"),
    (960,"90474c"), (1200,"904a3c"),
    (1920,"b04000"), (1920,"804300"), (1920,"4700"), (1920,"4a00"),
    (2400,"913c38"), (4320,"813c00"), (4320,"ff2f00")
]
score = header + track(conductor) + track(piano)
(here / "tempo.mid").write_bytes(score)
(here / "truncated.mid").write_bytes(score[:-1])
(here / "unsupported.mid").write_bytes(score[:9] + b"\x02" + score[10:])
(here / "broken.pdf").write_bytes(b"%PDF-1.6\ninvalid\n%%EOF\n")


def event(t, typ, note=0, velocity=0, value=0, channel=0):
    return dict(atMs=t,type=typ,channel=channel,note=note,velocity=velocity,value=value)


common = [event(0,"noteOn",60,80),event(0,"noteOn",64,64), event(0,"noteOn",67,64),
          event(500,"sustain",value=127), event(750,"noteOff",60),event(750,"noteOff",64),
          event(1000,"noteOn",71,76),event(1500,"noteOn",74,60)]


def release(t):
    return [event(t,"sustain")] + [event(t,"noteOff",note) for note in (67,71,74)]


def save(name, duration, events):
    (here/f"{name}.json").write_text(json.dumps(dict(durationMs=duration,events=events),indent=2)+"\n")


save("preview",2000, common + release(2000))
save("full",8000, common + release(3000) + [
    event(4000,"noteOn",60,56,channel=1),
    event(8000,"noteOff",60,channel=1),
])
