//go:build integration

package api_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"piano/contracts"
	"piano/internal/reconcile"
)

type availability struct {
	Paused bool `json:"paused"`
}

// This scenario can control sales on its own disposable schema only.
func TestSalesDrill(t *testing.T) {
	logFile := os.Getenv("PIANO_TEST_LOG")
	if logFile == "" {
		t.Fatal("missing sandbox configuration: run make integration")
	}
	if bucket := os.Getenv("STORAGE_BUCKET"); !strings.HasPrefix(bucket, "qa") || !strings.HasSuffix(os.Getenv("DATABASE_URL"), "&search_path="+bucket) {
		t.Fatal("expected disposable test database")
	}
	customer := browser(t)
	cli := func(stdin string, success bool, args ...string) []byte {
		t.Helper()
		admin := os.Getenv("PIANO_ADMIN_BIN")
		if admin == "" {
			admin = "../../.local/bin/admin"
		}
		cmd := exec.CommandContext(t.Context(), admin, args...)
		// Operator actions must remain available during object store outages.
		cmd.Env = append(os.Environ(), "STORAGE_ADDR=127.0.0.1:1")
		cmd.Stdin = strings.NewReader(stdin)
		var stderr bytes.Buffer
		cmd.Stderr = &stderr
		out, err := cmd.Output()
		if (err == nil) != success {
			t.Fatalf("CLI %v: %s (%v)", args, stderr.String(), err)
		}
		return out
	}
	status := func(want bool) {
		t.Helper()
		if got := request[availability](t, customer, "/api/sales-status", nil); got.Paused != want {
			t.Fatalf("unexpected paused state %+v", got)
		}
	}
	signal := func(event string, overdue int) {
		t.Helper()
		for deadline := time.Now().Add(6 * time.Second); time.Now().Before(deadline); {
			b, err := os.ReadFile(logFile)
			if err != nil {
				t.Fatal(err)
			}
			for line := range bytes.Lines(b) {
				var entry struct {
					Event string `json:"event"`
				}
				if err := json.Unmarshal(line, &entry); err != nil || entry.Event != event {
					continue
				}
				counters := customer.check(t, "/metrics", nil, 200)
				if !bytes.Contains(counters, []byte(fmt.Sprintf("piano_overdue_orders %d\n", overdue))) {
					t.Fatalf("unexpected metrics: %s", counters)
				}
				return
			}
			time.Sleep(100 * time.Millisecond)
		}
		t.Fatalf("missing local alert %s", event)
	}
	status(false)
	request[contracts.User](t, customer, "/api/login", fields{"email": "buyer@piano.test", "password": "piano-demo"})
	catalog := request[catalog](t, customer, "/api/scores", nil)
	if len(catalog.Items) < 2 {
		t.Fatal("demo data missing")
	}
	from := time.Now().UTC().Format(time.RFC3339Nano)
	one, two := catalog.Items[0], catalog.Items[1]
	first := fields{"scoreId": one.ID, "key": "delayed"}
	second := fields{"scoreId": two.ID, "key": "another"}
	order := request[contracts.Order](t, customer, "/api/orders", first)
	if order.Status != "pending" {
		t.Fatal("expected pending order")
	}
	// Provider temporarily unavailable. There can be no early entitlement.
	signal("orders_overdue", 1)
	customer.check(t, "/api/media/"+one.ID+"/full.json", nil, 403)
	cli("", true, "sales", "pause")
	status(true)
	customer.check(t, "/api/orders", second, 503)
	if replay := request[contracts.Order](t, customer, "/api/orders", first); replay.ID != order.ID {
		t.Fatal("retry changed order")
	}
	body, err := json.Marshal(fields{"eventId": "drill", "status": "paid", "orderId": order.ID, "amount": one.Price, "currency": "RUB"})
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		customer.check(t, "/api/payments/webhook", payload{body: body, contentType: "application/json", signature: signature(body)}, 200)
	}
	signal("orders_recovered", 0)
	checkLibrary(t, customer, one.ID)
	customer.check(t, "/api/media/"+one.ID+"/full.json", nil, 200)
	status(true)
	cli("", true, "sales", "resume")
	status(false)
	next := request[contracts.Order](t, customer, "/api/orders", second)
	customer.check(t, "/api/orders/"+next.ID+"/simulate", fields{"status": "cancelled"}, 200)
	until := time.Now().UTC().Format(time.RFC3339Nano)
	// A second source supplies the order reference and the original advertised
	// price. The extra pending/cancelled order must be absent in the report.
	for _, delta := range []int{0, 1} {
		csv := fmt.Sprintf("order_id,amount,currency\n%s,%d,RUB\n", order.ID, one.Price+delta)
		out := cli(csv, delta == 0, "reconcile", from, until)
		var report reconcile.Report
		if json.Unmarshal(out, &report) != nil || report.OK() != (delta == 0) || report.Orders != 1 || report.Rows != 1 {
			t.Fatalf("unexpected result with difference %d: %s", delta, out)
		}
		if delta == 1 && (len(report.Issues) != 1 || report.Issues[0].Kind != "amount_mismatch") {
			t.Fatal("one kopeck mismatch was missed")
		}
	}
}
