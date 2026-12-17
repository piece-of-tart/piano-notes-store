// Package checkout defines the rules for placing orders and applying payments.
package checkout

import (
	"errors"
	"strings"
)

var (
	ErrRequest      = errors.New("Укажите версию и ключ заказа")
	ErrKeyConflict  = errors.New("Ключ использован для другого издания")
	ErrOwnEdition   = errors.New("Это ваше издание")
	ErrFreeEdition  = errors.New("Бесплатные ноты можно скачать без заказа")
	ErrNotification = errors.New("Некорректное уведомление")
	ErrStatus       = errors.New("Неизвестный статус платежа")
	ErrCharge       = errors.New("Сумма или валюта не совпадает с заказом")
)

type Request struct {
	ScoreID string
	Key     string
}

func validID(id string) bool {
	return id != "" && len(id) <= 160 && !strings.ContainsRune(id, 0)
}

func (r Request) Validate() error {
	if !validID(r.ScoreID) || strings.TrimSpace(r.Key) == "" || len(r.Key) > 128 || strings.ContainsRune(r.Key, 0) {
		return ErrRequest
	}
	return nil
}

// CheckRetry applies only when this buyer has used the exact key before.
func (r Request) CheckRetry(previousScoreID string) error {
	if r.ScoreID != previousScoreID {
		return ErrKeyConflict
	}
	return nil
}

func CheckEdition(buyerID, sellerID string, price int) error {
	if buyerID == sellerID {
		return ErrOwnEdition
	}
	if price == 0 {
		return ErrFreeEdition
	}
	return nil
}

// NewOrdersAllowed applies after looking for a reusable pending or paid order.
func NewOrdersAllowed(paused, providerEnabled bool) bool {
	return !paused && providerEnabled
}

func finalStatus(status string) bool {
	return status == "paid" || status == "failed" || status == "cancelled"
}

func ValidateNotification(eventID, orderID, status string) error {
	if !validID(eventID) || !validID(orderID) {
		return ErrNotification
	}
	if !finalStatus(status) {
		return ErrStatus
	}
	return nil
}

type Order struct {
	Amount   int
	Currency string
	Status   string
}

// An empty Transition leaves the order and purchase rights unchanged.
type Transition struct {
	Status        string
	GrantPurchase bool
}

// ApplyPayment checks the charge even on retries. Only the first successful
// transition from pending to paid grants access to the edition.
func (o Order) ApplyPayment(amount int, currency, status string) (Transition, error) {
	if amount != o.Amount || currency != o.Currency {
		return Transition{}, ErrCharge
	}
	if !finalStatus(status) {
		return Transition{}, ErrStatus
	}
	if o.Status != "pending" {
		return Transition{}, nil
	}
	return Transition{Status: status, GrantPurchase: status == "paid"}, nil
}
