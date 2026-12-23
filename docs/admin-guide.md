# Administrator guide

This guide is for the person who looks after your organisation's Titan workspace. Setting up the server is covered in [deployment.md](deployment.md).

## Start the organisation

1. Open the setup page.
2. Enter the **Setup code** (ask whoever runs the server), **Organisation**, **Your name**, **Email** and **Password** (at least 12 characters).
3. Press **Create organisation**, then sign in.

If you already have records in this browser, go to **Settings** and use **Copy them to this organisation**.

## Turn on two-step verification

Go to **Settings**, find **Two-step verification**, and choose **Turn on**. Keep the backup codes somewhere safe.

New organisations require it from the start, unless that was unticked during setup. To change this, open **Administration**, **Organisation**, tick **Require two-step verification** and press **Save settings**.

## Set up departments

1. Open **Administration**, **Departments**.
2. Enter **Name**, **Type**, **Sits under** and **Head**. The head receives issues raised for that department.
3. Press **Add**.

You can delete a department only when it is empty. Renaming one moves its records with it.

## Invite people

1. Open **Administration**, **Members**.
2. Under **Invite someone**, enter **Name**, **Email**, **Role** and **Department**.
3. Press **Create invitation**, then **Copy link** and send it to the person. The link works once, for 7 days.

To cancel an invitation, press **Revoke** under **Pending invitations**.

## Change or remove someone

On **Members**, use **Edit** (job title, role, department, manager), **Suspend**, **Reactivate** or **Remove**.

Set each person's **Manager**. Reminders and approvals use it.

## Roles

Open **Administration**, **Roles**. For each **Area** choose **View** and **Change**: None, Their own, Their department or Everything. Tick extra rights under **Also allowed to**.

To make a new role, press **Create role**, or **Copy** an existing one. You cannot give more access than you have, or change your own role. A role that has been used cannot be deleted. See [roles-matrix.md](roles-matrix.md).

## Organisation settings

On **Organisation** set **Name**, **Currency**, **Time zone** and **Include details in emails**. With details off, emails say only that something needs attention, plus reference, status, priority and due date.

## Reminders and escalation

Open **Administration**, **Reminders & escalation**.

| Section | What to set |
| --- | --- |
| Working time | **Working days**, start and end of day, **Holidays** (use **Add holiday**) |
| Reminders | **Earliest send time**, **Hours before a confirmation reminder**, **Days before the deadline**, **Send a daily summary** and its time |
| Overdue steps | Who is told after how many working days |
| Contacts | **Executive contact**, the issue owner and the **Confidential report owner** |
| Issue response times | **Acknowledge within**, **Resolve within**, and whether only working hours count |

Press **Save reminder settings**.

Set the contacts. Without them, some escalations reach nobody.

## Make sure the scheduler runs

Reminders, escalation, automatic workflows, briefs and connections depend on it. Ask whoever runs the server to check `/api/health`. It should report the scheduler as `ok`. On a once-a-day schedule it will mostly say `late`.

## Data connections

Open **Connections** (needs the right to import data).

1. Press **New connection**.
2. Choose **Titan fetches from an address** or **Webhook**, and a tracker with a key column.
3. Match the columns. Add an **Access key** if the address needs one.
4. Press **Create connection**. For a webhook, copy the token now and press **I have saved the token**. It is shown once.

Use **Fetch now**, **New token** or **Remove access key** as needed. A connection runs as whoever last saved it. After three failures in a row, that person is told.

## Read the audit log

Open **Administration**, **Audit log**. Choose a **Kind** and press **View**, then **Load more**. You see record details only for areas you can read in full.

## Things administrators cannot see

Private trackers that are not shared with you, meetings you are not part of, and other people's brief editions.

## Someone lost their phone
They can sign in with a backup code. Without one, open **Administration**, **Members** and press **Reset two-step** beside their name. First check that it is really them asking, for example by calling them. They are signed out everywhere and set it up again at the next sign-in.

Keep at least two Super Administrators, because nobody can reset their own.

## Let IT manage accounts without seeing the business
Give them the role **IT Administrator**. They can invite, move and suspend ordinary staff, but see no finance, projects or decisions. Super Administrators get a notice each time access is given.

## Department names that do not match
Open **Administration**, **Departments**. If records use a name Titan does not know, such as "Ops", it is listed at the top. Choose the right department once. Titan moves the existing records and remembers the name.
