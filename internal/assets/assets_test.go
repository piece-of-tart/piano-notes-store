//go:build !integration

package assets

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"piano/contracts"
)

func TestAssetMetadata(t *testing.T) {
	t.Parallel()
	name := strings.Repeat("ё", 160)
	alt := strings.Repeat("я", 500)
	m := metadata{Name: " " + name + " ", Alt: " " + alt + " "}
	if err := m.validate(); err != nil || m.Name != name || m.Alt != alt {
		t.Errorf("valid metadata rejected: %v", err)
	}
	for _, m := range []metadata{
		{Name: "\t"}, {Name: name + "ё"}, {Name: "cover", Alt: alt + "я"}, {Name: "x\x00z"}, {Name: "x", Alt: "\xff"},
	} {
		if err := m.validate(); err != errMetadata {
			t.Errorf("invalid metadata accepted: %q", m)
		}
	}
}

func TestAssetFilter(t *testing.T) {
	t.Parallel()
	q, err := parseFilter(url.Values{"kind": {"cover"}, "q": {" лето "}, "status": {"ready"}, "deleted": {"true"}, "offset": {"7"}})
	if err != nil || q != (filter{kind: "cover", query: "лето", status: "ready", deleted: true, limit: 50, offset: 7}) {
		t.Fatal(q, err)
	}
	for _, raw := range []string{"q=%00", "q=%ff", "kind=video", "deleted=1", "limit=0", "limit=101", "offset=-1", "status=draft", "status=ready&status=failed"} {
		p, err := url.ParseQuery(raw)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := parseFilter(p); err == nil {
			t.Errorf("invalid filter accepted: %s", raw)
		}
	}
}

func TestAssetRequestGuards(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		method, path, role, origin, site string
		want                             int
	}{
		{"GET", "/api/assets", "", "", "", 401},
		{"GET", "/api/assets/1", "seller", "", "", 403},
		{"GET", "/api/assets/covers", "buyer", "", "", 403},
		{"POST", "/api/assets/1/delete", "seller", "", "", 403},
		{"POST", "/api/assets", "moderator", "http://foreign.example", "", 403},
		{"POST", "/api/assets", "moderator", "http://example.org", "same-site", 403},
		{"POST", "/api/assets", "moderator", "null", "", 403},
		{"POST", "/api/assets", "moderator", "https://example.org", "", 403},
		{"POST", "/api/assets", "moderator", "http://example.org", "same-origin", 400},
		{"POST", "/api/assets/1/edit", "moderator", "", "", 400},
		{"GET", "/media/images/1/original", "", "", "", 404},
		{"GET", "/media/images/1/small.webp", "", "", "", 404},
		{"GET", "/media/images/001/small", "", "", "", 404},
		{"GET", "/media/images/2147483648/small", "", "", "", 404},
	} {
		// These requests must fail before touching SQL, storage or convert.
		mux := http.NewServeMux()
		New(nil, nil).Routes(mux, func(*http.Request) *contracts.User {
			if tc.role == "" {
				return nil
			}
			return &contracts.User{ID: "viewer", Role: tc.role}
		})
		r := httptest.NewRequest(tc.method, "http://example.org"+tc.path, nil)
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("Sec-Fetch-Site", tc.site)
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Errorf("%+v: status %d", tc, w.Code)
		}
	}
}

func TestAssetUploadRejectsDisguisedContent(t *testing.T) {
	t.Parallel()
	var b bytes.Buffer
	form := multipart.NewWriter(&b)
	for k, v := range map[string]string{"kind": "cover", "name": "Example"} {
		if err := form.WriteField(k, v); err != nil {
			t.Fatal(err)
		}
	}
	file, err := form.CreateFormFile("file", "image.png")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.Write([]byte("<svg/>")); err != nil {
		t.Fatal(err)
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", "/api/assets", &b)
	req.Header.Set("Content-Type", form.FormDataContentType())
	if _, err := New(nil, nil).upload(httptest.NewRecorder(), req); err != errImage {
		t.Fatalf("invalid upload: %v", err)
	}
}

func TestAssetHeaderLimits(t *testing.T) {
	t.Parallel()
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewGray(image.Rect(0, 0, maxSide+1, 1))); err != nil {
		t.Fatal(err)
	}
	// Synthetic VP8L header for an 8192 x 8192 frame; no pixel allocation.
	large := []byte("RIFF\x12\x00\x00\x00WEBPVP8L\x05\x00\x00\x00/\x00\x00\x00\x00\x00")
	binary.LittleEndian.PutUint32(large[21:], 8191|8191<<14)
	for _, data := range [][]byte{nil, b.Bytes(), large, []byte("GIF89a"), []byte("RIFF\x0c\x00\x00\x00WEBPVP8L\xff\xff\xff\xff")} {
		if _, err := inspect(data); err != errImage {
			t.Errorf("invalid header accepted, %d bytes", len(data))
		}
	}
	if staticPNG([]byte("\x00\x00\x00\x00acTLxxxx\x00\x00\x00\x00IENDxxxx")) {
		t.Fatal("accepted animated PNG")
	}
}
