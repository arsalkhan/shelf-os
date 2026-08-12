# OpenAI Integration
Use OpenAI only through a secure backend/server workflow. Never expose API keys in client-side code.

Send:
- stable Coach instructions
- Daily Evidence Snapshot
- relevant Persona
- weekly focus
- relevant Goal context
- recent memory
- current session state

Prefer structured outputs for:
- next question
- observation
- Goal connection
- task recommendation
- workbook
- journal prompt
- experiment
- commitments
- memory candidates

Validate all critical mutations server-side before changing Todoist, Goals, Persona, memories or locks.
