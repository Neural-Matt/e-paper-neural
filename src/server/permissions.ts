import type { CollectionKey } from "@/data/types";

/** none < own (records assigned to me) < department (my unit and those below it) < all */
export type Scope = "none" | "own" | "department" | "all";
export type Resource = "people" | "work" | "decisions" | "projects" | "commercial" | "finance" | "performance" | "sources" | "issues";
export type Capability = "members.manage" | "roles.manage" | "tenant.manage" | "audit.read" | "decisions.decide" | "data.export" | "data.import" | "ai.use" | "issues.confidential" | "announcements.publish" | "updates.manage" | "workflows.manage";

export interface PermissionSet {
  resources: Partial<Record<Resource, { read: Scope; write: Scope }>>;
  capabilities: Capability[];
}

export const resourceOf: Record<CollectionKey, Resource> = {
  users: "people", tasks: "work", actions: "work", decisions: "decisions", projects: "projects", opportunities: "commercial",
  financeMetrics: "finance", financeLedger: "finance", receivables: "finance",
  kpis: "performance", operationMetrics: "performance", dataSources: "sources",
};
export const collections = Object.keys(resourceOf) as CollectionKey[];

const resources: Resource[] = ["people", "work", "decisions", "projects", "commercial", "finance", "performance", "sources", "issues"];
const every = (read: Scope, write: Scope, over: PermissionSet["resources"] = {}): PermissionSet["resources"] => ({
  ...Object.fromEntries(resources.map((r) => [r, { read, write }])),
  ...over,
});
const allCapabilities: Capability[] = ["members.manage", "roles.manage", "tenant.manage", "audit.read", "decisions.decide", "data.export", "data.import", "ai.use", "issues.confidential", "announcements.publish", "updates.manage", "workflows.manage"];
const executive: PermissionSet = { resources: every("all", "all"), capabilities: ["decisions.decide", "data.export", "data.import", "ai.use", "announcements.publish", "updates.manage", "workflows.manage"] };
// Only the most senior roles start with sight of confidential reports. Each organisation can widen or narrow this.
const chief: PermissionSet = { ...executive, capabilities: [...executive.capabilities, "issues.confidential"] };
const ownIssues = { read: "own", write: "own" } as const;
const people = { read: "all", write: "none" } as const;
const none = { read: "none", write: "none" } as const;

/** Starting roles for each new organisation. They are copied into the tenant, which can then change them. */
export const defaultRoles: Array<{ key: string; name: string; permissions: PermissionSet }> = [
  { key: "super_admin", name: "Super Administrator", permissions: { resources: every("all", "all"), capabilities: allCapabilities } },
  { key: "board_member", name: "Board Member", permissions: { resources: every("all", "none"), capabilities: ["ai.use"] } },
  { key: "group_ceo", name: "Group CEO", permissions: chief },
  { key: "ceo", name: "CEO", permissions: chief },
  { key: "managing_director", name: "Managing Director", permissions: executive },
  { key: "executive", name: "Executive Management", permissions: executive },
  { key: "head_of_department", name: "Head of Department", permissions: { resources: every("department", "department", { people }), capabilities: ["decisions.decide", "ai.use"] } },
  { key: "regional_manager", name: "Regional Manager", permissions: { resources: every("department", "department", { people }), capabilities: ["decisions.decide", "ai.use"] } },
  { key: "project_manager", name: "Project Manager", permissions: { resources: every("none", "none", { people, work: { read: "department", write: "department" }, projects: { read: "department", write: "department" }, decisions: { read: "own", write: "own" }, issues: { read: "department", write: "own" } }), capabilities: ["ai.use"] } },
  { key: "team_leader", name: "Team Leader", permissions: { resources: every("none", "none", { people, work: { read: "department", write: "department" }, projects: { read: "department", write: "own" }, performance: { read: "department", write: "none" }, issues: { read: "department", write: "own" } }), capabilities: ["ai.use"] } },
  { key: "employee", name: "Employee", permissions: { resources: every("none", "none", { people, work: { read: "own", write: "own" }, projects: { read: "own", write: "none" }, issues: ownIssues }), capabilities: ["ai.use"] } },
  { key: "auditor", name: "Auditor", permissions: { resources: every("all", "none"), capabilities: ["audit.read", "data.export"] } },
  { key: "consultant", name: "External Consultant", permissions: { resources: every("none", "none", { work: { read: "own", write: "own" }, projects: { read: "own", write: "none" }, issues: ownIssues }), capabilities: [] } },
  { key: "partner", name: "Client or External Partner", permissions: { resources: every("none", "none", { work: none, projects: { read: "own", write: "none" } }), capabilities: [] } },
];

export function scopeFor(set: PermissionSet, collection: CollectionKey, mode: "read" | "write"): Scope {
  return set.resources[resourceOf[collection]]?.[mode] ?? "none";
}
export const can = (set: PermissionSet, capability: Capability) => set.capabilities.includes(capability);
