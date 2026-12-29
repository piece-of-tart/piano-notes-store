"""Engrave the piano reductions in catalog.json from the local editions cited in README.md.

A beat is divided into two cells (four for the intermediate rag).
Tokens are pitches, optionally /-separated into a chord, or r for a rest.
A colon specifies the number of cells; ~ continues the preceding sound.
"""

import json
import os
import struct
import subprocess
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent


@dataclass
class Edition:
    bars: list
    tempo: dict
    dynamics: dict
    systems: list
    beats: int = 4
    divisions: int = 2
    fifths: int = 0
    pickup: bool = False
    full_final_bar: bool = False
    pages: tuple = ()
    # One-based bar, then a digit per RH token (a dot skips the token).
    fingers: dict = field(default_factory=dict)
    slurs: list = field(default_factory=list)


def elise():
    # 13.pdf, opening refrain. Double the written values, place the
    # arpeggios over held roots, and fold the high E echoes into the pickup.
    refrain = [
        ("e5 d#5 e5 b4 d5 c5", "r:6"),
        ("a4:2 r c4 e4 a4", "a2:6"),
        ("b4:2 r e4 g#4 b4", "e3:6"),
        ("c5:2 r e4 e5 d#5", "a2:6"),
        ("e5 d#5 e5 b4 d5 c5", "r:6"),
        ("a4:2 r c4 e4 a4", "a2:6"),
        ("b4:2 r e4 c5 b4", "e3:6"),
        ("a4:4 a4:2", "a2:6"),
    ]
    bridge = [
        ("r b4 c5 d5 e5:2", "a2:4 c3:2"),
        ("~ g4 f5 e5 d5:2", "c3:4 g2:2"),
        ("~ f4 e5 d5 c5:2", "g2:4 a2:2"),
        ("~ e4 d5 c5 b4:2", "a2:4 e3:2"),
        ("r e4 e5:2 e5 d#5", "e3:4 r:2"),
    ]
    bars = [("e5 d#5", "r:2")] + refrain + bridge + refrain[:-1] + [("a4:4", "a2:4")]
    return Edition(bars, {1: 92, 22: 72}, {1: "p", 10: "mf", 14: "mp", 20: "p"},
                   [6, 10, 15, 19], beats=3, pickup=True,
                   fingers={1: "54", 2: "545243", 3: "1.125", 4: "..124", 7: "..125",
                            10: ".1235", 11: ".1543", 15: "5..2", 21: "..154"},
                   slurs=[(1, 3), (6, 7), (15, 16), (19, 20)])


def chopin():
    # Peters 1879, Prelude Op. 28 no. 4 (local 16.pdf). Keep both statements,
    # the half-bar of silence at 23 and a full final bar after the pickup.
    # Sing the descending bass instead of repeating three-note chords.
    opening = ("b4:6 c5:2", "g3:8")
    answer = ("b4:6 c5:2", "f#3:8")
    bars = [
        ("b3 b4", "r:2"),
        opening, answer,
        ("b4:6 c5:2", "f3:8"),
        ("b4:6 bb4:2", "e3:8"),
        ("a4:6 b4:2", "c4:4 f#3:4"),
        ("a4:6 b4:2", "e3:4 d#3:4"),
        ("a4:6 b4 a4", "d3:8"),
        ("a4:6 g#4:2", "d3:4 b3:4"),
        ("~:2 a4 b4 d5 c5 e4 a4", "c3:4 e3:4"),
        ("f#4:6 a4:2", "b2:4 c3:4"),
        ("f#4:6 a4:2", "b2:4 c3:4"),
        # A regular eighth-note turn takes the place of the triplet.
        ("g4 f#4 c4 b3 d#4 f#4 d5 c5", "b2:2 r:2 r:4"),
        opening,
        ("b4:6 c5:2", "f#3:4 f3:4"),
        ("b4:6 c5:2", "f3:4 e3:4"),
        # Approach the high point by steps; retain the chromatic descent
        # and place the original high C an octave lower under the hand.
        ("b4 bb4 a4:2 c5:2 f#5 e5", "e3:4 c#3:2 c3:2"),
        ("e5 d#5 c5 d#5 ~ e5 g5 b4", "b2:4 g3:4"),
        ("d5 c5 e5 a4 f#4:3 a4", "a3:4 b2:2 c3:2"),
        ("f#4:6 a4:2", "b2:4 c3:4"),
        ("f#4:6 ~ e4", "b2:4 d#3:4"),
        ("e4:6 f#4:2", "c3:4 a3:4"),
        ("e4:6 f#4:2", "b2:4 g3:4"),
        ("e4:4 r:4", "bb2:4 r:4"),
        ("e4:4 d#4:4", "b2:4 f#3:4"),
        ("e4:8", "e3:8"),
    ]
    return Edition(bars, {1: 52, 17: 56, 20: 52, 24: 44},
                   {1: "p", 4: "mp", 7: "p", 10: "mp", 13: "mf", 14: "p",
                    16: "mp", 17: "mf", 18: "f", 19: "mf", 20: "p", 23: "pp"},
                   [6, 10, 14, 18, 22], fifths=1, pickup=True, full_final_bar=True,
                   fingers={1: "15", 2: "34", 5: ".2", 6: "12", 9: ".2", 10: ".345413",
                            13: "43212354", 14: "34", 17: "321354", 18: "4323.451",
                            19: "32421.", 22: "12", 25: "32"},
                   slurs=[(2, 5), (6, 9), (11, 12), (14, 17), (18, 20), (22, 24), (25, 26)])


