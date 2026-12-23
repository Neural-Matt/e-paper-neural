# Security: what was checked, and what was not

This is the project's own testing. **It is not an independent review, a penetration test or a certification.** Get an outside review before wide use, and legal advice on Zambia's Data Protection Act.

## Checked by automated tests (`tests/server`)
| Risk | Test |
|---|---|
| One organisation reading another's data | API, direct ids, search, Ask Titan, webhooks, and SQL with the filter left out |
| Someone seeing more than their role allows | Records, trackers, meetings, documents, files, briefs, AI answers |
| Confidential reports leaking | Hidden from dashboards, search, briefs and AI. A reporter cannot be put in charge of their own report |
| Approving your own request, or lending more than you have | Refused, including through delegation |
| Password guessing | 10 tries for each account in 10 minutes, 30 a minute for each address |
| Requests forged from another site | Refused unless they come from Titan's own address |
| The server being used to reach private addresses | Private and local addresses refused in production |
| Instructions hidden in records | Marked as data to the AI, which has no tools and cannot change anything. Answers with unknown sources or figures are thrown away. This lowers the risk but does not remove it |

## How secrets are kept
- Passwords are hashed. Webhook tokens are stored only as fingerprints. Access keys for connections are encrypted with a key that is not in the database.
- On the Linode, the database has no password and cannot be reached from the network. Settings can be read only by Titan and the administrator.
- Copies of backups are encrypted before they leave the server. The server cannot open them.

## Known gaps
- No outside review, load test or virus scanning.
- A connection's address is checked just before it is used. An attacker who controls that address's DNS could in theory change it in between.
- Backups kept on the server itself are not encrypted.
- The browser-only mode keeps data unencrypted in that browser.
