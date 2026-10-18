# Prompts for Claude Code

## First session (start of the project)

```
Read CLAUDE.md, then read the spec and the R1 plan it points to, fully.

Before writing code:
1. Tell me in plain language what you understood we are building in R1, and anything in the spec or plan that looks wrong, risky or missing.
2. Propose your design system direction (look and feel) and the project structure, and wait for my OK.

Then build milestone M1 only. Test first, commit often, log important choices in docs/decisions.md. When M1 is done, show me how to run it and what you verified, and stop.
```

## Each next milestone

```
Continue with milestone M<number> from the R1 plan. Check the "done when" list before you start and prove every item when you finish (show the test results). Tell me anything you need from me.
```

## When something breaks

```
<paste the error or describe what you saw>
Find the root cause before fixing. Add a test that reproduces it, then fix.
```

## Before calling a milestone finished

```
Review everything built in this milestone against the spec and the non-negotiables. List real problems only, fix them, then summarise.
```