def quarters(*notes):
    return " ".join(p + ":2" for p in notes)


def grieg_easy():
    # 18.pdf, bars 2–25. One position per motif, a whole tone lower.
    # Close on the tonic using the cadence of the later statement (bar 49).
    main = [
        ("a3 b3 c4 d4 e4 c4 e4:2", "a2:8"),
        ("d#4 b3 d#4:2 d4 bb3 d4:2", "a2:8"),
        ("a3 b3 c4 d4 e4 c4 e4 a4", "a2:8"),
        ("g4 e4 c4 e4 g4:4", "c3:8"),
    ]
    answer = [
        ("e4 f#4 g#4 a4 b4 g#4 b4:2", "e3:8"),
        ("c5 g#4 c5:2 b4 g#4 b4:2", "c3:4 e3:4"),
        ("e4 f#4 g#4 a4 b4 g#4 b4:2", "e3:8"),
        ("c5 g#4 c5:2 b4:4", "c3:4 e3:4"),
    ]
    bars = main * 2 + answer * 2 + main + main[:-1] + [
        ("e4 c4 e4 a4 a3:4", "e3:4 a2:4")
    ]
    return Edition(bars, {1: 86}, {1: "p", 5: "mp", 9: "mf", 17: "p", 21: "f"},
                   [5, 9, 13, 17, 21], fingers={1: "1234535", 2: "424323",
                                              3: "12345125", 9: "1234535", 10: "535424"})


