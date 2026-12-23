/** Starter definitions only. The person sets the target; there are no figures. */
export interface KpiTemplate { name: string; definition: string; formula: string; unit: string; direction: "higher" | "lower"; frequency: "daily" | "weekly" | "monthly" | "quarterly" | "annual" }

const t = (name: string, definition: string, formula: string, unit: string, direction: KpiTemplate["direction"], frequency: KpiTemplate["frequency"] = "monthly"): KpiTemplate => ({ name, definition, formula, unit, direction, frequency });

export const kpiTemplates: Record<string, KpiTemplate[]> = {
  Finance: [
    t("Collection rate", "Share of invoiced money received in the period.", "Cash collected / Amount invoiced × 100", "%", "higher"),
    t("Days sales outstanding", "Average days taken to be paid.", "Receivables / Credit sales × Days in period", "days", "lower"),
    t("Budget variance", "How far spend is from budget, above or below.", "|Actual − Budget| / Budget × 100", "%", "lower"),
    t("Operating margin", "Operating profit as a share of revenue.", "Operating profit / Revenue × 100", "%", "higher", "quarterly"),
  ],
  Commercial: [
    t("Win rate", "Share of decided opportunities that were won.", "Won / (Won + Lost) × 100", "%", "higher", "quarterly"),
    t("New sales value", "Value of business won in the period.", "Sum of won opportunities", "", "higher"),
    t("Pipeline coverage", "Open pipeline compared with the sales target.", "Open pipeline / Sales target", "times", "higher"),
  ],
  Operations: [
    t("SLA achievement", "Share of requests completed within the agreed time.", "Requests on time / Requests completed × 100", "%", "higher", "weekly"),
    t("First-time-right rate", "Share of work that needed no rework.", "Items with no rework / Items completed × 100", "%", "higher"),
    t("Backlog", "Requests still open at the end of the period.", "Count of open requests", "requests", "lower", "weekly"),
  ],
  HR: [
    t("Staff attrition", "Leavers as a share of average headcount.", "Leavers / Average headcount × 100", "%", "lower"),
    t("Absence rate", "Scheduled time lost to absence.", "Hours absent / Hours scheduled × 100", "%", "lower"),
    t("Time to hire", "Average days from opening a vacancy to an accepted offer.", "Total days to hire / Hires", "days", "lower", "quarterly"),
  ],
  "Customer experience": [
    t("Customer satisfaction", "Share of responses that were satisfied.", "Satisfied responses / All responses × 100", "%", "higher"),
    t("First contact resolution", "Share of queries solved on the first contact.", "Resolved first time / All queries × 100", "%", "higher", "weekly"),
    t("Average response time", "Average time to first reply.", "Total response time / Queries", "hours", "lower", "weekly"),
  ],
  "Legal and compliance": [
    t("Obligations met on time", "Regulatory obligations completed by their due date.", "Met on time / Due × 100", "%", "higher"),
    t("Overdue compliance actions", "Actions past their due date.", "Count of overdue actions", "actions", "lower"),
    t("Contract review time", "Average working days to review a contract.", "Total review days / Contracts reviewed", "days", "lower"),
  ],
  Technology: [
    t("System availability", "Share of planned time systems were working.", "(Planned time − Down time) / Planned time × 100", "%", "higher"),
    t("Incident resolution time", "Average hours to restore service.", "Total restore hours / Incidents", "hours", "lower"),
    t("Security actions overdue", "Security fixes past their due date.", "Count of overdue fixes", "actions", "lower"),
  ],
  Procurement: [
    t("Purchase cycle time", "Average days from request to order.", "Total days / Orders placed", "days", "lower"),
    t("On-time supplier delivery", "Orders delivered by the agreed date.", "On-time deliveries / Deliveries × 100", "%", "higher"),
    t("Spend under contract", "Spend covered by an agreed contract.", "Contracted spend / All spend × 100", "%", "higher", "quarterly"),
  ],
  Marketing: [
    t("Qualified leads", "Leads accepted by sales.", "Count of qualified leads", "leads", "higher"),
    t("Cost per qualified lead", "Marketing spend for each qualified lead.", "Marketing spend / Qualified leads", "", "lower"),
    t("Lead conversion rate", "Share of leads that became customers.", "New customers / Leads × 100", "%", "higher", "quarterly"),
  ],
  "Research and development": [
    t("Milestones delivered on time", "Project milestones met by their date.", "Met on time / Due × 100", "%", "higher", "quarterly"),
    t("Time to launch", "Average months from approval to launch.", "Total months / Launches", "months", "lower", "annual"),
    t("Revenue from new products", "Share of revenue from recently launched products.", "New product revenue / All revenue × 100", "%", "higher", "annual"),
  ],
  "Risk and audit": [
    t("Audit actions closed on time", "Agreed audit actions completed by their date.", "Closed on time / Due × 100", "%", "higher", "quarterly"),
    t("High risks without a response", "High risks with no agreed action.", "Count of such risks", "risks", "lower"),
    t("Audit plan completed", "Planned audits finished so far.", "Audits completed / Audits planned × 100", "%", "higher", "quarterly"),
  ],
};
