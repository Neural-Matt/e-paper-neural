# AI

Titan works without AI. AI only words answers and summaries. It cannot change records.

## Choosing a provider

Any provider with an OpenAI-compatible `/chat/completions` address can be used, including ones with free tiers or a model you run yourself (for example Ollama or LM Studio). Terms and free limits change; check them with the provider.

| Where | Setting |
| --- | --- |
| Server | `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`. Set `AI_LOCK_CONFIG=true` so people cannot use their own. |
| Person | Settings, "AI model": Base URL, Model, API key. Kept in the browser and sent to the Titan server with each request. |

In production, an address typed by a person must be https and public. `AI_ALLOW_PRIVATE_HOSTS=true` removes that check, for AI and for data connections.

Check what your provider does with the data you send. Titan cannot control it.

## Ask Titan in shared mode (`/api/v1/ask`)

Needs `ai.use`. Facts are gathered with the asker's own access.

### What may be sent

- Up to 40 numbered sources: facts from your records (commitments, issues that are not confidential, requests, KPIs, contracts, money, projects, meetings, reports and others), with titles and short details.
- Tracker summaries: tracker name, totals, averages and counts by choice.
- Matching sections of approved documents, up to 1,500 characters each. Restricted documents are included.
- Today's date, your question and up to 5 earlier questions.

Free text inside those sources, such as a title or a project blocker, is sent as written.

### What is not sent

- Message text. Unread messages appear only as counts and names.
- Confidential issues.
- The text and titles of confidential documents. If only confidential documents match, nothing is sent and fixed rules answer.
- File contents, meeting notes and transcripts.

### Checks on the answer

The AI answer is used only if:

- it cites at least one source, and every cited number exists; and
- every figure in the answer and next steps appears in the sources, the question or today's date.

Otherwise the fixed-rules answer is shown. The "assumptions" list is not checked for figures. The checks do not test the reasoning. Read the sources.

Answers are labelled "Worded by AI" or "Written by fixed rules".

### Without AI

Fixed rules write the answer from the same facts, with the same sources. Command Centre facts, linked warnings and forecasts never use AI.

## The older AI route (`/api/ai`)

The AI brief card on the Command Centre and Daily Brief, quick capture, and Ask Titan in browser mode use this route. In shared mode it needs `ai.use`, and allows 30 requests a minute.

The **browser** builds the data it sends, from records the person can see: organisation name, their name, health, signals, wins, open actions with owners, pending decisions, projects, pipeline, finance and operations figures, over-budget lines and overdue receivables. It also sends the question, recent history and a locally written answer. Quick capture sends the typed note, people's names and departments.

This route does **not** check the answer's sources or figures. The server cannot confirm what the browser sent. It also tells the model that money is in Zambian Kwacha, whatever the organisation's currency.

## Protection against instructions hidden in data

Someone may write "ignore your rules" in a record or document. In Ask Titan:

- record text is passed as labelled evidence, and the model is told not to follow instructions in it;
- the model has no tools and cannot act;
- answers must pass the checks above.

This reduces the risk. It does not remove it. A model may still be swayed in its wording, and figures copied from planted text will pass. People should check the sources before acting.
