"""Engrave the original piano pieces used in the pilot.

Only needed to regenerate demos. Requires Python 3 and MuseScore 2.3.
All names are fictional. Both files of each pair come from the same score.
Each bar is chord root : melody in diatonic degrees (8 = octave, a = 10).
The form is A A' B A''. Lengths are eighth notes, with local rhythmic
variations in the reprise. A hyphen separates phrases, not individual notes.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import subprocess
import xml.etree.ElementTree as ET

ROOT = Path(__file__).parent.resolve()
AV, IL, ML, DP = "Анна Ветрова", "Иван Лисов", "Мария Ланская", "Даниил Панов"

# Title, composer, key signature, meter, BPM, left hand, themes A and B.
SONGS = [
    ("Лунная дорожка", AV, 0, 4, 76, "river",
     "6:689a9 4:865 1:53568 5:797 — 6:689ab 4:a865 5:57987 6:6",
     "4:8abac 1:ca98 2:9468 6:86 — 4:8a8b 1:ca98 2:6986 5:7975"),
    ("Сады Киото", ML, 1, 4, 80, "quiet",
     "1:356 6:86 4:689 5:565 — 1:3589 6:a86 5:532 1:1",
     "4:689a 1:c9a 6:86 5:592 — 4:689a 6:a98 1:6563 5:25"),
    ("Северное сияние", IL, 2, 4, 98, "waves",
     "6:36a9876 3:537a79 4:468ba86 1:5358 — 2:469a98 6:63689a 5:79c9875 6:6",
     "4:68bca86 5:79cdc97 6:8aceca8 3:79ca75 — 4:68bdba8 2:69b9864 3:357a753 5:2579"),
    ("Осенний вальс", DP, -1, 3, 92, "waltz",
     "6:3568 4:865 2:4698 5:75 — 6:3569 4:ba86 3:753 6:6",
     "1:8ab 5:c97 6:a98 3:757 — 4:68b 1:ca98 2:946 5:75"),
    ("Море в тумане", ML, -2, 4, 64, "tide",
     "1:589 5:975 6:6896 3:53 — 4:46b8 1:853 5:2579 1:8",
     "4:b8b 6:a68 2:9b98 5:795 — 4:8b86 3:753 2:4642 5:5"),
    ("Снег за окном", AV, 0, 4, 72, "quiet",
     "1:543 4:681 1:3453 5:2 — 6:365 4:468 5:7542 1:1",
     "6:89a 3:753 4:46b 1:a98 — 2:6986 6:63 4:4586 5:75"),
    ("Вечерний Париж", DP, -2, 3, 106, "waltz",
     "1:35875 6:689 2:9468 5:7 — 3:579a 4:ba8 5:9752 1:1",
     "2:469b 5:cb97 1:8a8 6:63 — 2:4698 3:7a79 4:868b 5:975"),
    ("Рассвет в горах", IL, 1, 4, 92, "march",
     "1:1358 5:795 6:689a 4:b86 — 1:358a 4:bca8 5:79752 1:1",
     "6:8a8c 3:ca75 4:68ba8 1:535 — 2:4698 4:86b 2:9a986 5:795"),
    ("Этюд до мажор", IL, 0, 4, 118, "study",
     "1:12343568 4:ba86468b 2:9a986424 5:579c9752 — 1:13586531 6:368a9863 5:25798752 1:1",
     "6:689a8ace 3:cba97537 4:468bca86 1:85313568 — 2:469b9864 3:579ca975 4:68ba8642 5:579c9752"),
    ("Тихая гавань", ML, -1, 4, 68, "quiet",
     "1:353 5:257 4:864 1:53 — 6:3653 2:426 5:542 1:1",
     "4:468b 1:a98 5:975 6:68 — 4:864 1:535 2:642 5:25"),
    ("Весенний дождь", DP, 2, 4, 108, "river",
     "6:a89686 5:97579 4:8b86b8 3:7a75 — 2:69469 6:8a986 3:75357 6:6",
     "1:5358a8 4:b8ba86 6:ca989a 5:975 — 2:469b98 3:7a75 4:68ba86 5:79752"),
    ("Колыбельная", AV, 0, 3, 62, "lullaby",
     "1:353 4:64 1:5356 5:5 — 6:363 2:642 5:2542 1:1",
     "4:686 1:535 6:8a8 3:7 — 4:864 1:53 2:426 5:52")
]
LENGTHS = {
    4: {1:[8], 2:[4,4], 3:[3,1,4], 4:[2,2,2,2], 5:[2,1,1,2,2], 6:[1,1,2,1,1,2], 7:[1,1,1,1,1,1,2], 8:[1]*8},
    3: {1:[6], 2:[4,2], 3:[2,2,2], 4:[2,1,1,2], 5:[1,1,1,1,2]}
}
TONIC = {-2:-1, -1:3, 0:0, 1:-3, 2:1}


def melody(text, beats, variation):
    notes = [int(c,16) for c in text]
    durations = LENGTHS[beats][len(notes)]
    if variation and beats == 4:
        durations = {3:[2,2,4],4:[3,1,2,2],5:[1,1,2,2,2]}.get(len(notes),durations)
    if variation and beats == 3 and len(notes) == 3:
        durations = [3,1,2]
    return list(zip(notes,durations))


def accompaniment(chord, style, final):
    # Roots in a compact bass register, with the upper notes within an octave.
    r = chord - (14 if chord>3 else 7)
    t, f, o = r+2, r+4, r+7
    if final:
        return [((r,t,f),6 if style in ("waltz","lullaby") else 8)]
    if style == "quiet":
        return [(r,4),(f,4)]
    if style == "waltz":
        return [(r,2),((t,f),2),((t,f),2)]
    if style == "lullaby":
        return [(r,2),(f,2),(t,2)]
    if style == "study":
        return [((r,f),2),(t,2),(f,2),(t,2)]
    if style == "march":
        return [(r,2),((t,f),2),(f,2),((t,o),2)]
    if style == "tide":
        return [(r,2),(f,1),(o,1),(f,2),(t,2)]
    if style == "waves":
        return [(i,1) for i in [r,t,f,o,f,t,f,t]]
    return [(i,1) for i in [r,f,o,f,t,f,o,f]]


def put(parent, tag, value=None, **attrs):
    child = ET.SubElement(parent,tag,attrs)
    if value is not None:
        child.text = str(value)
    return child


def add_note(measure, pitch, length, staff, fifths, chord, slur):
    note = put(measure, "note")
    if chord:
        put(note,"chord")
    p = put(note,"pitch")
    octave, step = divmod(TONIC[fifths]+pitch-1, 7)
    letter = "CDEFGAB"[step]
    put(p, "step", letter)
    if fifths>0 and letter in "FCGDAEB"[:fifths]:
        put(p, "alter", 1)
    if fifths<0 and letter in "BEADGCF"[:-fifths]:
        put(p, "alter",-1)
    put(p, "octave",4+octave)
    put(note,"duration",length)
    put(note,"voice", 1 if staff==1 else 5)
    put(note,"type",{1:"eighth",2:"quarter",3:"quarter",4:"half",6:"half",8:"whole"}[length])
    if length in (3,6):
        put(note,"dot")
    put(note,"staff",staff)
    if slur:
        put(put(note,"notations"),"slur",type=slur,number="1")


def build(title, author, fifths, beats, bpm, style, a, b):
    score = ET.Element("score-partwise",version="3.0")
    put(put(score,"work"),"work-title",title)
    put(put(score,"identification"),"creator",author,type="composer")
    desc = put(put(score,"part-list"),"score-part",id="P1")
    put(desc,"part-name","Piano")
    put(put(desc,"score-instrument",id="P1-I1"),"instrument-name","Piano")
    midi = put(desc,"midi-instrument",id="P1-I1")
    put(midi,"midi-channel",1)
    put(midi,"midi-program",1)
    part = put(score,"part",id="P1")
    for section, theme in enumerate((a,a,b,a)):
        for idx, bar in enumerate(theme.replace("—", "").split()):
            root, phrase = bar.split(":")
            m = section*8 + idx
            measure = put(part,"measure",number=str(m+1))
            if m==0:
                attr = put(measure,"attributes")
                put(attr,"divisions",2)
                put(put(attr,"key"),"fifths",fifths)
                time = put(attr,"time")
                put(time,"beats",beats)
                put(time,"beat-type",4)
                put(attr,"staves",2)
                for staff,sign,line in [(1,"G",2),(2,"F",4)]:
                    clef=put(attr,"clef",number=str(staff))
                    put(clef,"sign",sign)
                    put(clef,"line",line)
                d = put(measure,"direction",placement="above")
                mm = put(put(d,"direction-type"),"metronome")
                put(mm,"beat-unit","quarter")
                put(mm,"per-minute",bpm)
                put(d,"staff",1)
                put(d,"sound",tempo=str(bpm))
            if idx==0 or m==30:
                d = put(measure,"direction",placement="below")
                dyn = ["mp","p","mf","mp"][section] if m<30 else "pp"
                put(put(put(d,"direction-type"),"dynamics"),dyn)
                put(d,"staff",1)
                put(d,"sound",dynamics={"mp":"65","p":"52","pp":"38","mf":"82"}[dyn])
            for staff, notes in enumerate((melody(phrase,beats,section==1),
                                             accompaniment(int(root),style,m==31)),1):
                if staff == 2:
                    put(put(measure,"backup"),"duration",beats*2)
                for i,(pitches,length) in enumerate(notes):
                    slur = None
                    if staff==1 and idx%2==0 and i==0:
                        slur = "start"
                    if staff==1 and idx%2==1 and i==len(notes)-1:
                        slur = "stop"
                    for j, p in enumerate(pitches if isinstance(pitches,tuple) else (pitches,)):
                        add_note(measure,p,length,staff,fifths,j>0,slur)
            if m==31:
                put(put(measure,"barline",location="right"),"bar-style","light-heavy")
    return ET.ElementTree(score)


if __name__ == "__main__":
    with TemporaryDirectory() as work:
        manifest = json.loads((ROOT / "catalog.json").read_text())
        jobs = []
        for n, (song, entry) in enumerate(zip(SONGS, manifest, strict=True), 1):
            if (entry["number"], entry["title"], entry["composer"]) != (n, song[0], song[1]):
                raise ValueError(f"Mismatch in catalog.json for edition {n}")
            slug = f"{n:02}"
            xml = Path(work)/f"{slug}.xml"
            build(*song).write(xml,encoding="utf-8",xml_declaration=True)
            jobs.append({"in":str(xml), "out":[str(ROOT/f"{slug}.{ext}") for ext in ("pdf","mid")]})
        jobs_path = Path(work)/"jobs.json"
        jobs_path.write_text(json.dumps(jobs))
        env = dict(os.environ, HOME=work, QT_QPA_PLATFORM="offscreen")
        subprocess.run(["mscore","-s","-m","-j",str(jobs_path)],check=True,env=env)
