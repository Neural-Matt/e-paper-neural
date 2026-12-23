-- Records refer to departments by name, so a name must identify exactly one unit.
create unique index org_unit_name on org_unit(tenant_id, lower(name));
create index audit_entity on audit_log(tenant_id, entity, id desc);
