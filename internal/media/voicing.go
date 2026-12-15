package media

import "slices"

// The export level is often an engraver's default (even 127 throughout).
// Choose a melodic centre, how far the bass sits below it, and how much
// to draw back or press forward at the close, in MIDI velocity units.
type voicing struct{ centre, bassGap, ending int }

var (
	lyrical      = voicing{63, 15, -12}
	counterpoint = voicing{69, 5, -4}
	dance        = voicing{72, 10, 1}
	allegro      = voicing{77, 11, 5}
	march        = voicing{82, 8, 7}
	ragtime      = voicing{79, 10, 4}
)

// The profiles apply to these Mutopia IDs only, even when another edition
// of the same work also has a constant velocity.
var voicingProfiles = map[int]voicing{
	// Songs, slow movements and character pieces.
	931: lyrical, 2080: lyrical, 1778: lyrical, 2155: lyrical, 1741: lyrical,
	295: lyrical, 1777: lyrical, 535: lyrical, 1779: lyrical, 414: lyrical,
	372: lyrical, 1628: lyrical, 912: lyrical, 1744: lyrical, 956: lyrical,
	// Bach's keyboard preludes and fugue, Mozart's Gigue.
	550: counterpoint, 538: counterpoint, 561: counterpoint, 596: counterpoint,
	562: counterpoint, 1496: counterpoint, 1791: counterpoint, 239: counterpoint,
	// Dances and short, lightly articulated pieces.
	1014: dance, 154: dance, 1023: dance, 1016: dance, 1612: dance,
	2156: dance, 151: dance, 186: dance, 1613: dance, 1013: dance,
	904: dance, 1615: dance, 161: dance, 487: dance, 98: dance,
	777: dance, 211: dance, 407: dance,
	// Sonata movements, études and impromptus.
	1379: allegro, 914: allegro, 1551: allegro, 926: allegro, 299: allegro,
	296: allegro, 913: allegro, 776: allegro, 1192: allegro, 1552: allegro,
	// Marches, Thunder and Lightning, Wedding Day and Joplin's rags.
	1806: march, 1614: march, 610: march, 781: march,
	263: ragtime, 23: ragtime, 335: ragtime, 465: ragtime, 275: ragtime,
	// Черни, соч. 821 № 2 … Черни, соч. 821 № 19
	2066: lyrical, 2068: lyrical, 2072: lyrical, 2076: allegro, 2077: allegro, 2079: allegro,
	2082: allegro, 2083: allegro,
	// Гендель, Увертюра соль минор … Гендель, Менуэт ля минор (Трио)
	149: march, 150: dance, 152: allegro, 153: counterpoint, 155: allegro, 156: counterpoint,
	160: allegro, 162: lyrical, 163: dance, 164: lyrical, 165: lyrical, 166: dance,
	167: dance, 168: dance,
	// Бах, инвенция № 2 … Бах, инвенция № 15
	58: counterpoint, 70: counterpoint, 67: counterpoint, 55: counterpoint, 73: counterpoint, 61: counterpoint,
	62: counterpoint, 71: counterpoint, 59: counterpoint, 72: counterpoint, 68: counterpoint,
	// Бах, BWV 994 … Бах, BWV 691
	66: dance, 69: counterpoint, 63: counterpoint, 1010: lyrical, 1616: counterpoint,
	// Соната соль мажор, Hob. XVI:27. I. Allegro con brio … Соната № 25. III. Vivace
	185: allegro, 187: allegro, 210: dance, 212: allegro, 955: allegro, 957: allegro,
	// Шуберт, D 935 № 1 … Шуберт, D 935 № 4
	1194: allegro, 1195: lyrical, 1721: lyrical, 1689: allegro,
	// Шопен, соч. 25 № 2
	757: allegro,
	// Бетховен, соната № 6, I … Бетховен, соната № 27, II
	992: allegro, 993: dance, 994: allegro, 1137: lyrical, 1161: allegro, 906: allegro,
	// Фуга, BWV 848 … Фуга, BWV 862
	569: counterpoint, 988: counterpoint, 563: counterpoint, 597: counterpoint, 545: counterpoint, 546: counterpoint,
	963: counterpoint, 964: counterpoint, 806: counterpoint, 805: counterpoint, 1045: counterpoint, 1375: counterpoint,
	// Бетховен, соната № 1, I … Бетховен, WoO 78
	1211: allegro, 1276: dance, 1277: allegro, 778: allegro, 779: allegro, 1509: allegro,
	1022: allegro, 939: counterpoint, 934: march, 1024: allegro,
	// Гендель, HWV 584 … Моцарт, KV 153
	169: counterpoint, 139: dance, 177: lyrical, 804: allegro, 2164: dance, 989: lyrical,
	424: counterpoint,
}

