-- Wall-only opt-ins are separate from the portal's opt-out modules.
-- No rows on upgrade: the wall must not start a voice connection by default.
CREATE TABLE wall_enabled_features (
  feature TEXT PRIMARY KEY NOT NULL CHECK (feature = 'pat')
);
