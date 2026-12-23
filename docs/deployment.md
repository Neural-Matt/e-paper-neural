# Turning on shared mode

1. Create a PostgreSQL database. Its user must be allowed to create roles.
2. Run `DATABASE_URL=... npm run db:migrate`.
3. Set the "Shared mode" variables from `.env.example` in the host. Leave `TITAN_LOCAL_DB` off.
4. Deploy, open `/setup`, and create the organisation with your setup code.
5. Clear `TITAN_SETUP_CODE` and redeploy, so no one else can create one.
6. Invite people in Settings. Without email configured, copy the link and send it yourself.
7. In the browser that holds existing data, open Settings and choose **Copy them to this organisation**. Sample data is copied too if it was never removed. The browser's copy is kept.

Run `npm run db:migrate` before each later deployment. Never edit a migration that has been applied; add a new file.

## Backups
Titan does not make backups itself. Turn on automated backups with your database provider and test a restore before relying on them. The JSON backup in Settings covers only the records you can see.