def grieg():
    # 18.pdf, all 88 measures. Keep the three successive textures and
    # the changing harmony in the third statement, without octave doublings.
    opening = [
        "b3 c#4 d4 e4 f#4 d4 f#4:2",
        "f4 c#4 f4:2 e4 c4 e4:2",
        "b3 c#4 d4 e4 f#4 d4 f#4 b4",
        "a4 f#4 d4 f#4 a4:4",
    ]
    echo = [
        "b4 c#5 d5 e5 f#5 d5 f#5:2",
        "f5 c#5 f5:2 e5 c5 e5:2",
        "b4 c#5 d5 e5 f#5 d5 f#5 b5",
        "a5 f#5 d5 f#5 a5:4",
    ]
    answer = [
        "f#4 g#4 a#4 b4 c#5 a#4 c#5:2",
        "d5 a#4 d5:2 c#5 a#4 c#5:2",
        "f#4 g#4 a#4 b4 c#5 a#4 c#5:2",
        "d5 a#4 d5:2 c#5:4",
    ]
    chords = [
        "f#4 g#4 a#4 b4 c#5 a#4 a#4/c#5:2",
        "d5 a#4 a#4/d5:2 c#5 a#4 a#4/c#5:2",
        "f#4 g#4 a#4 b4 c#5 a#4 a#4/c#5:2",
        "d5 a#4 a#4/d5:2 a#4/c#5:4",
    ]
    rising = [
        "f#4 g#4 a#4 b4 c#5 a#4 a#4/c#5:2",
        "d#5 a#4 a#4/d#5:2 c#5 a#4 a#4/c#5:2",
        "f#4 g4 a#4 b4 c#5 a#4 a#4/c#5:2",
        "d5 a#4 a#4/d5:2 a#4/c#5:4",
    ]
    response = [chords[0], chords[1], rising[2], chords[3]]
    first = opening + echo + answer * 2 + opening + echo
    second = opening + echo + answer + chords + opening + echo[:3] + ["f#5 d5 f#5 b5 b4:4"]
    third = echo * 2 + response + rising + echo + echo[:3] + ["f#5 d5 f#5 b5 b4:4"]
    bars = [("f#4:8", "f#3:8")]
    for section, melody in enumerate((first, second, third)):
        for i, right in enumerate(melody):
            if section == 0:
                if i == 22:
                    left = "b2 b2 a2 g2"
                elif i == 23:
                    left = "f#2 e2 c#2 b1"
                elif 8 <= i < 16:
                    left = "d2 a#2 f#2 c#3" if i % 2 else "f#2 c#3 f#2 c#3"
                else:
                    left = "d3 a3 d3 a3" if i % 4 == 3 else "b2 f#3 b2 f#3"
            elif section == 1:
                if i == 22:
                    left = "b2 b2 a2 g2"
                elif i == 23:
                    left = "f#2 e2 d2 c#2"
                elif 8 <= i < 16:
                    left = "d2 d3/a#3 f#2 c#3/a#3" if i % 2 else "f#2 c#3/a#3 f#2 c#3/a#3"
                elif i % 4 == 3:
                    left = "d3 f#3/a3 d3 f#3/a3"
                elif i % 4 == 1:
                    left = "b2 f#2/c#3 b2 f#2/c3"
                else:
                    left = "b2 d3/f#3 b2 d3/f#3"
            else:
                if 8 <= i < 12:
                    left = "d3 c#3 f#3 d3" if i % 2 else "f#3 e3 d3 c#3"
                elif 12 <= i < 16:
                    left = "d#3 c#3 f#3 d#3" if i % 2 else "f#3 e#3 d#3 c#3"
                elif i in (3, 19):
                    left = "d3 c#3 b2 a2" if i == 3 else "d3 c#3 a2 g2"
                else:
                    left = "b2 a2 g2 f#2"
            bars.append((right, quarters(*left.split())))
    # Coda: omit the grace runs; keep the rests and the seven repeated chords.
    hit = ("r:2 d5/b5:2 r:4", "b2:2 f3/g#3:2 r:4")
    for start, finish in [(opening[2], "a#4 f#4 a#4 c#5 b4:4"),
                          (echo[2], "a#5 f#5 a#5 c#6 b5:4")]:
        bars.extend([hit, hit, (start, quarters("g2", "d3/g3", "f#2", "d3/f#3")),
                     (finish, quarters("f#2", "c#3/f#3", "b2", "d3/f#3"))])
    bars.extend([hit, hit,
                 (quarters("r", *(["d5/b5"] * 3)), quarters("b2", *(["f3/g#3"] * 3))),
                 (quarters(*(["d5/b5"] * 4)), quarters(*(["f3/g#3"] * 4))),
                 ("r:8", "r:4 b1 b2 b1 b2"),
                 ("r:8", "b1 b2 b1 b2 b1 b2 b1 b2"),
                 ("r:2 d5/b5:2 r:4", "b2:2 b2/d3/f#3:2 r:4")])
    assert len(bars) == 88
    return Edition(bars, {1: 96, 26: 108, 50: 120, 74: 132},
                   {1: "pp", 10: "p", 18: "pp", 26: "mp", 34: "mf", 42: "mp",
                    50: "f", 58: "mf", 66: "f", 74: "ff", 86: "p", 88: "ff"},
                   list(range(6, 75, 4)) + [78, 82, 86], fifths=2, pages=(26, 50, 74),
                   fingers={2: "1234535", 4: "12345125", 10: "1234535", 26: "12345"})


