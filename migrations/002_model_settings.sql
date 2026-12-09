CREATE TABLE model_settings (
  provider text PRIMARY KEY CHECK (provider = 'deepseek'),
  model_name text NOT NULL,
  encrypted_token text
);
