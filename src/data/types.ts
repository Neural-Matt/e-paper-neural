export type StatusTone = "positive" | "warning" | "critical" | "neutral";

export type Severity = "Critical" | "High" | "Medium" | "Low" | "Positive";

export interface User {
  id: string;
  name: string;
  role: string;
  initials: string;
  department: string;
  /** Used for calendar invites and email reminders. */
  email?: string;
}

/** Link between a work item and the calendar event created for it. */
export interface CalendarLink {
  provider: "google" | "microsoft";
  eventId: string;
  /** Fingerprint of the fields last pushed, so edits re-sync and unchanged items do not. */
  hash: string;
  syncedAt: string;
}

export interface Department {
  id: string;
  name: string;
  owner: string;
}

export interface TaskItem {
  id: string;
  title: string;
  owner?: string;
  department: string;
  priority: "Low" | "Medium" | "High" | "Critical";
  status: "Open" | "In Progress" | "Blocked" | "Completed";
  dueDate?: string;
  updatedAt: string;
  createdAt: string;
  relatedRecordId?: string;
  source: string;
  calendar?: CalendarLink;
}

export interface KPI {
  id: string;
  label: string;
  value: string;
  delta: string;
  deltaDirection: "up" | "down" | "flat";
  context: string;
  tone: StatusTone;
  actual?: number;
  target?: number;
  previousActual?: number;
  unit?: "currency" | "percent" | "count";
  owner?: string;
  department?: string;
  source?: string;
  strategicImportance?: number;
  lastUpdated?: string;
}

export interface HealthDimension {
  label: string;
  score: number;
}

export interface ExecutiveStory {
  id: string;
  title: string;
  category: string;
  severity: "Low" | "Medium" | "High" | "Critical";
  owner: string;
  summary: string;
  whyItMatters: string;
  businessImpact: string;
  recommendedAction: string;
  confidence: number;
  sources: string[];
  updatedAt: string;
}

export interface DecisionItem {
  id: string;
  title: string;
  owner: string;
  businessArea: string;
  deadline: string;
  impact: string;
  status?: "Pending" | "Approved" | "Deferred" | "Delegated";
  outcomeNote?: string;
  decidedAt?: string;
}

export interface ActionItem {
  id: string;
  title: string;
  owner: string;
  department: string;
  dueDate: string;
  priority: "Low" | "Medium" | "High" | "Critical";
  story: string;
  status: "Open" | "In Progress" | "Blocked" | "Completed" | "Overdue";
  impact: string;
  comment: string;
  updatedAt?: string;
  createdAt?: string;
  relatedRecordId?: string;
  calendar?: CalendarLink;
}

export interface ProjectItem {
  id: string;
  name: string;
  progress: number;
  expectedProgress: number;
  status: "On Track" | "At Risk" | "Delayed" | "Completed";
  owner: string;
  department: string;
  budget: number;
  budgetSpent?: number;
  dueDate: string;
  blockers: string;
  blockerSeverity?: "None" | "Medium" | "High" | "Critical";
  milestone: string;
  milestoneDueDate?: string;
  lastUpdated?: string;
  strategicImportance?: number;
}

export interface Opportunity {
  id: string;
  account: string;
  sector: string;
  stage:
    | "Lead"
    | "Qualified"
    | "Discovery"
    | "Proposal"
    | "Commercial Review"
    | "Negotiation"
    | "Won"
    | "Lost";
  previousStage?:
    | "Lead"
    | "Qualified"
    | "Discovery"
    | "Proposal"
    | "Commercial Review"
    | "Negotiation"
    | "Won"
    | "Lost";
  value: number;
  probability: number;
  owner: string;
  daysInStage: number;
  atRisk: boolean;
  nextAction?: string;
  expectedCloseDate?: string;
  stageChangedAt?: string;
  lastActivityAt?: string;
  department?: string;
  strategicImportance?: number;
}

export interface FinanceMetric {
  id: string;
  label: string;
  value: string;
  delta: string;
  tone: StatusTone;
}

export interface FinanceLedgerItem {
  id: string;
  category: string;
  budget: number;
  actual: number;
  owner: string;
  department: string;
}

export interface ReceivableItem {
  id: string;
  account: string;
  amount: number;
  dueDate: string;
  owner: string;
  status: "Current" | "Overdue";
}