def rag_easy():
    # 22.pdf, first strain. Move anticipations onto the downbeat, double
    # durations, keep the three answering C's and the chromatic pickups.
    hook = ("e4 c5:3 e4 c5:2 e4", "c3:4 g2:4")
    phrase = [
        hook,
        ("c5:4 r c5 d5 d#5", "f3:4 e3:4"),
        ("e5 c5 d5 e5 b4:2 d5:2", "g2:8"),
        ("c5:6 d4 d#4", "c3:8"),
    ]
    reply = [
        hook,
        ("c5:6 a4 g4", "f3:4 e3:4"),
        ("f#4 a4 c5 e5 d5 c5 a4:2", "d3:8"),
        ("d5:6 d4 d#4", "g2:8"),
    ]
    tail = [
        ("c5:6 c5 d5", "c3:8"),
        ("e5 c5 d5 e5 c5:2 d5 c5", "c3:4 bb2:4"),
        ("e5 c5 d5 e5 c5:2 d5 c5", "a2:4 ab2:4"),
        phrase[2],
        ("c5:6", "c3:6"),
    ]
    bars = [("d4 d#4", "r:2")] + phrase + reply + phrase[:3] + tail
    return Edition(bars, {1: 100}, {1: "mp", 6: "mf", 10: "mp", 14: "f"},
                   [6, 10, 14], pickup=True,
                   fingers={1: "23", 2: "15151", 3: "..123", 4: "423413",
                            8: "1235431", 14: "4134"})


def rag():
    # 22.mid, bars 1–20 and 37–52, no repeats. RH octaves become a
    # single line or a third; cut the stride chords to two moving voices.
    intro = [
        ("d6 e6 c6 a5:2 b5 g5:2", "r:8"),
        ("d5 e5 c5 a4:2 b4 g4:2", "r:8"),
        ("d4 e4 c4 r r:4", "r:2 r a2:2 b2 a2 g#2"),
        ("r:4 b4/d5:2 d4 d#4", quarters("g2", "r", "g2", "g3/b3")),
    ]
    tonic = quarters("c3", "e3/g3", "g2", "e3/g3")
    fourth = quarters("f2", "a2/c3", "e2", "g2/c3")
    dominant = quarters("g2", "e3/g3", "g2", "f3/b3")
    hook = ("e4 c5:2 e4 c5:2 e4 c5", quarters("c3", "e3/g3", "g2", "g3/bb3"))
    end = ("e5 c5 d5 e5:2 b4 d5:2", dominant)
    phrase = [
        hook,
        ("~:4 ~ c5 d5 d#5", fourth),
        end,
        ("c5:6 d4 d#4", quarters("c3", "e3/g3", "e3/g3", "g3/b3")),
    ]
    reply = [
        hook,
        ("~:6 a4 g4", quarters("f2", "a2/c3", "e2", "eb2")),
        ("f#4 a4 c5 e5:2 d5 c5 a4", quarters("d2", "f#2/c3", "d3", "f#2/c3")),
        ("d5:6 d4 d#4", quarters("g3/b3", "g2", "a2", "b2")),
    ]
    chase = "e5 c5 d5 e5:2 c5 d5 c5"
    tail = [
        ("c5:6 c5 d5", "c3:2 e3/g3:2 g3/c4:2 r:2"),
        (chase, quarters("c3", "g3/c4", "bb2", "g3/c4")),
        (chase, quarters("a2", "a3/c4", "ab2", "ab3/c4")),
        end,
        ("c5:4 ~ e4 f4 f#4", quarters("c3", "g2", "c3", "r")),
    ]
    second = [
        ("g4:2 a4 g4:2 e4 f4 f#4", tonic),
        ("g4:2 a4 g4:2 e5 c5 g4", tonic),
        ("a4 b4 c5 d5 e5 d5 c5 d5", quarters("f2", "a2/c3", "f3", "ab2/c3")),
        ("g4 e5 f5 g5 a5 g5 e5 f5", quarters("e3", "g3/c4", "g2", "g3/c4")),
    ]
    answer = [
        second[0],
        ("g4:2 a4 g4:2 g4 a4 bb4", quarters("c3", "g3/c4", "e3", "eb3")),
        ("b4 b4:2 b4:2 a4 f#4 d4", quarters("d3", "g3/b3", "d3", "a3/c4")),
        ("g4:4 ~ e4 f4 f#4", quarters("g3/b3", "f3", "e3", "d3")),
    ]
    close = [
        ("c5:4 ~ g4 f#4 g4", quarters("e3", "g3/c4", "c3", "g3/bb3")),
        ("c5:2 a4 c5:2 a4 c5 a4", quarters("f3", "a3/c4", "f#3", "a3/c4")),
        ("g4 c5 e5 g5:2 e5 c5 g4", quarters("g3", "g3/c4", "g3", "g3/c4")),
        ("a4:2 c5:2 e5 d5:2 c5", quarters("d3", "d3/a3", "g3/b3", "g3/b3")),
        ("~:8", "c3:2 g2:2 c3:4"),
    ]
    bars = intro + phrase + reply + phrase[:3] + tail + second + answer + second[:3] + close
    assert len(bars) == 36
    return Edition(bars, {1: 64}, {1: "f", 5: "mp", 9: "mf", 13: "mp", 17: "f",
                                     21: "p", 25: "mp", 29: "mf", 33: "f"},
                   [5, 9, 13, 17, 21, 25, 29, 33], divisions=4, beats=2, pages=(21,),
                   fingers={5: "151515", 11: "1235431",
                            21: "232123", 23: "12345434", 34: "1235431"})


