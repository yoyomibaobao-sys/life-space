-- Local isolated database regression: publication timestamp must be present,
-- server-owned, preserved on end, and refreshed only on re-publication.
DO $$
DECLARE
  v_default text;
  v_trigger_type smallint;
  v_trigger_enabled text;
BEGIN
  SELECT column_default
  INTO v_default
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'market_posts'
    AND column_name = 'published_at';

  IF v_default IS NULL OR position('now()' IN lower(v_default)) = 0 THEN
    RAISE EXCEPTION 'market_posts.published_at default is missing';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.market_posts WHERE published_at IS NULL
  ) THEN
    RAISE EXCEPTION 'market_posts legacy publication timestamps were not backfilled';
  END IF;

  SELECT tgtype, tgenabled
  INTO v_trigger_type, v_trigger_enabled
  FROM pg_trigger
  WHERE tgrelid = 'public.market_posts'::regclass
    AND tgname = 'trg_market_posts_published_at'
    AND NOT tgisinternal;

  IF NOT FOUND
     OR (v_trigger_type & 4) = 0
     OR (v_trigger_type & 16) = 0
     OR v_trigger_enabled <> 'O' THEN
    RAISE EXCEPTION 'market_posts publication trigger is missing or not enabled for INSERT and UPDATE';
  END IF;
END;
$$;


-- Backfilling published_at must not rewrite the historical updated_at value.
CREATE TEMP TABLE market_published_at_backfill_test (
  status text NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  ended_at timestamptz,
  view_count integer NOT NULL DEFAULT 0,
  published_at timestamptz
);

CREATE TRIGGER trg_market_published_at_backfill_test
BEFORE UPDATE ON market_published_at_backfill_test
FOR EACH ROW EXECUTE FUNCTION public.set_market_posts_published_at();

INSERT INTO market_published_at_backfill_test (status, created_at, updated_at)
VALUES ('ended', '2020-01-01T00:00:00Z', '2021-01-01T00:00:00Z');

UPDATE market_published_at_backfill_test
SET published_at = created_at;

DO $$
DECLARE
  v_created timestamptz;
  v_published timestamptz;
  v_updated timestamptz;
BEGIN
  SELECT created_at, published_at, updated_at
  INTO v_created, v_published, v_updated
  FROM market_published_at_backfill_test;

  IF v_published IS DISTINCT FROM v_created THEN
    RAISE EXCEPTION 'legacy publication timestamp was not backfilled from created_at';
  END IF;
  IF v_updated IS DISTINCT FROM '2021-01-01T00:00:00Z'::timestamptz THEN
    RAISE EXCEPTION 'publication backfill changed updated_at';
  END IF;
END;
$$;

CREATE TEMP TABLE market_published_at_trigger_test (
  status text NOT NULL,
  published_at timestamptz
);

CREATE TRIGGER trg_market_published_at_trigger_test
BEFORE INSERT OR UPDATE OF status, published_at
ON market_published_at_trigger_test
FOR EACH ROW EXECUTE FUNCTION public.set_market_posts_published_at();

DO $$
DECLARE
  v_initial timestamptz;
  v_ended timestamptz;
  v_republished timestamptz;
  v_protected timestamptz;
BEGIN
  INSERT INTO market_published_at_trigger_test (status, published_at)
  VALUES ('active', '2000-01-01T00:00:00Z')
  RETURNING published_at INTO v_initial;

  IF v_initial IS NULL OR v_initial <= '2026-01-01T00:00:00Z'::timestamptz THEN
    RAISE EXCEPTION 'new market publication timestamp was not server-set';
  END IF;

  UPDATE market_published_at_trigger_test
  SET status = 'ended'
  RETURNING published_at INTO v_ended;

  IF v_ended IS DISTINCT FROM v_initial THEN
    RAISE EXCEPTION 'ending a listing changed its publication timestamp';
  END IF;

  PERFORM pg_sleep(0.01);

  UPDATE market_published_at_trigger_test
  SET status = 'active'
  RETURNING published_at INTO v_republished;

  IF v_republished IS NULL OR v_republished <= v_initial THEN
    RAISE EXCEPTION 're-publishing a listing did not refresh its publication timestamp';
  END IF;

  UPDATE market_published_at_trigger_test
  SET published_at = '2000-01-01T00:00:00Z'
  RETURNING published_at INTO v_protected;

  IF v_protected IS DISTINCT FROM v_republished THEN
    RAISE EXCEPTION 'client-supplied publication timestamp was not rejected';
  END IF;
END;
$$;