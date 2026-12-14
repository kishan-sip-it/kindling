-- The v1 production schema exactly as Base.metadata.create_all built it
-- (models.py at commit 6930945, SQLAlchemy 2.0 + psycopg2): native enums,
-- CHAR(36) ids, naive timestamps, foreign keys without ON DELETE.
-- Written by hand; tests/migration_helpers.py loads it into a fresh schema.

CREATE TYPE leadstatus AS ENUM ('new', 'contacted', 'qualified', 'won', 'lost');
CREATE TYPE userrole AS ENUM ('admin', 'member');

CREATE TABLE users (
    id character(36) NOT NULL,
    email character varying(255) NOT NULL,
    full_name character varying(255) NOT NULL,
    hashed_password character varying(255) NOT NULL,
    role userrole NOT NULL,
    is_active boolean NOT NULL,
    created_at timestamp without time zone,
    CONSTRAINT users_pkey PRIMARY KEY (id)
);
CREATE UNIQUE INDEX ix_users_email ON users USING btree (email);

CREATE TABLE leads (
    id character(36) NOT NULL,
    name character varying(255) NOT NULL,
    email character varying(255) NOT NULL,
    phone character varying(50),
    company character varying(255),
    company_size character varying(50),
    message text,
    source character varying(100),
    status leadstatus NOT NULL,
    assigned_to_id character(36),
    created_at timestamp without time zone,
    updated_at timestamp without time zone,
    CONSTRAINT leads_pkey PRIMARY KEY (id),
    CONSTRAINT leads_assigned_to_id_fkey FOREIGN KEY (assigned_to_id) REFERENCES users (id)
);
CREATE INDEX ix_leads_email ON leads USING btree (email);
CREATE INDEX ix_leads_status ON leads USING btree (status);

CREATE TABLE notes (
    id character(36) NOT NULL,
    lead_id character(36) NOT NULL,
    author_id character(36) NOT NULL,
    content text NOT NULL,
    created_at timestamp without time zone,
    CONSTRAINT notes_pkey PRIMARY KEY (id),
    CONSTRAINT notes_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads (id),
    CONSTRAINT notes_author_id_fkey FOREIGN KEY (author_id) REFERENCES users (id)
);

CREATE TABLE activity_log (
    id character(36) NOT NULL,
    lead_id character(36) NOT NULL,
    actor_id character(36),
    action character varying(100) NOT NULL,
    detail text,
    created_at timestamp without time zone,
    CONSTRAINT activity_log_pkey PRIMARY KEY (id),
    CONSTRAINT activity_log_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads (id),
    CONSTRAINT activity_log_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES users (id)
);