def dreaming():
    # Kinderszenen no. 7, Leichte Stücke (1900), 19.pdf. Follow the
    # single pass in 19.mid. Keep the anacrusis in the right hand and
    # clear space for it at the end of each phrase.
    rise = ("f4:4 ~ e4 f4 a4", "f3:8")
    answer = ("c5 f5 f5:4 e5 d5", "f3:2 bb2:2 d3:2 e3:2")
    turn = ("c5 f5 g4 a4 bb4 d5 f4 g4", "c3:4 e3:2 a2:2")
    opening = [
        rise, answer, turn,
        ("a4 c5 g4:4 c4:2", "f3:2 c3:4 a2:2"),
    ]
    bars = [("c4:2", "r:2")] + opening + [
        rise,
        ("c5 a5 ~:3 g5 f5 e5", "f3:2 c#3:6"),
        ("f5 a5 d5 f5 e5:3 eb5", "d3:4 g3:2 a3:2"),
        ("d5:2 e5:2 c5:3 c4", "g3:4 c3:2 bb2:2"),
        rise,
        ("c5 eb5 ~:4 d5 c5", "f3:2 d3:6"),
        ("bb4 d5:2 a4 bb4:3 a4", "g3:4 d3:4"),
        ("g4:4 d4:3 f4", "bb2:4 g2:4"),
        ("bb4:4 ~ a4 bb4 d5", "bb2:8"),
        ("f5 bb5 ~:4 a5 g5", "g3:2 a3:6"),
        ("f5 a5:2 e5 f5:3 e5", "d3:4 a2:4"),
        ("d5:3 a4 f4:2 g4 c4", "d3:4 bb2:2 c3:2"),
    ] + opening + [
        rise,
        ("c5 a5 ~:3 g5 f5:2", "f3:2 g3:6"),
        ("c5 f5 g4 a4 bb4 d5 g4 a4", "c3:4 e3:2 bb2:2"),
        ("bb4 d5 d4 e4 f4:4", "g3:2 c3:2 f3:4"),
    ]
    return Edition(bars, {1: 54, 9: 50, 10: 54, 17: 48, 18: 54, 23: 46},
                   {1: "p", 4: "mp", 6: "p", 7: "mf", 9: "p", 10: "mp",
                    14: "p", 15: "mf", 18: "p", 23: "mp", 25: "pp"},
                   [6, 10, 14, 18, 22], fifths=-1, pickup=True, full_final_bar=True,
                   fingers={1: "1", 2: "2.123", 3: "14532", 4: "25123512",
                            7: "15.432", 11: "24.32", 14: "2.123", 15: "14.32",
                            18: "2.123", 23: "15.43", 25: "35123"},
                   slurs=[(1, 3), (6, 7), (10, 11), (14, 15), (18, 19), (22, 23)])


