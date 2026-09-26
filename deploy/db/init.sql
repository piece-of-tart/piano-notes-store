CREATE TABLE editions (
    id integer PRIMARY KEY,
    title text NOT NULL,
    seconds integer NOT NULL CHECK (seconds > 0)
);

INSERT INTO editions VALUES (1, 'Прелюдия', 120), (2, 'Этюд', 75);
