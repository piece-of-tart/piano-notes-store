package media

import (
	"bytes"
	"encoding/binary"
	"errors"
	"sort"
)

const (
	MaxMIDIBytes  = 2 << 20
	MaxDurationMs = 15 * 60 * 1000
	maxEvents     = 100_000
)

type Track struct {
	DurationMs int     `json:"durationMs"`
	Events     []Event `json:"events"`
}

type Event struct {
	AtMs     int    `json:"atMs"`
	Type     string `json:"type"`
	Channel  int    `json:"channel"`
	Note     int    `json:"note"`
	Velocity int    `json:"velocity"`
	Value    int    `json:"value"`
}

var errMIDI = errors.New("повреждён MIDI-файл: проверьте дорожки и события")

type timed struct {
	tick  uint64
	tempo uint64
	event Event
}

// A variable length quantity in a Standard MIDI File has 1–4 bytes.
func vlq(r *bytes.Reader) (int, error) {
	value := 0
	for range 4 {
		b, err := r.ReadByte()
		if err != nil {
			break
		}
		value = (value << 7) | int(b&0x7f)
		if b < 0x80 {
			return value, nil
		}
	}
	return 0, errMIDI
}

func parseTrack(data []byte, out *[]timed, budget *int) error {
	r := bytes.NewReader(data)
	var tick uint64
	var status byte
	for r.Len() > 0 {
		if *budget == 0 {
			return errors.New("в MIDI больше 100 000 событий")
		}
		*budget--
		delta, err := vlq(r)
		if err != nil {
			return err
		}
		tick += uint64(delta)
		b, err := r.ReadByte()
		if err != nil {
			return errMIDI
		}
		if b >= 0x80 {
			status = b
		} else {
			if status == 0 {
				return errMIDI
			}
			r.UnreadByte()
		}
		// Both meta-events and SysEx cancel running status.
		if status >= 0xf0 {
			kind := -1
			switch status {
			case 0xff:
				typ, err := r.ReadByte()
				if err != nil || typ >= 128 {
					return errMIDI
				}
				kind = int(typ)
			case 0xf0, 0xf7:
			default:
				return errMIDI
			}
			status = 0
			length, err := vlq(r)
			if err != nil || length > r.Len() {
				return errMIDI
			}
			switch kind {
			case 0x2f:
				if length != 0 || r.Len() != 0 {
					return errMIDI
				}
				// A trailing rest contributes to the total duration.
				*out = append(*out, timed{tick: tick})
				return nil
			case 0x51:
				if length != 3 {
					return errMIDI
				}
				p := data[len(data)-r.Len():]
				tempo := uint64(p[0])<<16 | uint64(p[1])<<8 | uint64(p[2])
				if tempo == 0 {
					return errMIDI
				}
				*out = append(*out, timed{tick: tick, tempo: tempo})
			}
			r.Seek(int64(length), 1)
			continue
		}
		key, err := r.ReadByte()
		if err != nil || key >= 128 {
			return errMIDI
		}
		kind := status & 0xf0
		if kind == 0xc0 || kind == 0xd0 {
			continue
		}
		val, err := r.ReadByte()
		if err != nil || val >= 128 {
			return errMIDI
		}
		e := Event{Channel: int(status & 0xf)}
		switch {
		case kind == 0x90 && val > 0:
			e.Type, e.Note, e.Velocity = "noteOn", int(key), int(val)
		case kind == 0x80 || kind == 0x90:
			e.Type, e.Note = "noteOff", int(key)
		case kind == 0xb0 && key == 64:
			e.Type, e.Value = "sustain", int(val)
		default:
			continue
		}
		*out = append(*out, timed{tick: tick, event: e})
	}
	return errMIDI // Missing End of Track
}

