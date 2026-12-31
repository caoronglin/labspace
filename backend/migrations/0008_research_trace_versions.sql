-- Pin the exact version referenced by an ELN; a changed sample/data object
-- must not silently change the meaning of an earlier experiment.
ALTER TABLE labspace.research_eln_links ADD COLUMN object_revision integer;
UPDATE labspace.research_eln_links l SET object_revision=o.revision FROM labspace.research_objects o
 WHERE l.project_id=o.project_id AND l.object_id=o.id;
ALTER TABLE labspace.research_eln_links ALTER COLUMN object_revision SET NOT NULL;
ALTER TABLE labspace.labops_eln_entries ADD CONSTRAINT research_eln_project_entry_unique UNIQUE(research_project_id,id);
ALTER TABLE labspace.research_eln_links
 ADD CONSTRAINT research_eln_scope_fk FOREIGN KEY(project_id,entry_id)
    REFERENCES labspace.labops_eln_entries(research_project_id,id) ON DELETE RESTRICT,
 ADD CONSTRAINT research_eln_object_version_fk FOREIGN KEY(project_id,object_id,object_revision)
    REFERENCES labspace.research_object_versions(project_id,object_id,revision) ON DELETE RESTRICT;
