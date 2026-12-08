---
description: Take the next task of docs/ROADMAP.md; start it when it is ready or show a summary and wait for confirmation.
argument-hint: "[ID | ?] [--confirm]"
---

Read the available `flow-next` skill's SKILL.md and follow it in the current Pi conversation, with the arguments `$ARGUMENTS`. The task is started and implemented in this conversation; do not hand the implementation to another agent by default. Ordinary harness delegation stays available and must not be skipped: read-only independent verification when the work is high risk or the repository requires it, read-only exploration when discovery exceeds the evidence budget, and a bounded implementation writer only when the harness's own triggers call for it. Those agents never commit, push, create or switch branches, open or merge a pull request, or answer the person's decisions. Check the gate first and write nothing if it fails. Never create or switch branches, never commit, push or open a pull request, and never chain to the following task; delivery belongs to the person with `/flow-commit` and `/flow-pr`. A row whose `Notas` start with «Migrada; sin verificar» is verified, never implemented directly. If the skill cannot be located, report that limitation and stop instead of guessing its contract.

Always respond to the person in Spanish (reports, questions, clarifications, blockers and limitations), regardless of this prompt's language; artifacts the workflow writes (commit messages, PR text, relayed payloads) keep their own language rules, and identifiers and paths stay unchanged.
