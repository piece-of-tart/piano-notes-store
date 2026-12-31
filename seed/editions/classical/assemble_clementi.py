"""Join the three original Mutopia 804 MIDI files (Brian D. Rude, 2016-11-30).

Usage: python3 assemble_clementi.py 804-mids.zip 804.mid
The Schirmer Sonatina Album (1893) score and this typesetting are public domain.
"""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZipFile

# ZIP names in score order, printed bars, quarter notes per bar, silent bars after.
PARTS = (
    ("sonatina-1.mid",   38, 4,   1),  # I. Spiritoso, 2/2
    ("sonatina-1-1.mid", 26, 3,   1),  # II. Andante, 3/4
    ("sonatina-1-2.mid", 70, 1.5, 0),  # III. Vivace, 3/8
)
# Verify extracted files, independent of ZIP order or packaging.
SOURCE = "5f2688ca049131ff9db9656a135fb9c3b1dd18cbb8d6766f36bc92a0877914eb"
EOT = b"\xff\x2f\x00"


def delta(value):
    out = bytearray([value & 127])
    while value > 127:
        value >>= 7
        out.append(128 | (value & 127))
    return out[::-1]


def events(track):
    # These LilyPond tracks use explicit status bytes and short meta events.
    tick = pos = 0
    while pos < len(track):
        delay = 0
        while True:
            byte = track[pos]
            pos += 1
            delay = delay * 128 + (byte & 127)
            if byte < 128:
                break
        tick += delay
        size = 3 + track[pos + 2] if track[pos] == 255 else 3
        yield tick, track[pos:pos + size]
        pos += size


def assemble(archive, output):
    with ZipFile(archive) as source:
        files = [source.read(name) for name, *_ in PARTS]
    if sha256(b"".join(files)).hexdigest() != SOURCE:
        raise ValueError("Expected the original Mutopia 804 MIDI files")
    header = files[0][:14]  # format 1, conductor, upper and lower staves
    ppq = int.from_bytes(header[12:], "big")
    tracks = [bytearray() for _ in range(3)]
    last = [0, 0, 0]
    start = 0
    for data, (_, bars, quarters, gap) in zip(files, PARTS):
        stream = BytesIO(data[14:])
        for index, track in enumerate(tracks):
            stream.read(4)  # MTrk
            length = int.from_bytes(stream.read(4), "big")
            for tick, raw in events(stream.read(length)):
                if raw == EOT or (start and raw[:2] in (b"\xff\x03", b"\xff\x01")):
                    continue  # retain track names and LilyPond credit once
                track.extend(delta(start + tick - last[index]))
                track.extend(raw)
                last[index] = start + tick
        # The source files stop on note release. Restore the printed final
        # rests (quarter in I, eighth in III) and leave one bar between parts.
        start += int(ppq * quarters) * (bars + gap)
    result = bytearray(header)
    for track, tick in zip(tracks, last):
        track.extend(delta(start - tick))
        track.extend(EOT)
        result.extend(b"MTrk" + len(track).to_bytes(4, "big") + track)
    Path(output).write_bytes(result)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("Usage: python3 assemble_clementi.py <zip> <output.mid>")
    assemble(*sys.argv[1:])
