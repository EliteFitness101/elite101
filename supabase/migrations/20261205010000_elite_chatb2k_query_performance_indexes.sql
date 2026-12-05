-- Additive performance indexes for observed ChatB2K read paths.
-- These indexes do not alter application data, access policies, or query semantics.

CREATE INDEX IF NOT EXISTS idx_chatb2k_automation_engine_status_completed
  ON public.chatb2k_automation_runs (engine, status, completed_at DESC);

CREATE INDEX IF NOT EXISTS idx_chatb2k_learning_recent_observations
  ON public.chatb2k_learning_events (created_at DESC)
  WHERE event_type IN (
    'search_gap_observed',
    'performance_observed',
    'channel_cycle'
  );

CREATE INDEX IF NOT EXISTS idx_cross_platform_growth_observed_at
  ON public.cross_platform_growth_intelligence (observed_at DESC);

ANALYZE public.chatb2k_automation_runs;
ANALYZE public.chatb2k_learning_events;
ANALYZE public.cross_platform_growth_intelligence;
