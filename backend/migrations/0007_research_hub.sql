-- The personal workbench project remains the canonical project record.
CREATE TABLE labspace.research_hubs (
    project_id text PRIMARY KEY REFERENCES labspace.workbench_projects(id) ON DELETE RESTRICT,
    enabled_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE labspace.research_members (
    project_id text NOT NULL REFERENCES labspace.research_hubs(project_id) ON DELETE RESTRICT,
    member_id text NOT NULL,
    role text NOT NULL CHECK (role IN ('editor','reviewer','viewer')),
    added_by text NOT NULL,
    added_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(project_id, member_id)
);
CREATE INDEX research_members_member_idx ON labspace.research_members(member_id, project_id);

CREATE TABLE labspace.research_objects (
    id text PRIMARY KEY,
    project_id text NOT NULL REFERENCES labspace.research_hubs(project_id) ON DELETE RESTRICT,
    kind text NOT NULL CHECK (kind IN ('sample','dataset','reference','sop','training','field_plot','observation','sequencing','result','milestone','action','handover')),
    code text NOT NULL UNIQUE,
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
    payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
    state text NOT NULL,
    owner text NOT NULL,
    revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
    due_date date,
    assigned_to text,
    reviewer text,
    slot_key text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(project_id,id),
    CHECK(slot_key IS NULL OR (kind='sample' AND state='stored'))
);
CREATE UNIQUE INDEX research_sample_slot_unique ON labspace.research_objects(slot_key) WHERE slot_key IS NOT NULL;
CREATE INDEX research_objects_project_kind_idx ON labspace.research_objects(project_id,kind,updated_at DESC,id);

CREATE TABLE labspace.research_object_versions (
    project_id text NOT NULL,
    object_id text NOT NULL,
    revision integer NOT NULL,
    actor text NOT NULL,
    action text NOT NULL,
    snapshot jsonb NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(project_id,object_id,revision),
    FOREIGN KEY(project_id,object_id) REFERENCES labspace.research_objects(project_id,id) ON DELETE RESTRICT
);
CREATE TABLE labspace.research_relations (
    project_id text NOT NULL REFERENCES labspace.research_hubs(project_id) ON DELETE RESTRICT,
    origin_id text NOT NULL,
    target_id text NOT NULL,
    target_revision integer NOT NULL,
    relation text NOT NULL CHECK(relation IN ('derived_from','uses','measures','fulfills','contains')),
    created_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(project_id,origin_id,target_id,relation),
    FOREIGN KEY(project_id,origin_id) REFERENCES labspace.research_objects(project_id,id) ON DELETE RESTRICT,
    FOREIGN KEY(project_id,target_id) REFERENCES labspace.research_objects(project_id,id) ON DELETE RESTRICT,
    FOREIGN KEY(project_id,target_id,target_revision) REFERENCES labspace.research_object_versions(project_id,object_id,revision) ON DELETE RESTRICT,
    CHECK(origin_id<>target_id)
);
CREATE INDEX research_relations_target_idx ON labspace.research_relations(project_id,target_id);

CREATE TABLE labspace.research_events (
    id bigserial PRIMARY KEY,
    project_id text NOT NULL REFERENCES labspace.research_hubs(project_id) ON DELETE RESTRICT,
    actor text NOT NULL,
    event text NOT NULL,
    entity_id text,
    message text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX research_events_project_idx ON labspace.research_events(project_id,id DESC);

ALTER TABLE labspace.labops_eln_entries
    ADD COLUMN research_project_id text REFERENCES labspace.research_hubs(project_id) ON DELETE RESTRICT,
    ADD COLUMN research_revision integer NOT NULL DEFAULT 0 CHECK(research_revision>=0),
    ADD COLUMN research_reviewed_by text,
    ADD COLUMN research_submitted_by text,
    ADD COLUMN research_template_snapshot jsonb;
CREATE INDEX research_eln_project_idx ON labspace.labops_eln_entries(research_project_id,updated_at DESC) WHERE research_project_id IS NOT NULL;
CREATE TABLE labspace.research_eln_versions (
    entry_id text NOT NULL REFERENCES labspace.labops_eln_entries(id) ON DELETE RESTRICT,
    revision integer NOT NULL,
    actor text NOT NULL,
    action text NOT NULL,
    snapshot jsonb NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(entry_id,revision)
);
CREATE TABLE labspace.research_eln_links (
    project_id text NOT NULL,
    entry_id text NOT NULL REFERENCES labspace.labops_eln_entries(id) ON DELETE RESTRICT,
    object_id text NOT NULL,
    created_by text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(entry_id,object_id),
    FOREIGN KEY(project_id,object_id) REFERENCES labspace.research_objects(project_id,id) ON DELETE RESTRICT
);
CREATE TABLE labspace.research_file_refs (
    project_id text NOT NULL,
    object_id text NOT NULL,
    file_id text NOT NULL,
    source text NOT NULL,
    path text NOT NULL,
    byte_size bigint NOT NULL,
    modified text NOT NULL,
    added_by text NOT NULL,
    added_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(project_id,object_id,file_id),
    FOREIGN KEY(project_id,object_id) REFERENCES labspace.research_objects(project_id,id) ON DELETE RESTRICT
);
