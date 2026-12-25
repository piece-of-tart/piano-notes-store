package contracts

import "time"

// InvalidRegister contains only a safe diagnostic and an optional row number.
type InvalidRegister string

func (e InvalidRegister) Error() string { return string(e) }

type Reconciliation struct {
	From    time.Time             `json:"from"`
	Until   time.Time             `json:"until"`
	Orders  int                   `json:"orders"`
	Rows    int                   `json:"rows"`
	Matched int                   `json:"matched"`
	Issues  []ReconciliationIssue `json:"issues"`
}

// Row is the CSV record number, with the header at 1. OrderID appears
// only for an order present in the database. No CSV data is echoed.
type ReconciliationIssue struct {
	Kind    string `json:"kind"`
	Row     int    `json:"row,omitempty"`
	OrderID string `json:"orderId,omitempty"`
}

func (r Reconciliation) OK() bool {
	return r.From.Before(r.Until) && len(r.Issues) == 0 && r.Matched == r.Orders && r.Matched == r.Rows
}