def faraway():
    # Kinderszenen no. 1, same edition, 34.pdf. Replace the shared
    # triplets with one bass per beat or bar. Retain the upper voice
    # of the central thirds and its four-note lead-in to the reprise.
    question = ("b4:2 g5:2", "g3:2 c#3:2")
    reply = ("f#5 e5 d5:2", "d3:2 f#3:2")
    ending = [
        question, reply,
        ("b4:2 g5:2", "g3:2 b2:2"),
        ("e5 d5 c5:2", "c3:2 e3:2"),
        ("a4:2 d5:2", "d3:4"),
        ("b4:4", "g2:4"),
    ]
    bars = [question, reply] + ending + [
        ("b4:2 c5:2", "e3:2 a2:2"),
        ("a4:2 b4:2", "d3:2 b2:2"),
        ("g4:2 a4:2", "c3:2 d3:2"),
        ("f#4:2 g4:2", "b2:2 g2:2"),
        ("e4:2 f#4:2", "c3:2 d3:2"),
        ("g4 a4 b4 c5", "b2:2 g2:2"),
        ("d5:2 g5:2", "g3:2 c#3:2"),
        reply,
    ] + ending
    return Edition(bars, {1: 66, 9: 62, 14: 56, 15: 66, 21: 58},
                   {1: "p", 5: "mp", 8: "p", 9: "mp", 13: "p", 15: "mp", 19: "p", 22: "pp"},
                   [5, 9, 15, 19], beats=2, fifths=1,
                   fingers={1: "15", 2: "432", 6: "432", 7: "14", 9: "34",
                            11: "23", 13: "12", 14: "3412", 15: "35", 16: "432",
                            19: "15", 21: "14"},
                   slurs=[(1, 2), (3, 4), (5, 8), (9, 10), (11, 12), (13, 15), (17, 18), (19, 22)])


def symbol(parent, tag, value=None, **attrs):
    child = ET.SubElement(parent, tag, attrs)
    if value is not None:
        child.text = str(value)
    return child


def header(meta):
    score = ET.Element("score-partwise", version="3.0")
    symbol(symbol(score, "work"), "work-title", meta["title"].split(" (")[0])
    level = {1: "Начальный уровень", 2: "Средний уровень"}[meta["level"]]
    kind = "Учебный фрагмент" if meta["excerpt"] else "Полная учебная версия"
    symbol(score, "movement-title", kind + "   ·   " + level)
    symbol(symbol(score, "identification"), "creator", meta["composer"], type="composer")
    desc = symbol(symbol(score, "part-list"), "score-part", id="P1")
    symbol(desc, "part-name", "Piano")
    symbol(symbol(desc, "score-instrument", id="P1-I1"), "instrument-name", "Piano")
    midi = symbol(desc, "midi-instrument", id="P1-I1")
    symbol(midi, "midi-channel", 1)
    symbol(midi, "midi-program", 1)
    return score, symbol(score, "part", id="P1")


def start_bar(edition, part, index):
    m = symbol(part, "measure", number=str(index - edition.pickup))
    if index in edition.pages:
        symbol(m, "print", **{"new-page": "yes"})
    elif index in edition.systems:
        symbol(m, "print", **{"new-system": "yes"})
    if index == 1:
        if edition.pickup:
            m.set("implicit", "yes")
        attr = symbol(m, "attributes")
        symbol(attr, "divisions", edition.divisions)
        symbol(symbol(attr, "key"), "fifths", edition.fifths)
        meter = symbol(attr, "time")
        symbol(meter, "beats", edition.beats)
        symbol(meter, "beat-type", 4)
        symbol(attr, "staves", 2)
        for staff, sign, line in [(1, "G", 2), (2, "F", 4)]:
            clef = symbol(attr, "clef", number=str(staff))
            symbol(clef, "sign", sign)
            symbol(clef, "line", line)
    if index in edition.tempo:
        direction = symbol(m, "direction", placement="above")
        mark = symbol(symbol(direction, "direction-type"), "metronome")
        symbol(mark, "beat-unit", "quarter")
        symbol(mark, "per-minute", edition.tempo[index])
        symbol(direction, "staff", 1)
        symbol(direction, "sound", tempo=str(edition.tempo[index]))
    if index in edition.dynamics:
        direction = symbol(m, "direction", placement="below")
        symbol(symbol(symbol(direction, "direction-type"), "dynamics"), edition.dynamics[index])
        symbol(direction, "staff", 1)
    return m


def key_number(pitch):
    return 12 * (int(pitch[-1]) + 1) + "c d ef g a b".index(pitch[0]) + accidental(pitch)


def accidental(pitch):
    return {"": 0, "#": 1, "b": -1}[pitch[1:-1]]


