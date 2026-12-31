ALTER TABLE labspace.research_objects DROP CONSTRAINT research_objects_kind_check;
ALTER TABLE labspace.research_objects ADD CONSTRAINT research_objects_kind_check CHECK(kind IN
 ('sample','dataset','reference','sop','training','field_plot','observation','sequencing','result','milestone','action','handover','workflow','breeding'));
CREATE TABLE labspace.research_seed_refs (
 project_id text NOT NULL,
 object_id text NOT NULL,
 seed_row_id bigint NOT NULL,
 seed_table_id bigint NOT NULL,
 label text NOT NULL,
 material text NOT NULL DEFAULT '',
 batch text NOT NULL DEFAULT '',
 added_by text NOT NULL,
 added_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,object_id,seed_row_id),
 FOREIGN KEY(project_id,object_id) REFERENCES labspace.research_objects(project_id,id) ON DELETE RESTRICT
);
CREATE TABLE labspace.research_workflow_runs (
 id text PRIMARY KEY,
 project_id text NOT NULL,
 template_id text NOT NULL,
 template_revision integer NOT NULL,
 run_key text NOT NULL,
 title text NOT NULL,
 started_on date NOT NULL,
 owner text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,id),
 UNIQUE(project_id,run_key),
 FOREIGN KEY(project_id,template_id,template_revision) REFERENCES labspace.research_object_versions(project_id,object_id,revision) ON DELETE RESTRICT
);
CREATE TABLE labspace.research_workflow_steps (
 project_id text NOT NULL,
 run_id text NOT NULL,
 step_no integer NOT NULL CHECK(step_no>0),
 action_id text NOT NULL,
 prerequisites integer[] NOT NULL DEFAULT '{}',
 PRIMARY KEY(project_id,run_id,step_no),
 UNIQUE(project_id,action_id),
 FOREIGN KEY(project_id,run_id) REFERENCES labspace.research_workflow_runs(project_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(project_id,action_id) REFERENCES labspace.research_objects(project_id,id) ON DELETE RESTRICT
);