func parseMIDI(data []byte) (Track, error) {
	if len(data) > MaxMIDIBytes {
		return Track{}, errors.New("размер MIDI превышает 2 МиБ")
	}
	if len(data) < 14 || string(data[:4]) != "MThd" {
		return Track{}, errMIDI
	}
	u16, u32 := binary.BigEndian.Uint16, binary.BigEndian.Uint32
	h := uint64(u32(data[4:]))
	if h < 6 || h+8 > uint64(len(data)) {
		return Track{}, errMIDI
	}
	format, n, ppq := u16(data[8:]), u16(data[10:]), u16(data[12:])
	if format > 1 || ppq == 0 || ppq >= 0x8000 {
		return Track{}, errors.New("поддерживаются MIDI типа 0 и 1 с делением времени PPQ")
	}
	if n == 0 || (format == 0 && n != 1) {
		return Track{}, errMIDI
	}
	if n > 128 {
		return Track{}, errors.New("поддерживается до 128 дорожек MIDI")
	}
	data = data[8+h:]
	var all []timed
	budget := maxEvents
	for range n {
		if len(data) < 8 || string(data[:4]) != "MTrk" {
			return Track{}, errMIDI
		}
		size := uint64(u32(data[4:]))
		data = data[8:]
		if size > uint64(len(data)) {
			return Track{}, errMIDI
		}
		if err := parseTrack(data[:size], &all, &budget); err != nil {
			return Track{}, err
		}
		data = data[size:]
	}
	if len(data) > 0 {
		return Track{}, errMIDI
	}
	sort.SliceStable(all, func(i, j int) bool { return all[i].tick < all[j].tick })
	// Keep an exact clock in microseconds * PPQ. Rounding each delta would
	// accumulate timing errors across long scores and tempo changes.
	tempo := uint64(500000)
	denom := 1000 * uint64(ppq)
	var prev, clock uint64
	var track Track
	audible := false
	for _, t := range all {
		delta := t.tick - prev
		if delta > (MaxDurationMs*denom-clock)/tempo {
			return Track{}, errors.New("длительность MIDI превышает 15 минут")
		}
		clock += delta * tempo
		prev = t.tick
		track.DurationMs = int((clock + denom/2) / denom)
		if t.tempo > 0 {
			tempo = t.tempo
		}
		if t.event.Type != "" {
			t.event.AtMs = track.DurationMs
			audible = audible || t.event.Type == "noteOn"
			track.Events = append(track.Events, t.event)
		}
	}
	if !audible || track.DurationMs < 4 {
		return Track{}, errors.New("в MIDI нет пьесы для прослушивания")
	}
	return track, nil
}

// boundedTrack creates an independent public event stream. No future note,
// duration or controller data from the private track is retained in it.
func boundedTrack(track Track, duration int) Track {
	result := Track{DurationMs: duration, Events: []Event{}}
	var pedal [16]bool
	var active [16][128]int
	for _, e := range track.Events {
		if e.AtMs >= duration {
			break
		}
		result.Events = append(result.Events, e)
		switch e.Type {
		case "sustain":
			pedal[e.Channel] = e.Value >= 64
		case "noteOn":
			active[e.Channel][e.Note]++
		case "noteOff":
			if active[e.Channel][e.Note] > 0 {
				active[e.Channel][e.Note]--
			}
		}
	}
	for ch := range pedal {
		if pedal[ch] {
			result.Events = append(result.Events, Event{AtMs: duration, Channel: ch, Type: "sustain"})
		}
		for note, count := range active[ch] {
			for range count {
				result.Events = append(result.Events, Event{AtMs: duration, Channel: ch, Type: "noteOff", Note: note})
			}
		}
	}
	return result
}

// The player requires a positive-length note. An initial rest longer than the
// preview would otherwise produce a published edition with a broken player.
func hasSound(fragment Track) bool {
	var started [16][128]int
	for _, e := range fragment.Events {
		key := &started[e.Channel][e.Note]
		switch e.Type {
		case "noteOn":
			*key = e.AtMs + 1
		case "noteOff":
			if *key != 0 && *key <= e.AtMs {
				return true
			}
			*key = 0
		}
	}
	return false
}
