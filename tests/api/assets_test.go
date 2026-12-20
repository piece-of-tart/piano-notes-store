//go:build integration

package api_test

import (
	"bytes"
	"image"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"piano/contracts"
)

// Keep the wire shape independent from the persistent model. In particular,
// a successful upload must never include original keys, leases or checksums.
type libraryImage struct {
	ID        int    `json:"id"`
	Name      string `json:"name"`
	Alt       string `json:"alt"`
	Kind      string `json:"kind"`
	Status    string `json:"status"`
	Width     int    `json:"width"`
	Height    int    `json:"height"`
	Size      int    `json:"size"`
	CreatedAt string `json:"createdAt"`
	DeletedAt string `json:"deletedAt,omitempty"`
	Error     string `json:"error,omitempty"`
	Variants  []struct {
		Name   string `json:"name"`
		URL    string `json:"url"`
		Size   int    `json:"size"`
		Width  int    `json:"width"`
		Height int    `json:"height"`
	} `json:"variants"`
	Uses []struct {
		Type string `json:"type"`
		ID   string `json:"id"`
		Name string `json:"name"`
		URL  string `json:"url"`
	} `json:"uses"`
}

func imageUpload(t *testing.T) payload {
	t.Helper()
	var b bytes.Buffer
	form := multipart.NewWriter(&b)
	for key, value := range map[string]string{"name": "Новая обложка", "kind": "cover", "alt": "Тестовый фон"} {
		if err := form.WriteField(key, value); err != nil {
			t.Fatal(err)
		}
	}
	file, err := form.CreateFormFile("file", "image.png")
	if err != nil {
		t.Fatal(err)
	}
	if err := png.Encode(file, image.NewGray(image.Rect(0, 0, 640, 320))); err != nil {
		t.Fatal(err)
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	return payload{body: b.Bytes(), contentType: form.FormDataContentType()}
}

func TestAssetLibrary(t *testing.T) {
	guest, buyer, seller, editor := browser(t), browser(t), browser(t), browser(t)
	for role, c := range map[string]client{"buyer": buyer, "seller": seller, "moderator": editor} {
		request[contracts.User](t, c, "/api/login", fields{"email": role + "@piano.test", "password": "piano-demo"})
	}
	upload := imageUpload(t)
	guest.check(t, "/api/assets", nil, 401)
	buyer.check(t, "/api/assets/covers", nil, 403)
	seller.check(t, "/api/assets", upload, 403)
	seller.check(t, "/api/assets/1", nil, 403)

	a := uploadReadyImage(t, editor, upload)
	id := strconv.Itoa(a.ID)
	path := "/api/assets/" + id
	for i, name := range []string{"thumbnail", "small", "medium", "large"} {
		v := a.Variants[i]
		if v.Name != name || v.URL != "/media/images/"+id+"/"+name || v.Width != []int{160, 480, 640, 640}[i] || v.Height != v.Width/2 {
			t.Fatalf("unexpected %s variant: %+v", name, v)
		}
		b := guest.check(t, v.URL, nil, 200)
		if len(b) != v.Size || len(b) < 12 || string(b[:4]) != "RIFF" || string(b[8:12]) != "WEBP" {
			t.Fatalf("bad public %s image", name)
		}
	}
	guest.check(t, "/media/images/"+id+"/original", nil, 404)
	url := a.Variants[0].URL
	original, tag := imageResponse(t, guest, url, "", http.StatusOK)
	imageResponse(t, guest, url, tag, http.StatusNotModified)
	edited := request[libraryImage](t, editor, path+"/edit", fields{"name": "Новый фон", "alt": "Ноты"})
	if edited.Alt != "Ноты" || edited.Name != "Новый фон" {
		t.Fatal("image metadata did not change")
	}
	imageResponse(t, guest, url, tag, http.StatusNotModified)

	score := request[contracts.Score](t, guest, "/api/scores/"+demoID(1), nil)
	change := "/api/editorial/scores/" + score.ID
	assign := fields{"previousCover": score.Cover, "cover": a.ID}
	revert := fields{"previousCover": a.ID, "cover": score.Cover}
	seller.check(t, change, assign, 403)
	editor.check(t, change, assign, 200)
	t.Cleanup(func() {
		if request[contracts.Score](t, guest, "/api/scores/"+score.ID, nil).Cover == a.ID {
			editor.check(t, change, revert, 200)
		}
	})
	editor.check(t, change, assign, 409)
	editor.check(t, path+"/delete", payload{}, 409)
	used := request[libraryImage](t, editor, path, nil)
	if len(used.Uses) != 1 || used.Uses[0].ID != score.ID || used.Uses[0].Type != "score" {
		t.Fatalf("missing usage: %+v", used.Uses)
	}
	covers := request[[]libraryImage](t, seller, "/api/assets/covers", nil)
	if !slices.ContainsFunc(covers, func(v libraryImage) bool { return v.ID == a.ID && v.Uses != nil && len(v.Uses) == 0 }) {
		t.Fatal("seller picker missing cover or leaking editorial metadata")
	}
	editor.check(t, change, revert, 200)
	trashed := request[libraryImage](t, editor, path+"/delete", payload{})
	if trashed.DeletedAt == "" {
		t.Fatal("missing deletion timestamp")
	}
	editor.check(t, change, assign, 400)
	guest.check(t, url, nil, 404)
	imageResponse(t, guest, url, tag, http.StatusNotFound)
	restored := request[libraryImage](t, editor, path+"/restore", payload{})
	if restored.DeletedAt != "" {
		t.Fatal("image still in trash")
	}
	restoredData, restoredTag := imageResponse(t, guest, url, "", http.StatusOK)
	if !bytes.Equal(restoredData, original) || tag != restoredTag {
		t.Fatal("restore changed an immutable public image")
	}
	imageResponse(t, guest, url, tag, http.StatusNotModified)
	editor.check(t, path+"/delete", payload{}, 200)
}

func uploadReadyImage(t *testing.T, editor client, upload payload) libraryImage {
	t.Helper()
	a, err := decode[libraryImage](editor.check(t, "/api/assets", upload, 202))
	if err != nil || a.ID < 1000 || a.Variants == nil || a.Uses == nil {
		t.Fatalf("invalid upload %+v: %v", a, err)
	}
	id := strconv.Itoa(a.ID)
	path := "/api/assets/" + id
	deadline := time.Now().Add(25 * time.Second)
	for (a.Status == "pending" || a.Status == "processing") && time.Now().Before(deadline) {
		time.Sleep(100 * time.Millisecond)
		a = request[libraryImage](t, editor, path, nil)
	}
	if a.Status != "ready" || len(a.Variants) != 4 || a.Width != 640 || a.Height != 320 {
		t.Fatalf("conversion failed: %+v", a)
	}
	return a
}

// A cached validator must not bypass deletion. Revalidation after restoration
// must match the original bytes at the same immutable URL.
func imageResponse(t *testing.T, c client, path, validator string, want int) ([]byte, string) {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, c.base+path, nil)
	if err != nil {
		t.Fatal(err)
	}
	if validator != "" {
		req.Header.Set("If-None-Match", validator)
	}
	res, err := c.http.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != want {
		t.Fatalf("%s: got %d, want %d", path, res.StatusCode, want)
	}
	tag, cache := res.Header.Get("ETag"), res.Header.Get("Cache-Control")
	if want == http.StatusNotFound {
		if tag != "" || !strings.Contains(cache, "no-store") {
			t.Fatalf("cached a missing image: ETag %q, Cache-Control %q", tag, cache)
		}
		return body, tag
	}
	if len(tag) < 3 || tag[0] != '"' || tag[len(tag)-1] != '"' ||
		!strings.Contains(cache, "public") || !strings.Contains(cache, "immutable") || !strings.Contains(cache, "max-age=31536000") {
		t.Fatalf("missing immutable cache policy: ETag %q, Cache-Control %q", tag, cache)
	}
	if want == http.StatusNotModified {
		if len(body) != 0 || tag != validator {
			t.Fatalf("bad 304 response: %d bytes, ETag %q", len(body), tag)
		}
	} else if len(body) == 0 || res.Header.Get("Content-Type") != "image/webp" {
		t.Fatal("expected a non-empty image/webp representation")
	}
	return body, tag
}
