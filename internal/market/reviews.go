package market

import (
	"net/http"

	"piano/contracts"
)

func (s *Server) reviews(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	ctx := r.Context()
	id := r.PathValue("id")
	viewerID, mod := viewer(u)
	if !matchesAccount(r, u) {
		return nil, conflict
	}
	if r.Method == http.MethodPost {
		var change struct {
			Action string            `json:"action"`
			Review *contracts.Review `json:"review"`
		}
		if err := readJSON(w, r, &change); err != nil {
			return nil, err
		}
		// Staff access to full files is not proof of purchase. The composite
		// foreign key enforces the same rule for every insert and update.
		var purchased bool
		if err := s.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM purchases WHERE buyer_id=$1 AND score_id=$2)", viewerID, id).Scan(&purchased); err != nil {
			return nil, err
		}
		if !purchased {
			return nil, forbidden
		}
		review := change.Review
		switch {
		case change.Action == "save" && review != nil:
			if review.Rating < 1 || review.Rating > 5 || (review.Difficulty != "easier" && review.Difficulty != "asListed" && review.Difficulty != "harder") {
				return nil, invalid("Укажите оценку от 1 до 5 и сложность издания")
			}
			if _, err := s.db.ExecContext(ctx, `
				INSERT INTO reviews (score_id,buyer_id,rating,difficulty) VALUES ($1,$2,$3,$4)
				ON CONFLICT (score_id,buyer_id) DO UPDATE SET rating=EXCLUDED.rating,difficulty=EXCLUDED.difficulty`,
				id, viewerID, review.Rating, review.Difficulty); err != nil {
				return nil, err
			}
		case change.Action == "remove" && review == nil:
			if _, err := s.db.ExecContext(ctx, "DELETE FROM reviews WHERE score_id=$1 AND buyer_id=$2", id, viewerID); err != nil {
				return nil, err
			}
		default:
			return nil, invalid("Проверьте параметры оценки")
		}
	}

	// Aggregate directly in PostgreSQL. Only the caller's own rating leaves
	// the database individually, without names, dates or account identifiers.
	var summary contracts.ReviewSummary
	var mine contracts.Review
	err := s.db.QueryRowContext(ctx, `
		SELECT count(r.rating),COALESCE(round(avg(r.rating),1),0),
			count(*) FILTER (WHERE r.difficulty='easier'),
			count(*) FILTER (WHERE r.difficulty='asListed'),
			count(*) FILTER (WHERE r.difficulty='harder'),
			p.order_id IS NOT NULL,
			COALESCE(max(r.rating) FILTER (WHERE r.buyer_id=$1),0),
			COALESCE(max(r.difficulty) FILTER (WHERE r.buyer_id=$1),'')`+scoreSource+`
		LEFT JOIN reviews r ON r.score_id=s.id
		WHERE s.id=$3 AND `+savedEdition+`
		GROUP BY s.id,p.order_id`, viewerID, mod, id).Scan(
		&summary.Count, &summary.Average, &summary.Easier, &summary.AsListed, &summary.Harder,
		&summary.CanReview, &mine.Rating, &mine.Difficulty)
	if mine.Rating > 0 {
		summary.Mine = &mine
	}
	return summary, err
}
