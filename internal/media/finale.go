package media

import (
	"math"
	"slices"
)

// These two public-domain engravings export every attack at velocity 127,
// including Chopin's sotto voce. The curves are Pianoforma interpretations
// of their printed dynamics on the original, unfolded millisecond timeline.
type dynamic struct{ at, velocity int }

var appassionata = []dynamic{
	{0, 98}, {4020, 94}, {4240, 59}, {7600, 55}, {11200, 87}, {15100, 80}, {16100, 45},
	{23300, 57}, {34900, 69}, {41200, 58}, {47500, 77}, {52300, 61}, {65800, 85},
	{72500, 57}, {81800, 80}, {84300, 62}, {86500, 86}, {96200, 86}, {100300, 99},
	// Development and recapitulation. The repeat returns from page 14 to 6.
	{104500, 94}, {104776, 44}, {108300, 47}, {109200, 74}, {111940, 53},
	{124500, 70}, {133440, 87}, {140600, 60}, {150400, 86}, {159400, 50},
	{170000, 61}, {183500, 89}, {188060, 49}, {199000, 66}, {210000, 57},
	{222000, 75}, {229000, 58}, {237400, 87}, {247200, 63}, {255300, 83},
	{257000, 64}, {259700, 85}, {267760, 88}, {269550, 99}, {274900, 95},
}

// From the second ending through the accelerating transition to Presto.
var presto = []dynamic{
	{437910, 84}, {442388, 92}, {444820, 101}, {445543, 95}, {446266, 59}, {449880, 78},
	{450603, 98}, {451326, 94}, {452049, 60}, {455664, 79}, {456386, 99}, {457832, 61},
	{463615, 82}, {464338, 99}, {465061, 62}, {470840, 84}, {478800, 89}, {491800, 101},
}

var chopinFinale = []dynamic{
	{0, 50}, {6200, 55}, {13929, 48}, {15000, 71}, {16071, 48},
	{24700, 59}, {31000, 50}, {38571, 55}, {45000, 62}, {52000, 48},
	{61071, 55}, {70000, 60}, {79000, 46}, {81200, 43}, {81429, 101},
}

func strength(points []dynamic, at int) int {
	i, exact := slices.BinarySearchFunc(points, at, func(p dynamic, at int) int { return p.at - at })
	if i == len(points) {
		return points[i-1].velocity
	}
	if exact || i == 0 {
		return points[i].velocity
	}
	a, b := points[i-1], points[i]
	t := float64(at-a.at) / float64(b.at-a.at)
	return a.velocity + int(math.Round(t*float64(b.velocity-a.velocity)))
}

// performFinale applies only to the two known Mutopia source IDs at seed time.
// Do not alter the original download, note timing, pitch or pedal events.
func performFinale(mutopia int, result Result) Result {
	result.Full.Events = slices.Clone(result.Full.Events)
	for i := range result.Full.Events {
		e := &result.Full.Events[i]
		// In the Chopin file channel 1 is the upper staff and 2 the lower.
		// Use the practice player's channel convention for both note edges.
		if mutopia == 1727 {
			e.Channel--
		}
		if e.Type != "noteOn" {
			continue
		}
		at := e.AtMs
		var level int
		if mutopia == 1727 {
			level = strength(chopinFinale, at)
			// A soft pulse under the legato octave line, both hands in sync.
			level += int(math.Round(2 * math.Cos(2*math.Pi*float64(at)*112/60000)))
			if e.Channel == 1 {
				level -= 4
			}
		} else {
			switch {
			case at >= 437910:
				level = strength(presto, at)
			case at >= 274925:
				level = strength(appassionata, at-(274925-104776))
			default:
				level = strength(appassionata, at)
			}
			if e.Channel == 2 {
				level -= 6
			}
			// Shape the running figures without displacing an attack.
			level += max(-4, min(4, (e.Note-65)/6))
		}
		e.Velocity = level
	}
	result.Preview = boundedTrack(result.Full, result.Preview.DurationMs)
	return result
}
