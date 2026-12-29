package contracts

import "context"

type User struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
	Role  string `json:"role"`
}

// Keyboard is the inclusive range of MIDI note numbers in this performance.
type Keyboard struct {
	Low  int `json:"low"`
	High int `json:"high"`
}
type Arrangement struct {
	ID         string    `json:"id"`
	Level      int       `json:"level"`
	Arranger   string    `json:"arranger"`
	Excerpt    bool      `json:"excerpt,omitempty"`
	Price      int       `json:"price"`
	Pages      int       `json:"pages"`
	DurationMs int       `json:"durationMs"`
	Tonality   string    `json:"tonality,omitempty"`
	Keyboard   *Keyboard `json:"keyboard,omitempty"`
	Original   bool      `json:"original"`
}
type Score struct {
	ID           string        `json:"id"`
	WorkID       string        `json:"workId"`
	Title        string        `json:"title"`
	Composer     string        `json:"composer"`
	Arranger     string        `json:"arranger"`
	Excerpt      bool          `json:"excerpt,omitempty"`
	Genres       []string      `json:"genres"`
	Arrangements []Arrangement `json:"arrangements,omitempty"`
	Level        int           `json:"level"`
	Price        int           `json:"price"`
	Cover        int           `json:"cover"`
	Pages        int           `json:"pages"`
	Tonality     string        `json:"tonality,omitempty"`
	Keyboard     *Keyboard     `json:"keyboard,omitempty"`
	DurationMs   int           `json:"durationMs"`
	PreviewMs    int           `json:"previewMs"`
	State        string        `json:"state"`
	Reason       string        `json:"reason"`
	Owned        bool          `json:"owned"`
	History      []string      `json:"history"`
}
type PieceRequest struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Artist string `json:"artist"`
	Level  int    `json:"level"`
}

// RequestEdition contains public listing information only. Opening a match
// always rechecks the edition, its current price and the viewer's access.
type RequestEdition struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Composer string `json:"composer"`
	Arranger string `json:"arranger,omitempty"`
	Level    int    `json:"level"`
	Excerpt  bool   `json:"excerpt,omitempty"`
	Pages    int    `json:"pages"`
	Price    int    `json:"price"`
}

type RequestMatch struct {
	Request  PieceRequest     `json:"request"`
	Status   string           `json:"status"`
	Editions []RequestEdition `json:"editions"`
	Total    int              `json:"total"`
}

type RequestedPiece struct {
	Title  string `json:"title"`
	Artist string `json:"artist"`
	Level  int    `json:"level"`
	Count  int    `json:"count"`
}

// Correction contains only edition details and structured coordinates.
// Reader identity and the client retry key never leave the service.
type Correction struct {
	ID         string `json:"id"`
	ScoreID    string `json:"scoreId"`
	Title      string `json:"title"`
	Composer   string `json:"composer"`
	Arranger   string `json:"arranger"`
	Level      int    `json:"level"`
	Excerpt    bool   `json:"excerpt,omitempty"`
	Unlisted   bool   `json:"unlisted,omitempty"`
	Kind       string `json:"kind"`
	Page       int    `json:"page"`
	PositionMs *int   `json:"positionMs,omitempty"`
	Bar        *int   `json:"bar,omitempty"`
	Hand       string `json:"hand,omitempty"`
	Status     string `json:"status"`
	CreatedAt  string `json:"createdAt"`
}

type Review struct {
	Rating     int    `json:"rating"`
	Difficulty string `json:"difficulty"`
}
type ReviewSummary struct {
	Count     int     `json:"count"`
	Average   float64 `json:"average"`
	Easier    int     `json:"easier"`
	AsListed  int     `json:"asListed"`
	Harder    int     `json:"harder"`
	CanReview bool    `json:"canReview"`
	Mine      *Review `json:"mine"`
}
type Order struct {
	ID         string `json:"id"`
	ScoreID    string `json:"scoreId"`
	Title      string `json:"title"`
	Composer   string `json:"composer"`
	Arranger   string `json:"arranger"`
	Excerpt    bool   `json:"excerpt,omitempty"`
	Level      int    `json:"level"`
	Pages      int    `json:"pages"`
	Amount     int    `json:"amount"`
	Currency   string `json:"currency"`
	Status     string `json:"status"`
	CreatedAt  string `json:"createdAt"`
	PaymentURL string `json:"paymentUrl"`
}
type Storage interface {
	Put(context.Context, string, []byte) error
	Get(context.Context, string) ([]byte, error)
}