// Broader dynamic landmarks, in milliseconds on the source performance.
// These replace the profile centre and ending, retaining the local phrasing.
var voicingCurves = map[int][]dynamic{
	// Chopin Op. 25 No. 2. Follow the printed swells into the forte in
	// bar 43, return to sempre piano and taper off at the final pp.
	757: {{0, 55}, {2600, 69}, {7500, 53}, {12000, 67}, {16340, 54},
		{18480, 53}, {19550, 67}, {20700, 54}, {24000, 66}, {30000, 55},
		{33300, 70}, {36700, 53}, {37768, 55}, {41000, 65}, {45500, 85},
		{47600, 55}, {49800, 64}, {54200, 51}, {59600, 55}, {65700, 60},
		{67500, 69}, {69400, 50}, {73700, 49}, {75000, 41}, {79080, 40}},
	// Bach, Invention 15. Ease back for the entries on the second page
	// (bar 14), then bring both voices forward into the final cadence.
	68: {{0, 68}, {6857, 73}, {13714, 66}, {22857, 77}, {29714, 61},
		{36571, 72}, {43429, 78}, {50286, 57}},
	// Für Elise. Let the repeated bass build into the last return.
	931: {{0, 55}, {5400, 66}, {10000, 54}, {16500, 70}, {24800, 53},
		{31500, 68}, {41100, 75}, {49700, 56}, {55000, 65}, {60000, 54},
		{66800, 68}, {74500, 50}, {76250, 67}, {81250, 76}, {86100, 62},
		{91250, 81}, {96250, 71}, {102000, 78}, {109500, 48}, {115000, 61},
		{120000, 50}, {126250, 63}, {130000, 42}},
	// Clair de lune. Leave room for the flowing middle and fade to the
	// last chord. Nine eighths per bar, quarter = 60 in this edition.
	1778: {{0, 46}, {13500, 55}, {27000, 45}, {40500, 59}, {58500, 48},
		{72000, 64}, {85500, 56}, {99000, 69}, {112500, 44}, {117000, 49},
		{139500, 62}, {153000, 54}, {175500, 72}, {184500, 81}, {198000, 70},
		{216000, 52}, {225000, 44}, {243000, 55}, {256500, 48}, {270000, 58},
		{288000, 46}, {301500, 53}, {315000, 42}, {319500, 37}},
	// March of the Wooden Soldiers. Alternate the eight-bar calls and replies.
	1806: {{0, 74}, {3429, 82}, {6000, 76}, {6857, 68}, {10286, 78}, {12857, 67},
		{13714, 81}, {17143, 89}, {19714, 76}, {20571, 72}, {24000, 83}, {26571, 72},
		{27429, 79}, {30857, 86}, {33429, 74}, {34286, 68}, {38571, 80}, {40286, 88}},
	// Pathétique I. The Grave interrupts the Allegro twice.
	299: {{0, 88}, {2500, 51}, {7273, 92}, {9773, 55}, {14545, 93},
		{17045, 55}, {30000, 78}, {43000, 91}, {58000, 69}, {70600, 55},
		{72727, 68}, {89000, 87}, {101500, 64}, {120000, 80}, {139000, 66},
		{160000, 89}, {176894, 95}, {179394, 49}, {184166, 87}, {186666, 55},
		{191439, 80}, {193939, 52}, {206000, 71}, {234000, 91}, {255000, 59},
		{274000, 86}, {290000, 67}, {318000, 86}, {336818, 93}, {340151, 47},
		{347424, 57}, {354697, 46}, {364015, 63}, {375075, 96}},
}

// These five rags start on the beat and keep a constant quarter-note pulse.
var ragBPM = map[int]int{263: 72, 23: 120, 335: 80, 465: 72, 275: 66}

