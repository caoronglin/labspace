-- Older relevance-only rows are preserved, but their publication dates are not invented.
ALTER TABLE labspace.daily_papers ADD COLUMN IF NOT EXISTS publication_date date;
ALTER TABLE labspace.daily_papers ADD COLUMN IF NOT EXISTS paper_key text;
CREATE UNIQUE INDEX IF NOT EXISTS daily_papers_verified_key_idx
    ON labspace.daily_papers (day, owner, topic, paper_key) WHERE paper_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS daily_papers_recent_idx
    ON labspace.daily_papers (owner, topic, day, publication_date DESC, paper_key)
    WHERE publication_date IS NOT NULL;
CREATE TABLE IF NOT EXISTS labspace.daily_paper_fetches (
    day date NOT NULL, owner text NOT NULL, topic text NOT NULL,
    fetched_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL CHECK (status IN ('ok','empty','failed')),
    requested_limit int NOT NULL,
    attempts text NOT NULL DEFAULT '[]',
    PRIMARY KEY (day, owner, topic)
);
