# Workflows and approvals

A workflow starts something, checks conditions, and runs steps in order. The code is `src/server/flow.ts` and `src/components/flow`. Workflows need shared mode. Only people with `workflows.manage` can create or change them.

## Triggers

| Label on screen | What starts it |
| --- | --- |
| Someone fills in a form | A staff member sends a request |
| A tracker row matches | A row in a tracker meets the conditions, optionally a number of days past a date |
| A Titan record matches | The same, for a type of record. The workflow owner must be able to read all of that type. |
| On a schedule | A regular day |

An automatic workflow starts once for each row or record, at most 50 in one pass. A scheduled one starts once on each due day. "Check what it would start on" shows how many would match.

## Steps

A workflow has 1 to 20 steps.

| Step | Does | Settings |
| --- | --- | --- |
| Approval | Asks people to decide | 1 to 10 approvers; all must approve, or any one; late after 1 to 2,000 working hours (default 24); who to tell when late |
| Commitment | Creates a commitment | Title, owner, days to complete, priority |
| Notification | Tells people | People and message |

Approvers can be: the requester (for commitments and notices), their manager, their department head, the executive contact, the workflow owner, a named person, a role, or a person chosen in a form question.

Titles and messages can include a form answer, written as `[Question label]`.

## Conditions

A step can have up to 10 conditions ("Only do this step if"): is, is not, above, below, blank, not blank. All must hold, or the step is skipped.

## Approvals

- Nobody approves their own request. The requester is replaced by their manager, department head or the executive contact.
- In an "all" step, one person cannot fill two places. If a place cannot be filled, the request stops with "Needs attention".
- "Reject" and "Send back" need a reason of at least 3 characters.
- "Change and send again" starts a new round from the first step. All approvals are needed again.
- A request keeps the questions and steps it started with. Changing the workflow does not change it.

Status labels: Waiting for approval, Approved, Finished, Not approved, Sent back for changes, Cancelled, Needs attention.

## Late steps

When an approval is past its time, the approver is told. Later, one escalation goes to the step's chosen person, or the approver's manager, or the executive contact. Escalation only informs them. It does not let them approve.

Late notices are sent only after the organisation's earliest send time. See [notification-matrix.md](notification-matrix.md#approvals-and-workflows-flowts).

## Delegation

On the "Delegation" tab, "Hand over your approvals".

- You can hand over only your own approvals, to another active staff member.
- A delegation has a start and end date (up to 366 days) and a reason.
- You can limit it to certain workflows, or to an amount in one currency. A request with no amount, or another currency, is not covered by an amount limit.
- The delegate cannot approve their own request and cannot pass the authority on.
- You can still approve yourself.
- It ends on its own, or with "End now" (by you, or someone with `tenant.manage`).

## Automatic steps and the workflow owner

Automatic steps run with the current access of the person who last saved the workflow. If that person is no longer active, automatic workflows do not start, and no notice is sent. A commitment step in a running request stops with "Needs attention". "Try again" is available to `workflows.manage`.

## Templates

| Template | Main approvals |
| --- | --- |
| Purchase requisition | Department head; executive if the total is above 10,000; then a commitment to the requester |
| Expense | Manager; head if above 5,000 |
| Invoice approval | Head; executive if above 20,000 |
| Overdue invoice collection | Automatic: receivables above 50,000 and more than 30 days past due |

Other templates: Recruitment request, Leave request, Employee onboarding, Contract approval, Customer escalation, Incident management, Corrective action plan, Legal and compliance review, New project approval, Management directive. Check the steps before you switch a template on.

Workflows need the background scheduler for automatic starts and late notices. See [architecture.md](architecture.md#background-work).
