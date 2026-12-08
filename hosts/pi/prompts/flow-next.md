---
description: Take the next task of docs/ROADMAP.md; start it when it is ready or show a summary and wait for confirmation.
argument-hint: "[ID | ?] [--confirm]"
---

Read the available `flow-next` skill's SKILL.md and follow it in the current Pi conversation, with the arguments `$ARGUMENTS`. Do not delegate: the task is started and implemented in this conversation. Check the gate first and write nothing if it fails. Never create or switch branches, never commit, push or open a pull request, and never chain to the following task; delivery belongs to the person with `/flow-commit` and `/flow-pr`. A row whose `Notas` start with «Migrada; sin verificar» is verified, never implemented directly. If the skill cannot be located, report that limitation and stop instead of guessing its contract.

Always respond to the person in Spanish (reports, questions, clarifications, blockers and limitations), regardless of this prompt's language; artifacts the workflow writes (commit messages, PR text, relayed payloads) keep their own language rules, and identifiers and paths stay unchanged.
