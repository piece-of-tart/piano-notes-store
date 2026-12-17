package reconcile

import (
	"time"
)

const (
	a        = "a0000000-0000-4000-8000-000000000001"
	b        = "b0000000-0000-4000-8000-000000000002"
	c        = "c0000000-0000-4000-8000-000000000003"
	d        = "d0000000-0000-4000-8000-000000000004"
	external = "e0000000-0000-4000-8000-000000000005"
	header   = "order_id,amount,currency\r\n"
)

var begin = time.Date(2026, 1, 1, 3, 0, 0, 0, time.FixedZone("MSK", 3*3600))
var end = begin.Add(24 * time.Hour)
