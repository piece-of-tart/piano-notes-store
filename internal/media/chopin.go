package media

import "slices"

// Prelude in E minor, Op. 28 No. 4, Peters 1879 (Mutopia 468).
// The export uses velocity 90 throughout. Shape the two staves separately:
// the repeated chords continue under long notes and across breaths in the
// melody. Times include the one-quarter pickup at 56 quarters per minute.
var preludeMelody = []dynamic{
	// Piano, espressivo. Lean into the upper neighbour, relax on its return.
	{0, 49}, {804, 55}, {1071, 61}, {4286, 65}, {5357, 59}, {8571, 67},
	{9643, 62}, {12857, 69}, {13929, 63}, {17143, 61}, {18214, 54},
	{21429, 59}, {22500, 55}, {25714, 62}, {26786, 57}, {30000, 63},
	{30804, 55}, {31071, 48},
	// Accent in bar 8, arch in 9, then the short grace note in 11.
	{34286, 70}, {36429, 58}, {37500, 73}, {38571, 55}, {39643, 50},
	{42857, 59}, {43929, 52}, {47020, 45}, {47143, 57},
	// The accompaniment breaks off for the solo and triplet in bar 12.
	{48214, 54}, {49286, 67}, {49821, 58}, {51429, 74}, {52143, 53},
	// Return at piano, stretto and the forte surge in bar 17.
	{52500, 56}, {55714, 61}, {56786, 58}, {60000, 67}, {61071, 63},
	{64286, 71}, {65357, 66}, {66429, 76}, {67500, 84}, {69375, 67},
	{69643, 87}, {70179, 90}, {70714, 97}, {71250, 86}, {71786, 81},
	{72857, 85}, {73393, 73}, {73929, 78}, {75000, 76}, {76071, 64},
	// Diminuendo, piano, smorzando. Three widely spaced pianissimo chords.
	{77679, 58}, {78214, 53}, {81306, 43}, {81429, 57}, {82500, 52},
	{86518, 60}, {86786, 57}, {90000, 53}, {91071, 49}, {94286, 46},
	{95357, 43}, {99643, 39}, {101786, 41}, {103929, 36},
}

var preludeChords = []dynamic{
	{1071, 35}, {4800, 32}, {7500, 37}, {12500, 41}, {18000, 34},
	{22200, 32}, {26000, 37}, {31071, 33}, {34286, 39}, {35893, 34},
	{37500, 42}, {39643, 32}, {42857, 36}, {43929, 31}, {48214, 36},
	{52500, 32}, {61071, 36}, {65357, 43}, {67500, 51}, {69107, 46},
	{69643, 63}, {70714, 66}, {73929, 54}, {76071, 44}, {78214, 32},
	{82500, 30}, {86786, 36}, {91071, 31}, {95357, 28},
	{99643, 26}, {101786, 27}, {103929, 25},
}

func performChopinPrelude(result Result) Result {
	result.Full.Events = slices.Clone(result.Full.Events)
	events := result.Full.Events
	var previous []int
	for len(events) > 0 {
		at := events[0].AtMs
		n := 0
		var chord []int
		for n < len(events) && events[n].AtMs == at {
			e := &events[n]
			if e.Type == "noteOn" {
				if e.Channel == 0 {
					e.Velocity = strength(preludeMelody, at)
				} else {
					chord = append(chord, e.Note)
				}
			}
			n++
		}
		if len(chord) > 0 {
			// A gentle half-bar pulse under the repeated eighth notes.
			level := strength(preludeChords, at)
			if at < 95357 {
				eighth := (at*112 + 30000) / 60000
				// The first full bar begins two eighth notes into the file.
				level += [8]int{2, -1, 0, -2, 1, -1, 0, -2}[(eighth+6)%8]
			}
			bass, top := slices.Min(chord), slices.Max(chord)
			for i := range events[:n] {
				e := &events[i]
				if e.Type != "noteOn" || e.Channel != 1 {
					continue
				}
				voice := level
				if e.Note == bass {
					voice += 2
				} else if e.Note < top {
					voice -= 3
				}
				// Let each chromatic change emerge briefly from the common
				// tones. Keep the final broad chords quiet, including the bass.
				if at < 95357 && !slices.Contains(previous, e.Note) &&
					(slices.Contains(previous, e.Note-1) || slices.Contains(previous, e.Note+1)) {
					voice += 5
				}
				e.Velocity = voice
			}
			previous = chord
		}
		events = events[n:]
	}
	result.Preview = boundedTrack(result.Full, result.Preview.DurationMs)
	return result
}
