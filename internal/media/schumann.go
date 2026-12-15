package media

import "slices"

// Kinderszenen, Op. 15, Leichte Stucke (1900), Mutopia 504 and 354.
// Both source MIDI files have velocity 127 on every attack. These are
// interpretive dynamics on their existing clocks, one pass without repeats.
var dreaming = []dynamic{
	// Quarter pickup, two rising arches and the first ritardando.
	{0, 49}, {936, 58}, {3614, 51}, {5757, 67}, {6293, 64}, {9507, 53},
	{10579, 49}, {12186, 59}, {12721, 49}, {14329, 60}, {14864, 51},
	{17007, 47}, {18079, 57}, {20757, 52}, {22900, 73}, {23436, 69},
	{26114, 58}, {27186, 70}, {27721, 52}, {28793, 62}, {30936, 54},
	{32037, 57}, {33000, 45}, {35479, 43},
	// The second four-bar answer starts higher and crests in bar 14.
	{36336, 55}, {39201, 48}, {41344, 63}, {44558, 56}, {45630, 65},
	{49380, 52}, {50987, 47}, {53130, 51}, {53665, 60}, {56344, 54},
	{58487, 77}, {61701, 66}, {62773, 73}, {64380, 65}, {66523, 58},
	{69801, 48}, {71000, 42},
	// Return at bar 17, broad chord under the fermata in bar 22, then piano.
	{71218, 54}, {74057, 48}, {76200, 64}, {79950, 50}, {81021, 46},
	{82629, 56}, {83164, 47}, {84771, 57}, {85307, 49}, {87450, 44},
	{88521, 53}, {91200, 50}, {93343, 69}, {93878, 64}, {96486, 55},
	{98153, 56}, {98730, 47}, {100530, 53}, {103112, 48}, {105206, 39},
}

var distantLands = []dynamic{
	// Let each pair of bars finish more softly than its opening leap.
	{0, 54}, {833, 64}, {2292, 55}, {2500, 49}, {3333, 52}, {4167, 61},
	{5625, 52}, {5833, 47}, {6667, 57}, {7500, 67}, {9167, 53}, {10000, 56},
	{10833, 61}, {11667, 48}, {13056, 42},
	// Paired voices in bars 9–12. Lean into the fermata, then start afresh.
	{13333, 57}, {14167, 62}, {15000, 55}, {15833, 64}, {16667, 56},
	{17500, 65}, {18333, 54}, {19167, 60}, {20000, 51}, {21667, 58},
	{22500, 68}, {23125, 55}, {23333, 52}, {24167, 61}, {25833, 47},
	{26667, 50}, {27500, 60}, {29167, 46}, {30000, 53}, {30833, 63},
	{32500, 48}, {33333, 52}, {34167, 55}, {35000, 43}, {36667, 36},
}

// The upper staff also carries the last note of each triplet in Op. 15
// No. 1. A new inner voice under a sustained melody must not take its place.
// Inspect the whole timestamp so simultaneous attacks and releases commute.
func schumannSoprano(track Track) map[int]int {
	melody := make(map[int]int)
	var held [128]int
	for events := track.Events; len(events) > 0; {
		at := events[0].AtMs
		top := -1
		for len(events) > 0 && events[0].AtMs == at {
			e := events[0]
			events = events[1:]
			if e.Channel != 0 {
				continue
			}
			switch e.Type {
			case "noteOn":
				held[e.Note]++
				top = max(top, e.Note)
			case "noteOff":
				held[e.Note]--
			}
		}
		if top >= 0 && !slices.ContainsFunc(held[top+1:], func(n int) bool { return n > 0 }) {
			melody[at] = top
		}
	}
	return melody
}

func performSchumann(mutopia int, result Result) Result {
	curve := dreaming
	if mutopia == 354 {
		curve = distantLands
	}
	melody := schumannSoprano(result.Full)
	bass := map[int]int{}
	for _, e := range result.Full.Events {
		if e.Type == "noteOn" && e.Channel == 1 {
			if key, ok := bass[e.AtMs]; !ok || key > e.Note {
				bass[e.AtMs] = e.Note
			}
		}
	}
	result.Full.Events = slices.Clone(result.Full.Events)
	for i := range result.Full.Events {
		e := &result.Full.Events[i]
		if e.Type != "noteOn" {
			continue
		}
		level := strength(curve, e.AtMs)
		switch {
		case e.Channel == 0 && melody[e.AtMs] == e.Note:
			e.Velocity = level
		case e.Channel == 1 && bass[e.AtMs] == e.Note && melody[e.AtMs] != 0:
			e.Velocity = level - 14
		default:
			// A smooth strand across the two hands. Narrow the dynamic
			// range of these inner notes under the melody's longer arcs.
			e.Velocity = 33 + (level-48)/2
		}
	}
	result.Preview = boundedTrack(result.Full, result.Preview.DurationMs)
	return result
}