type pianoChord struct {
	events              []Event
	soprano, bass, size int
}

// Work on entire timestamps so file order never decides which voice leads.
// A moving inner note underneath a held melody stays in the background.
func pianoChords(events []Event, treble int) []pianoChord {
	var chords []pianoChord
	var held [128]int
	for len(events) > 0 {
		c := pianoChord{soprano: -1, bass: 128}
		n := 0
		for n < len(events) && events[n].AtMs == events[0].AtMs {
			e := events[n]
			n++
			switch e.Type {
			case "noteOn":
				c.size++
				if e.Channel <= treble {
					held[e.Note]++
					c.soprano = max(c.soprano, e.Note)
				} else {
					c.bass = min(c.bass, e.Note)
				}
			case "noteOff":
				if e.Channel <= treble {
					held[e.Note]--
				}
			}
		}
		if c.size > 0 {
			c.events = events[:n]
			if slices.ContainsFunc(held[c.soprano+1:], func(n int) bool { return n > 0 }) {
				c.soprano = -1
			}
			chords = append(chords, c)
		}
		events = events[n:]
	}
	return chords
}

// Follow the local melodic contour. A crest rises above its neighbours,
// a long space lets the line breathe. Interpolate through accompanying
// notes instead of restarting a crescendo for each arpeggio or chord.
func melodicContour(chords []pianoChord) []dynamic {
	type onset struct{ at, pitch int }
	var line []onset
	for _, c := range chords {
		if c.soprano >= 0 {
			line = append(line, onset{c.events[0].AtMs, c.soprano})
		}
	}
	curve := make([]dynamic, len(line))
	for i, note := range line {
		near := line[max(0, i-6):min(len(line), i+7)]
		sum := 0
		for _, other := range near {
			sum += other.pitch
		}
		lift := max(-7, min(7, note.pitch-sum/len(near)))
		if i+1 < len(line) && line[i+1].at-note.at > 900 {
			lift -= 3
		}
		if i > 0 && note.at-line[i-1].at > 900 {
			lift += 2
		}
		curve[i] = dynamic{note.at, lift}
	}
	return curve
}

func voiceClassical(mutopia int, result Result) Result {
	part, ok := voicingProfiles[mutopia]
	if !ok {
		return result
	}
	velocity, treble := 0, 16
	for _, e := range result.Full.Events {
		if e.Type == "noteOn" {
			if e.Velocity == 0 || velocity != 0 && velocity != e.Velocity {
				return result // preserve a new export with its own dynamics
			}
			velocity, treble = e.Velocity, min(treble, e.Channel)
		}
	}
	if velocity == 0 {
		return result
	}
	// In the four-channel Schubert impromptus, 1 and 2 share the upper staff.
	if mutopia == 1192 || mutopia == 1194 || mutopia == 1552 {
		treble = 2
	}
	events := slices.Clone(result.Full.Events)
	chords := pianoChords(events, treble)
	contour := melodicContour(chords)
	if len(contour) == 0 {
		return result
	}
	last := chords[len(chords)-1].events[0].AtMs
	for _, c := range chords {
		at := c.events[0].AtMs
		level := part.centre + part.ending*max(0, 2000-(last-at))/2000
		if curve := voicingCurves[mutopia]; len(curve) > 0 {
			level = strength(curve, at)
		}
		level += strength(contour, at) - min(5, c.size-1)
		// Narrow the distances in pianissimo so the bass and the middle
		// voices still have room to move under an already quiet melody.
		gap := min(part.bassGap, max(3, (level-25)/2))
		for i := range c.events {
			e := &c.events[i]
			if e.Type != "noteOn" {
				continue
			}
			touch := level
			switch {
			case e.Channel <= treble && e.Note == c.soprano:
				if bpm := ragBPM[mutopia]; bpm > 0 && (at*bpm*4+30000)/60000%4 != 0 {
					touch += 3 // syncopation over the steady bass
				}
			case e.Channel > treble && e.Note == c.bass:
				touch -= gap
			default:
				touch -= gap + min(7, max(2, (level-25)/3))
			}
			e.Velocity = max(25, min(99, touch))
		}
	}
	result.Full.Events = events
	result.Preview = boundedTrack(result.Full, result.Preview.DurationMs)
	return result
}
