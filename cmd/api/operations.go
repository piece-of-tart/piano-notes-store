package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"piano/internal/platform"
)

type salesStatus struct {
	Paused bool `json:"paused"`
}

func (a *app) salesStatus(w http.ResponseWriter, r *http.Request) {
	paused, err := a.server.SalesPaused(r.Context())
	if err != nil {
		problem(w, 503, "Не удалось проверить доступность заказов")
		return
	}
	jsonResponse(w, 200, salesStatus{Paused: paused || !a.server.SimulationEnabled()})
}

func (a *app) metrics(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	queued, failures, err := a.server.Metrics(ctx)
	late, oldest, statsErr := a.server.PendingStats(ctx, a.alertAfter)
	paused, salesErr := a.server.SalesPaused(ctx)
	var oldestScore, oldestImage float64
	var images, failed, failedScores int
	queueErr := a.db.QueryRowContext(ctx, `
   SELECT COALESCE((SELECT EXTRACT(epoch FROM now()-min(rights_at)) FROM scores WHERE state='processing'),0),
    COALESCE(EXTRACT(epoch FROM now()-min(created_at) FILTER(WHERE status IN ('pending','processing'))),0),
    count(*) FILTER(WHERE status IN ('pending','processing')),count(*) FILTER(WHERE status='failed'),
    (SELECT count(*) FROM scores WHERE state='draft' AND pages=0 AND reason<>'')
   FROM media_assets WHERE deleted_at IS NULL`).Scan(&oldestScore, &oldestImage, &images, &failed, &failedScores)
	if err != nil || statsErr != nil || salesErr != nil || queueErr != nil {
		problem(w, 503, "Метрики недоступны")
		return
	}
	pausedValue := 0
	if paused || !a.server.SimulationEnabled() {
		pausedValue = 1
	}
	w.Header().Set("Content-Type", "text/plain; version=0.0.4")
	a.observations.write(w)
	fmt.Fprintf(w, "piano_job_oldest_seconds{queue=\"scores\"} %.3f\npiano_job_oldest_seconds{queue=\"images\"} %.3f\npiano_image_jobs %d\npiano_failed_images %d\npiano_failed_scores %d\n", oldestScore, oldestImage, images, failed, failedScores)
	fmt.Fprintf(w, "piano_queued_jobs %d\npiano_payment_errors %d\npiano_sales_paused %d\npiano_overdue_orders %d\npiano_oldest_pending_seconds %d\n", queued, failures, pausedValue, late, oldest)
}

func pendingThreshold() (time.Duration, error) {
	t, err := time.ParseDuration(platform.Env("PENDING_ALERT_AFTER", "15m"))
	if err != nil || t < time.Second {
		return 0, errors.New("PENDING_ALERT_AFTER должен быть не меньше 1s")
	}
	return t, nil
}

// Emit a local alert when the first order is overdue and a recovery event
// after the backlog clears. Export current counts separately on /metrics.
func (a *app) watchOrders(ctx context.Context) {
	interval := min(30*time.Second, a.alertAfter)
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	overdue, unavailable := false, false
	for ctx.Err() == nil {
		query, cancel := context.WithTimeout(ctx, 3*time.Second)
		late, age, err := a.server.PendingStats(query, a.alertAfter)
		cancel()
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			if !unavailable {
				slog.Warn("Не удалось проверить ожидающие заказы", "event", "order_monitor_down")
			}
			unavailable = true
		} else {
			if unavailable {
				slog.Info("Проверка заказов возобновлена", "event", "order_monitor_up")
			}
			unavailable = false
			if late > 0 && !overdue {
				slog.Warn("Задержка подтверждения оплаты", "event", "orders_overdue", "count", late, "oldest_seconds", age)
			} else if late == 0 && overdue {
				slog.Info("Задержанных заказов больше нет", "event", "orders_recovered")
			}
			overdue = late > 0
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
