package media

import (
	"math"
	"sort"
)

// PerformDemo voices the 32-bar A A' B A” scores from seed/editions/scores/compose.py.
// Only seed calls this. Downloads and seller-supplied performances retain the
// original MIDI, even when a seller uploads a copy of an embedded score.
func PerformDemo(result Result) Result {
	const bars = 32
	var density [bars]struct{ attacks, melody int }
	duration := result.Full.DurationMs
	played := Track{DurationMs: duration}
	// Track 0 is a continuous, single-note melody. On simultaneous attacks
	// parseMIDI preserves file order, so its next key always arrives first.
	// This also works where the pitch ranges of the two hands overlap.
	melody, previous := -1, -1
	for _, e := range result.Full.Events {
		position := bars * float64(e.AtMs) / float64(duration)
		// Lean into the middle of each four-bar phrase and ease back at
		// its end. Both hands follow the same clock, without cumulative drift.
		arch := -math.Cos(math.Pi * position / 2)
		delay := int(math.Round(-11*arch + 4*math.Sin(2*math.Pi*position)))
		if e.AtMs == 0 {
			delay = 0
		}
		if e.Type == "noteOn" {
			// Allow one millisecond for rounding ticks at bar boundaries.
			bar := (e.AtMs + 1) * bars / duration
			beat := &density[bar]
			downbeat := math.Abs(position-float64(bar)) < 0.001
			beat.attacks++
			if melody < 0 {
				melody = e.Note
				beat.melody++
				e.Velocity += 11 + int(math.Round(4*arch))
				if previous >= 0 {
					e.Velocity += max(-2, min(2, (melody-previous)/2))
				}
				if downbeat {
					e.Velocity += 3
					delay += 6 // Settle the bass just before the melody.
				}
				previous = melody
			} else {
				e.Velocity += -13 + int(math.Round(2*arch))
				if downbeat {
					e.Velocity += 5
				}
			}
		} else {
			if e.Note == melody {
				melody = -1
			}
			delay -= 5 // Leave room to rearticulate a repeated key.
		}
		e.AtMs = max(0, min(duration, e.AtMs+delay))
		played.Events = append(played.Events, e)
	}

	// One harmony per bar. Clear the pedal more often for moving voices
	// and scales, and leave a dry gap across every change of harmony.
	for bar, beat := range density {
		changes := 1
		if beat.melody >= 7 {
			changes = 4
		} else if beat.attacks >= 8 || beat.melody >= 4 {
			changes = 2
		}
		for i := range changes {
			start := (bar*changes + i) * duration / (bars * changes)
			end := (bar*changes + i + 1) * duration / (bars * changes)
			played.Events = append(played.Events,
				Event{Type: "sustain", Value: 127, AtMs: start + 45},
				Event{Type: "sustain", AtMs: end - 65},
			)
		}
	}
	sort.SliceStable(played.Events, func(i, j int) bool {
		return played.Events[i].AtMs < played.Events[j].AtMs
	})
	result.Full = played
	result.Preview = boundedTrack(played, result.Preview.DurationMs)
	return result
}
