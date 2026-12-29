package media

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"testing"
)

// Printed page starts were matched to the unfolded MIDI, including first
// and second endings. A replacement engraving requires checking both again.
func TestClassicalTurns(t *testing.T) {
	checked := map[int]struct {
		pages     int
		attacks   [2]int
		pdf, midi string
	}{
		19:  {2, [2]int{191, 148}, "55f7c9e3c63f3006f50f44eccdfb7b4f74b70cd9c606a62d377138450994a782", "6e0045d5783ff28dedcf05813074fe407ca3846e5e2a7246f2793ac5614e4851"},
		120: {4, [2]int{1460, 1023}, "7623bbcc69608c5e3dee9719bd81890ae8dd55088a6f51a25bd8234646bd6706", "a8ff24b340900baaa53e43ad575bc1857721706f0bd420425446f8b14e252420"},
		121: {16, [2]int{3629, 3621}, "f01f2da924c8a3242f785bfd0c1529b04032fbee38fc7960de6ed7fab3bff407", "cba2978986da83870f6d4a84406a9ed923adebf865f19931d629fde204c388d8"},
		122: {4, [2]int{904, 904}, "444ac71285ba0d38bdeb84e60eb01d08c9f971d629ba2b7f25a7769e632d2243", "5e6ac4bfa8fd44daf75dc09bc5097f97e0afd8e913a0aa7644b064644f4f61ce"},
		149: {2, [2]int{330, 287}, "6a522327387af9228bf695a806ecef4a2a018813135696ed90c1e2ebfe86a3e3", "af5a13a038863a2c323e11bcb6c42377187c0d4382de1cdf42be19129a328f4b"},
		153: {2, [2]int{472, 291}, "aecc1e7a39df2e10e769c4bc466e24ef100ad7208d1a1bb3fde15c988f158ef7", "e38616db5c600b23a8968b0e4c94c11a90bbc10e9e2a67d0af4aabdcf6807c44"},
		155: {2, [2]int{547, 347}, "56921cddbc1d07d1464bb218aa14d3851dde77faea5754ed7f858854815e33a6", "f1b90f1d6bebacf7efea14b67aed06759d72f016d42a7a69825fd19c8760d4cf"},
		159: {2, [2]int{327, 194}, "6af0f7d278282785a575869c87d37ee987fa50db36e9121c399bb4d89409a482", "37ecbf68509bf6d847ec25cd6f39fc9a5c0941cf99b67a5b3fa846b7a2e7fe3c"},
		160: {2, [2]int{239, 154}, "bb78d07ded06a061c8412deecb5ca35d84d4264ce87fe81c6444f66b21b3e0c0", "09d3ec7aee2059580ada07aefa32738ac06cf88e7272048c2bb0868f2a70a608"},
		163: {3, [2]int{328, 306}, "01e32e691172c3c22bca44f87127fcff60af41339d2a7380e812b70f73f3c021", "b61e1e4d4a42ca70efd0eb8a65de3ed0ca0ee9c31556354608f6caa360e78e98"},
		164: {2, [2]int{247, 248}, "c5d22101ccb251805124a3544ac3eebf30b9b7f24e4c387a53e7c2f128d1a0b3", "602579a39b5b0e13ab4740dcff36342302553dcbd3619066e678f0074890c268"},
		165: {2, [2]int{243, 200}, "5e71399f764ffdca2e7df28ffea92ad092221077eb1369e63d2208e7150e668e", "5ecc06eb04d56ea40bd4db64bfd49ac9bff523e46d134912fa5bd07aea1db1c7"},
		166: {3, [2]int{352, 382}, "a80b2cbb72f7bc624b0f20a184b741dcc35b71ffcacf117c4800968351b519f1", "8085d87bd49012a20afd59f79fd8a9864c4634b6303a7606e2e7a61b9e007542"},
		167: {2, [2]int{242, 231}, "b3002203624ab4a69976cbfa8ccfc7925c3f9a957a17a5a60e5fdc80cec2d582", "ee5e02d6a43cd9a45f6c10e3c6b3905190ed42521b1de7487fee8a98c3735eb6"},
		168: {2, [2]int{297, 301}, "9a0dd599cdea0e39ff8bff9192173a758c979034d3f7da777f4a099ee644b6ce", "07238719180171f76283756405ee43a0319226e869283bf29affb9e4c360e6f8"},
		169: {2, [2]int{226, 213}, "350b3f29d284b9a6c4aa08b84a86d65896ce10efb2e13563c7385e622d386f12", "64eed7d404ddbf668bef6a7e1d227390081e13731b9f2bf6c07792d6562eb822"},
		170: {2, [2]int{288, 280}, "c17bcc0aed2d4d0d3bdc4302c4bbc48757370ae3a21fb66de7e3a3b0f19585d2", "9f6fce0e5c6f4e8eb28c7decf45e1f1de4474771619bf22884bac12646c49a5e"},
		171: {2, [2]int{301, 263}, "d263a0db7f29e0a4c95110d53c54ba1a25a77f39e13a56b91cb998598cebf571", "e5b4dd4790ee2f2fdadca75630790a373363e1f6cb4558838e34bbad907364f1"},
		172: {3, [2]int{295, 297}, "159211c9fe3858d6adc0996fb6c0a567ec15c27f01ecfd34041486d4af156ad7", "8ef3606dc2b71c51c7c0e4438080ed641963e1a8e69d7b82aba42a04ebc5e9b9"},
		173: {2, [2]int{262, 215}, "3fdf7b44076b3306f41154da2f0920f15eb167c9379c617190bb9960d94fe1c4", "4b629b29d815d9f253600836a2801444780f20718b74892c502a044da6f85a88"},
	}
	data, err := os.ReadFile("../../web/src/reader/classicalTurns.json")
	if err != nil {
		t.Fatal(err)
	}
	var tables []struct {
		Number int
		Turns  [][2]int
	}
	if err := json.Unmarshal(data, &tables); err != nil {
		t.Fatal(err)
	}
	pieces := Classics()
	for _, table := range tables {
		n := table.Number
		want, ok := checked[n]
		if !ok {
			t.Fatalf("unverified or duplicate timing for %d", n)
		}
		delete(checked, n)
		i := slices.IndexFunc(pieces, func(d Demo) bool { return d.Number == n })
		if i < 0 {
			t.Fatalf("no edition %d", n)
		}
		d := pieces[i]
		if fmt.Sprintf("%x", sha256.Sum256(d.PDF)) != want.pdf || fmt.Sprintf("%x", sha256.Sum256(d.MIDI)) != want.midi {
			t.Fatalf("%d: check printed repeats, page turns and performance against the new edition", n)
		}
		raw, err := parseMIDI(d.MIDI)
		if err != nil {
			t.Fatal(err)
		}
		in := Result{Full: boundedTrack(raw, raw.DurationMs), Preview: boundedTrack(raw, 30000)}
		out := PerformClassical(d.Mutopia, in)
		if out.Full.DurationMs != raw.DurationMs || len(out.Full.Events) != len(in.Full.Events) || !slices.Equal(out.Preview.Events, boundedTrack(out.Full, 30000).Events) {
			t.Fatalf("%d: performance changed the timeline or preview", n)
		}
		onsets := map[int]bool{}
		levels := map[int]bool{}
		var counts [2]int
		for i, e := range out.Full.Events {
			old := in.Full.Events[i]
			if n == 122 {
				old.Channel--
			}
			if e.Type == "noteOn" {
				ch := e.Channel
				if n == 121 || (n >= 163 && n <= 173) {
					ch--
				}
				if ch < 0 || ch > 1 || e.Velocity < 1 || e.Velocity > 127 {
					t.Fatalf("%d: invalid attack %+v", n, e)
				}
				counts[ch]++
				onsets[e.AtMs] = true
				levels[e.Velocity] = true
				if n != 120 {
					wantVelocity := 127
					if n >= 149 && n <= 160 {
						wantVelocity = 90 // Schott, Aylesford Pieces
					}
					if old.Velocity != wantVelocity {
						t.Fatalf("%d: source now has dynamics", n)
					}
					old.Velocity = e.Velocity
				}
			}
			if old != e {
				t.Fatalf("%d: changed source event %+v to %+v", n, old, e)
			}
		}
		if counts != want.attacks || len(levels) < 12 {
			t.Errorf("%d: attacks %v, %d dynamics", n, counts, len(levels))
		}
		seen := map[int]bool{}
		previous := -1
		for j, row := range table.Turns {
			at, page := row[0], row[1]
			// The clock starts on page one even when the first bar begins with a rest.
			if j == 0 && (at != 0 || page != 1) || at <= previous || j > 0 && !onsets[at] || page < 1 || page > want.pages {
				t.Errorf("%d: invalid page turn %v", n, row)
			}
			seen[page] = true
			previous = at
		}
		if len(seen) != want.pages {
			t.Errorf("%d: %d pages of %d", n, len(seen), want.pages)
		}
	}
	if len(checked) > 0 {
		t.Errorf("missing page cues for %v", checked)
	}
}
