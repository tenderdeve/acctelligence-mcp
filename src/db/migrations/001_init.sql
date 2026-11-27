CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Account data

CREATE TABLE countries (
  code char(2) PRIMARY KEY CHECK (code ~ '^[A-Z]{2}$'),
  name text NOT NULL UNIQUE
);

-- Joins tags into text in a way a generated column is allowed to use.
CREATE FUNCTION tags_to_text(tags text[]) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN array_to_string(tags, ' ');

CREATE TABLE companies (
  id text PRIMARY KEY CHECK (id ~ '^cmp_[0-9]+$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  domain text NOT NULL UNIQUE,
  website text NOT NULL,
  industry text NOT NULL,
  employees integer NOT NULL CHECK (employees > 0),
  country_code char(2) NOT NULL REFERENCES countries (code),
  city text NOT NULL,
  founded_year smallint CHECK (founded_year BETWEEN 1800 AND 2100),
  description text NOT NULL,
  tags text[] NOT NULL DEFAULT '{}',
  search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', name), 'A') ||
    setweight(to_tsvector('english', industry || ' ' || tags_to_text(tags)), 'B') ||
    setweight(to_tsvector('english', description), 'C')
  ) STORED,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX companies_search_idx ON companies USING gin (search_vector);
CREATE INDEX companies_country_idx ON companies (country_code);
CREATE INDEX companies_name_trgm_idx ON companies USING gin (name gin_trgm_ops);

CREATE TABLE contacts (
  id text PRIMARY KEY CHECK (id ~ '^cnt_[0-9]+$'),
  company_id text NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
  first_name text NOT NULL,
  last_name text NOT NULL,
  title text NOT NULL,
  department text NOT NULL,
  seniority text NOT NULL CHECK (seniority IN ('executive', 'vp', 'director', 'manager', 'senior', 'mid', 'junior')),
  city text,
  country_code char(2) REFERENCES countries (code),
  email text UNIQUE CHECK (email = lower(email)),
  linkedin_url text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX contacts_company_idx ON contacts (company_id);
CREATE INDEX contacts_title_trgm_idx ON contacts USING gin (title gin_trgm_ops);

-- Users and their activity

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  display_name text NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Contacts each user has enriched. Exports only show email and LinkedIn for these.
CREATE TABLE contact_enrichments (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  contact_id text NOT NULL REFERENCES contacts (id) ON DELETE CASCADE,
  enriched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, contact_id)
);

CREATE TABLE exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  csv text NOT NULL,
  row_count integer NOT NULL CHECK (row_count > 0),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX exports_expires_idx ON exports (expires_at);

-- OAuth 2.1 authorization server

CREATE TABLE oauth_clients (
  client_id text PRIMARY KEY,
  client_name text,
  redirect_uris text[] NOT NULL CHECK (cardinality(redirect_uris) > 0),
  token_endpoint_auth_method text NOT NULL
    CHECK (token_endpoint_auth_method IN ('none', 'client_secret_basic', 'client_secret_post')),
  client_secret_hash text,
  grant_types text[] NOT NULL
    CHECK (grant_types <@ ARRAY['authorization_code', 'refresh_token'] AND 'authorization_code' = ANY (grant_types)),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((token_endpoint_auth_method = 'none') = (client_secret_hash IS NULL))
);

-- A sign-in request waiting for the user to approve it.
CREATE TABLE oauth_pending_authorizations (
  id text PRIMARY KEY,
  client_id text NOT NULL REFERENCES oauth_clients (client_id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  code_challenge text NOT NULL,
  scopes text[] NOT NULL,
  resource text NOT NULL,
  state text,
  expires_at timestamptz NOT NULL
);

-- One grant per approval, so reusing a code or token can revoke everything linked to it.
CREATE TABLE oauth_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id text NOT NULL REFERENCES oauth_clients (client_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  scopes text[] NOT NULL,
  resource text NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE oauth_authorization_codes (
  code_hash text PRIMARY KEY,
  grant_id uuid NOT NULL REFERENCES oauth_grants (id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  code_challenge text NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);

CREATE TABLE oauth_tokens (
  token_hash text PRIMARY KEY,
  grant_id uuid NOT NULL REFERENCES oauth_grants (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('access', 'refresh')),
  scopes text[] NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX oauth_tokens_grant_idx ON oauth_tokens (grant_id);
CREATE INDEX oauth_tokens_expires_idx ON oauth_tokens (expires_at);
CREATE INDEX oauth_codes_grant_idx ON oauth_authorization_codes (grant_id);
CREATE INDEX oauth_codes_expires_idx ON oauth_authorization_codes (expires_at);
CREATE INDEX oauth_pending_expires_idx ON oauth_pending_authorizations (expires_at);
