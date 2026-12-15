package media

import (
	"math"
	"slices"
)

// Each contour belongs to a particular Mutopia MIDI, including its treatment
// of repeats. Times are milliseconds. The pulse is expressed in notated beats
// per minute (eighth notes in Handel's first minuet, quarters elsewhere).
type miniature struct {
	pulse, beats int
	contour      []dynamic
}

var miniatures = map[int]miniature{
	// Three duets. The two Petzold minuets exchange the leading voice.
	75: {140, 3, []dynamic{{0, 68}, {2800, 76}, {4950, 58}, {7200, 71}, {9970, 55},
		{10286, 65}, {14400, 75}, {19800, 56}, {20571, 76}, {24400, 63},
		{28600, 75}, {33300, 61}, {37300, 72}, {40300, 52}}},
	76: {140, 3, []dynamic{{0, 63}, {1900, 70}, {4690, 54}, {6800, 67}, {9940, 53},
		{10286, 64}, {15429, 73}, {20200, 56}, {21600, 69}, {27300, 56},
		{31200, 71}, {35900, 58}, {38500, 67}, {40300, 49}}},
	1770: {60, 3, []dynamic{{0, 68}, {6000, 73}, {11000, 57}, {15100, 66}, {22800, 50},
		{24000, 60}, {30700, 72}, {35100, 56}, {39500, 71}, {47000, 55},
		{48000, 68}, {54000, 75}, {59000, 56}, {63500, 70}, {70400, 51}}},
	// The anonymous minuets from Anna Magdalena Bach's notebook.
	74: {120, 3, []dynamic{{0, 63}, {3100, 73}, {5800, 55}, {9300, 68}, {11900, 57},
		{15100, 74}, {17600, 52}, {18500, 67}, {22600, 58}, {25400, 73},
		{29700, 56}, {34900, 74}, {37800, 57}, {40100, 70}, {43000, 60},
		{45000, 72}, {47500, 50}}},
	77: {125, 3, []dynamic{{0, 67}, {1450, 73}, {2780, 58}, {4420, 68}, {5650, 56},
		{7300, 72}, {11100, 52}, {11520, 63}, {14900, 70}, {20500, 72},
		{22100, 50}, {23040, 61}, {28800, 74}, {32600, 58}, {35500, 73},
		{39600, 57}, {44200, 70}, {45500, 53}, {46800, 68}, {51800, 60},
		{54200, 72}, {56800, 51}}},
	// Handel's two dances use different beats. Keep the chords in the
	// second movement transparent, with more weight on the highest note.
	157: {120, 3, []dynamic{{0, 65}, {3600, 74}, {6100, 54}, {8700, 67}, {12200, 55},
		{13900, 70}, {17700, 59}, {20900, 75}, {25100, 54}}},
	158: {72, 3, []dynamic{{0, 64}, {4300, 70}, {9700, 55}, {10200, 67}, {15000, 72},
		{18400, 53}, {20000, 60}, {23800, 67}, {28700, 54}, {32400, 69},
		{39000, 56}, {42500, 71}, {48700, 54}, {51400, 61}, {56500, 71},
		{59200, 60}, {61000, 68}, {62500, 56}}},
	// Musette. Let the moving line rise above the repeated octaves.
	79: {120, 2, []dynamic{{0, 69}, {1200, 63}, {2450, 75}, {3800, 58},
		{4500, 68}, {6000, 72}, {7400, 52}, {8000, 62}, {10300, 74}, {12100, 60},
		{14400, 72}, {16600, 61}, {17700, 76}, {19500, 54}}},
	// Czerny marks a crescendo from bar 3 and forte at bar 5.
	2060: {110, 4, []dynamic{{0, 60}, {1550, 66}, {4000, 55}, {4364, 57},
		{8727, 80}, {10500, 78}, {13091, 85}, {14700, 73}, {16364, 82}}},
}

// PerformClassical applies only at demo seeding, never to seller uploads.
// The source download, attacks, releases, hand assignments and practice
// boundaries stay intact for all of the editions.
func PerformClassical(mutopia int, result Result) Result {
	if mutopia == 504 || mutopia == 354 {
		return performSchumann(mutopia, result)
	}
	if mutopia == 468 {
		return performChopinPrelude(result)
	}
	if mutopia == 937 || mutopia == 1727 {
		return performFinale(mutopia, result)
	}
	part, ok := miniatures[mutopia]
	if !ok {
		return voiceClassical(mutopia, result)
	}
	result.Full.Events = slices.Clone(result.Full.Events)
	for i := range result.Full.Events {
		e := &result.Full.Events[i]
		if e.Type != "noteOn" {
			continue
		}
		beat := float64(e.AtMs*part.pulse) / 60000
		accent := 2*math.Cos(2*math.Pi*beat) + 2*math.Cos(2*math.Pi*beat/float64(part.beats))
		level := strength(part.contour, e.AtMs) + int(math.Round(accent))
		if e.Channel == 1 {
			level -= 10
			if mutopia == 79 {
				level -= 4
			}
			// In Anh. 116 the second and fourth bars answer in the bass.
			bar := int(math.Round(beat*4)) / (4 * part.beats)
			if mutopia == 77 && (bar == 1 || bar == 3 || bar == 9 || bar == 11 || bar == 33 || bar == 35) {
				level += 8
			}
		} else {
			level += max(-5, min(5, (e.Note-70)/3))
		}
		e.Velocity = level
	}
	result.Preview = boundedTrack(result.Full, result.Preview.DurationMs)
	return result
}