def put_note(m, staff, pitch, length, divisions, chord, ties, articulation, finger, slur):
    note = symbol(m, "note")
    if chord:
        symbol(note, "chord")
    if pitch == "r":
        symbol(note, "rest")
    else:
        p = symbol(note, "pitch")
        symbol(p, "step", pitch[0].upper())
        if accidental(pitch):
            symbol(p, "alter", accidental(pitch))
        symbol(p, "octave", pitch[-1])
    symbol(note, "duration", length)
    for tie in ties:
        symbol(note, "tie", type=tie)
    symbol(note, "voice", 1 if staff == 1 else 5)
    units = length * 4 // divisions
    symbol(note, "type", {1: "16th", 2: "eighth", 3: "eighth", 4: "quarter",
                          6: "quarter", 8: "half", 12: "half", 16: "whole"}[units])
    if units in (3, 6, 12):
        symbol(note, "dot")
    symbol(note, "staff", staff)
    if ties or (not chord and (articulation or slur or finger)):
        marks = symbol(note, "notations")
        for tie in ties:
            symbol(marks, "tied", type=tie)
        if not chord and slur:
            symbol(marks, "slur", type=slur, number="1")
        if not chord and finger:
            symbol(symbol(marks, "technical"), "fingering", finger)
        if not chord and articulation:
            symbol(symbol(marks, "articulations"), articulation)


def vlq(n):
    digits = [n & 127]
    while n > 127:
        n >>= 7
        digits.insert(0, 128 | (n & 127))
    return bytes(digits)


def smf(tracks, cells, divisions):
    # The print and performance use the same grid. Shorten key releases only;
    # every attack stays at the written beat, including ties and the pickup.
    ticks = 480 // divisions
    result = bytearray(b"MThd" + struct.pack(">IHHH", 6, 1, len(tracks), 480))
    for events in tracks:
        data = bytearray()
        previous = 0
        events.append((cells * ticks, b"\xff\x2f\x00"))
        for at, message in sorted(events, key=lambda e: e[0]):
            data.extend(vlq(at - previous) + message)
            previous = at
        result.extend(b"MTrk" + struct.pack(">I", len(data)) + data)
    return result


def engrave(edition, meta, work):
    score, part = header(meta)
    div = edition.divisions
    ticks = 480 // div
    number = meta["number"]
    minor = int(meta["base"] not in (19, 22, 34))
    conductor = [(0, bytes([255, 88, 4, edition.beats, 2, 24, 8])),
                 (0, bytes([255, 89, 2, edition.fifths & 255, minor]))]
    tracks = [[(0, bytes([192 + i, 0]))] for i in range(2)]
    last = [None, None]
    start = 0
    for index, bar in enumerate(edition.bars, 1):
        m = start_bar(edition, part, index)
        width = edition.beats * div
        if edition.pickup and (index == 1 or (not edition.full_final_bar and index == len(edition.bars))):
            width = 2 if index == 1 else width - 2
            m.set("implicit", "yes")
        if index in edition.tempo:
            micros = round(60_000_000 / edition.tempo[index])
            conductor.append((start * ticks, b"\xff\x51\x03" + micros.to_bytes(3, "big")))
        if index in edition.dynamics:
            level = {"pp": 45, "p": 53, "mp": 62, "mf": 74, "f": 85, "ff": 98}[edition.dynamics[index]]
        for hand, line in enumerate(bar):
            if hand:
                symbol(symbol(m, "backup"), "duration", width)
            offset = 0
            following = edition.bars[index][hand] if index < len(edition.bars) else ""
            tokens = (line + " " + following + " end").split()
            for position, token in enumerate(line.split()):
                name, _, size = token.partition(":")
                length = int(size or 1)
                ties = []
                if name == "~":
                    name = last[hand]
                    ties.append("stop")
                if tokens[position + 1].startswith("~"):
                    ties.append("start")
                last[hand] = name
                finger = None
                slur = None
                articulation = None
                if not hand and name != "r":
                    fingering = edition.fingers.get(index, "")
                    if position < len(fingering) and fingering[position].isdigit():
                        finger = fingering[position]
                    for a, b in edition.slurs:
                        if position == 0:
                            slur = "start" if index == a else "stop" if index == b else slur
                if meta["base"] == 18 and name != "r":
                    if number == 103 and index >= 74 and "/" in name:
                        articulation = "accent"
                    elif length <= 2 and (not hand or index < 50):
                        articulation = "staccato"
                for voice, pitch in enumerate(name.split("/")):
                    put_note(m, hand + 1, pitch, length, div, voice, ties, articulation, finger, slur)
                    if pitch == "r":
                        continue
                    key = key_number(pitch)
                    weight = (4 if offset == 0 else 0 if offset % div else -3)
                    if articulation == "accent":
                        weight += 6
                    if meta["base"] == 22 and hand and offset % (2 * div) == 0:
                        weight += 4
                    strength = level + weight - (13 if hand else 0) - (4 if "/" in name and not voice else 0)
                    if "stop" not in ties:
                        tracks[hand].append(((start + offset) * ticks, bytes([144 + hand, key, strength])))
                    if "start" not in ties:
                        gate = {"accent": .7, "staccato": .52}.get(articulation, .85 if hand else .96)
                        if meta["base"] in (16, 19, 34):
                            gate = .97
                        end = (start + offset) * ticks + round(length * ticks * gate)
                        tracks[hand].append((end, bytes([128 + hand, key, 0])))
                offset += length
            assert offset == width, (number, index, line, offset, width)
        if index == len(edition.bars):
            symbol(symbol(m, "barline", location="right"), "bar-style", "light-heavy")
        start += width
    path = work / f"{number}.xml"
    ET.ElementTree(score).write(path, encoding="utf-8", xml_declaration=True)
    (work / f"{number}.mid").write_bytes(smf([conductor, *tracks], start, div))
    return {"in": str(path), "out": [str(work / f"{number}.mscx")]}


