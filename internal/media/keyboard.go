package media

import "piano/contracts"

// Keyboard reports keys with a positive sounding interval on the playback
// clock. A release at the same millisecond can still ring under the pedal.
func (t Track) Keyboard() *contracts.Keyboard {
	type key struct {
		start, held int
	}
	var keys [16][128]key
	var pedal [16]bool
	low, high := 128, -1
	release := func(ch, note, at int) {
		k := &keys[ch][note]
		if k.start > 0 && k.start <= at {
			low, high = min(low, note), max(high, note)
		}
		k.start = 0
	}
	for _, e := range t.Events {
		if e.AtMs >= t.DurationMs {
			break
		}
		ch := e.Channel
		switch e.Type {
		case "sustain":
			if pedal[ch] && e.Value < 64 {
				for note := range keys[ch] {
					if keys[ch][note].held == 0 {
						release(ch, note, e.AtMs)
					}
				}
			}
			pedal[ch] = e.Value >= 64
		case "noteOn", "noteOff":
			k := &keys[ch][e.Note]
			if e.Type == "noteOn" && e.Velocity > 0 {
				if k.start == 0 {
					k.start = e.AtMs + 1 // zero marks an inactive key
				}
				k.held++
			} else if k.held > 0 {
				k.held--
				if k.held == 0 && !pedal[ch] {
					release(ch, e.Note, e.AtMs)
				}
			}
		}
	}
	for ch := range keys {
		for note := range keys[ch] {
			release(ch, note, t.DurationMs)
		}
	}
	if low > high {
		return nil
	}
	return &contracts.Keyboard{Low: low, High: high}
}
