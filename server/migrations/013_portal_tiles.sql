-- An absent row preserves normal access. Guest grants remain independent.
CREATE TABLE portal_disabled_modules (
  module_id TEXT PRIMARY KEY NOT NULL
);
