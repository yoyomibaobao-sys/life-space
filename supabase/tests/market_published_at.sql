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