def typeset(meta, work):
    # MuseScore 2 uses the movement as the sole title and leaves imported
    # fingerings on the notes. Lay out the title block and markings explicitly.
    number = meta["number"]
    path = work / f"{number}.mscx"
    doc = ET.parse(path)
    score = doc.find("Score")
    score.find("Style/Spatium").text = "1.54" if number in (102, 103, 128, 129) else "1.76"
    box = score.find("Staff/VBox")
    box.find("height").text = "12"
    box.find("Text/text").text = score.find("metaTag[@name='workTitle']").text
    subtitle = symbol(box, "Text")
    symbol(subtitle, "style", "Subtitle")
    symbol(subtitle, "text", score.find("metaTag[@name='movementTitle']").text)
    for tempo in score.findall(".//Tempo"):
        symbol(tempo, "offset", x="-1.5" if number >= 128 else "-0.6",
               y="-3.2" if number >= 128 else "-1.7")
    for pos in score.findall(".//Dynamic/pos"):
        pos.set("y", "9.4" if number == 102 else "8.5")
    for note in score.findall(".//Note[Fingering]"):
        pitch = int(note.find("pitch").text)
        # MuseScore's tonal pitch class counts fifths from C = 14.
        step = (int(note.find("tpc").text) - 14) * 4 % 7
        below_top_line = (3 - step + 7 * (6 - pitch // 12)) / 2
        y = -4.3 if number >= 128 else -3.7 if number == 101 else -2.6
        symbol(note.find("Fingering"), "pos", x="0.5", y=str(y - below_top_line))
    doc.write(path, encoding="utf-8", xml_declaration=True)
    return {"in": str(path), "out": [str(work / f"{number}.pdf")]}


def convert(work, jobs):
    manifest = work / "jobs.json"
    manifest.write_text(json.dumps(jobs))
    env = dict(os.environ, HOME=str(work), QT_QPA_PLATFORM="offscreen")
    subprocess.run(["mscore", "-s", "-m", "-j", str(manifest)], env=env, check=True)


if __name__ == "__main__":
    editions = {101: elise, 102: grieg_easy, 103: grieg, 104: rag_easy, 105: rag,
                128: chopin, 129: dreaming, 130: faraway}
    catalog = json.loads((ROOT / "catalog.json").read_text())
    with TemporaryDirectory() as directory:
        work = Path(directory)
        convert(work, [engrave(editions[item["number"]](), item, work) for item in catalog])
        convert(work, [typeset(item, work) for item in catalog])
        for n in editions:
            for ext in ("pdf", "mid"):
                name = f"{n}.{ext}"
                (ROOT / name).write_bytes((work / name).read_bytes())