export interface OperationMetric {
  id: string;
  label: string;
  value: string;
  tone: StatusTone;
  target?: number;
  actual?: number;
  department?: string;
  lastUpdated?: string;
  source?: string;
}

export interface DataSourceItem {
  id: string;
  name: string;
  status: "Healthy" | "Delayed" | "Error";
  lastRefreshed: string;
  records: number;
  owner: string;
  frequency: string;
  health: number;
  expectedFreshnessHours?: number;
}

export interface AskTitanResponse {
  question: string;
  answer: string;
  confidence: number;
  sources: string[];
  highlights: Array<{ label: string; value: string }>;
  table: Array<Record<string, string>>;
}

export interface Signal {
  id: string;
  type: string;
  category: "Tasks" | "Projects" | "KPI" | "Commercial" | "Finance" | "Operations" | "Data Quality";
  severity: Severity;
  title: string;
  description: string;
  whyItMatters: string;
  owner: string;
  department: string;
  source: string;
  evidence: string[];
  recommendedAction: string;
  confidenceScore: number;
  detectedDate: string;
  relatedRecordId: string;
  financialImpact?: number;
  daysOverdue?: number;
  varianceFromTarget?: number;
  strategicImportance?: number;
  executiveRelevance?: number;
  departmentsAffected?: number;
  rankScore?: number;
  rankExplanation?: string;
  staleDataWarning?: boolean;
}

export interface StoryPack {
  leadStory: Signal | null;
  topFiveStories: Signal[];
  criticalRisks: Signal[];
  wins: Signal[];
  decisionsRequired: DecisionItem[];
  overdueCommitments: ActionItem[];
}

export interface DataQualityReport {
  lastRefreshTime: string;
  recordsProcessed: number;
  missingOwners: number;
  missingDueDates: number;
  staleRecords: number;
  duplicateWarnings: number;
  failedSources: number;
  overallScore: number;
  warnings: string[];
}

export interface DemoDataBundle {
  organisationName: string;
  users: User[];
  departments: Department[];
  tasks: TaskItem[];
  actions: ActionItem[];
  projects: ProjectItem[];
  opportunities: Opportunity[];
  kpis: KPI[];
  financeMetrics: FinanceMetric[];
  financeLedger: FinanceLedgerItem[];
  receivables: ReceivableItem[];
  operationMetrics: OperationMetric[];
  dataSources: DataSourceItem[];
  decisions: DecisionItem[];
  healthDimensions: HealthDimension[];
  charts: Record<string, unknown>;
}

export interface AiConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface CalendarSettings {
  provider: "none" | "google" | "microsoft";
  /** OAuth client IDs; NEXT_PUBLIC_GOOGLE_CLIENT_ID / NEXT_PUBLIC_MS_CLIENT_ID are used when blank. */
  googleClientId: string;
  microsoftClientId: string;
  /** Push new and changed actions to the calendar automatically. */
  autoSync: boolean;
  /** Invite the owner (by email) so the item lands in their own calendar. */
  inviteOwners: boolean;
  /** Who connected, for display. */
  account: string;
}

export interface NotificationSettings {
  /** Desktop notifications while Titan is open in a tab. */
  browser: boolean;
  /** Daily email digest to each owner (needs RESEND_API_KEY on the server). */
  email: boolean;
  /** "Due soon" window, in days. */
  dueSoonDays: number;
}

export interface WorkspaceSettings {
  organisationName: string;
  userName: string;
  userRole: string;
  currency: string;
  /** The signed-in user's email, for their own reminders. */
  userEmail: string;
  ai: AiConfig;
  calendar: CalendarSettings;
  notifications: NotificationSettings;
  /** Setup checklist dismissed on the Command Centre. */
  setupDismissed: boolean;
}

export type CollectionKey =
  | "users"
  | "tasks"
  | "actions"
  | "projects"
  | "opportunities"
  | "kpis"
  | "financeMetrics"
  | "financeLedger"
  | "receivables"
  | "operationMetrics"
  | "dataSources"
  | "decisions";

export interface TitanAnswer {
  intent: string;
  answer: string;
  relevantNumber: string;
  supportingRecords: Array<Record<string, string>>;
  sources: string[];
  confidenceScore: number;
  recommendedNextAction?: string;
  factualSummary: string;
  narrativeSource: "Local Engine" | "AI Narrative";
  followUps?: string[];
}
