CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE catalog_items (
  kind text NOT NULL CHECK (kind IN ('skill', 'template')),
  id text NOT NULL,
  draft jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  published_version integer,
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY (kind, id)
);

CREATE TABLE catalog_versions (
  kind text NOT NULL,
  item_id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  definition jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, item_id, version),
  FOREIGN KEY (kind, item_id) REFERENCES catalog_items(kind, id),
  CHECK (definition->>'id' = item_id),
  CHECK ((definition->>'version')::integer = version)
);

ALTER TABLE catalog_items ADD CONSTRAINT published_catalog_version
  FOREIGN KEY (kind, id, published_version)
  REFERENCES catalog_versions(kind, item_id, version);

CREATE FUNCTION prevent_catalog_version_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Published catalog versions are immutable';
END;
$$;
CREATE TRIGGER immutable_catalog_versions BEFORE UPDATE OR DELETE ON catalog_versions
  FOR EACH ROW EXECUTE FUNCTION prevent_catalog_version_mutation();

CREATE TABLE projects (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  template_kind text NOT NULL DEFAULT 'template' CHECK (template_kind = 'template'),
  template_id text NOT NULL,
  template_version integer NOT NULL,
  head_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (template_kind, template_id, template_version)
    REFERENCES catalog_versions(kind, item_id, version)
);

CREATE TABLE runs (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  base_version_id uuid,
  request_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('generate', 'edit')),
  request_payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','succeeded','failed')),
  execution_manifest jsonb,
  error_code text,
  result_version_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, request_id),
  UNIQUE (project_id, id)
);
CREATE UNIQUE INDEX one_active_run_per_project ON runs(project_id)
  WHERE status IN ('queued', 'running');

CREATE TABLE versions (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id),
  parent_id uuid,
  source_run_id uuid UNIQUE,
  source_files jsonb NOT NULL,
  artifact_id uuid NOT NULL,
  template_kind text NOT NULL DEFAULT 'template' CHECK (template_kind = 'template'),
  template_id text NOT NULL,
  template_version integer NOT NULL,
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, id),
  FOREIGN KEY (project_id, parent_id) REFERENCES versions(project_id, id),
  FOREIGN KEY (project_id, source_run_id) REFERENCES runs(project_id, id),
  FOREIGN KEY (template_kind, template_id, template_version)
    REFERENCES catalog_versions(kind, item_id, version)
);
ALTER TABLE projects ADD CONSTRAINT project_head
  FOREIGN KEY (id, head_version_id) REFERENCES versions(project_id, id);
ALTER TABLE runs ADD CONSTRAINT run_base
  FOREIGN KEY (project_id, base_version_id) REFERENCES versions(project_id, id);
ALTER TABLE runs ADD CONSTRAINT run_result
  FOREIGN KEY (project_id, result_version_id) REFERENCES versions(project_id, id);

CREATE TABLE drafts (
  project_id uuid PRIMARY KEY REFERENCES projects(id),
  base_version_id uuid,
  revision integer NOT NULL DEFAULT 1,
  changed_files jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, base_version_id) REFERENCES versions(project_id, id)
);

CREATE TABLE run_events (
  run_id uuid NOT NULL REFERENCES runs(id),
  seq integer NOT NULL,
  type text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, seq)
);
