# Development Process

This document defines the backend development workflow for this repository.

---

## Before Writing Backend Code

1. Read:
   - `docs/ARCHITECTURE.md`
   - `docs/CAPABILITIES.md`
   - `docs/TECH_DEBT.md`
2. State a short plan for multi-file work
3. Identify the layer you are changing
4. Check that the change respects the layer rules

For architectural changes, add a journal entry under `docs/dev-journal/`.

---

## Layer Discipline

The core rule is:

```
API → Services / Job Creation → Job Handlers → Providers
```

Additional rules:

- Only providers may import model libraries
- Job handlers may coordinate provider execution and artifact creation
- Services may support API, storage, DB, and compatibility concerns
- Agent tools must stay job-backed

If a change makes model selection leak into API endpoints, services, or agent logic, the
change is probably wrong.

---

## Adding a New Capability

1. Add capability schemas in `backend/app/capabilities/{name}.py`
2. Register capability metadata in `backend/app/capabilities/registry.py`
3. Implement one or more providers in `backend/app/providers/{name}/`
4. Register providers in `backend/app/providers/registry.py`
5. Add a handler in `backend/app/jobs/handlers/{name}.py`
6. Update docs:
   - `docs/CAPABILITIES.md`
   - `docs/WORKFLOWS.md`
7. Add integration tests

---

## Adding or Swapping a Provider

1. Create the provider implementation
2. Register a new `provider_key`
3. Optionally update `DEFAULT_PROVIDERS`
4. Do not change API contracts unless the capability contract itself changed

That is the primary maintainability goal of this architecture.

---

## Artifact Rules

Every produced file must have an artifact record.

Required considerations:

- correct `project_id`
- correct `producing_job_id`
- correct `parent_artifact_id`
- model metadata when model output produced it
- confidence only when real or explicitly heuristic

Do not store raw output paths as the primary job result.

---

## Code Review Checklist

- Are model libraries imported only from `backend/app/providers/`?
- Does the API stay capability-based rather than model-specific?
- Are outputs persisted as artifacts with lineage?
- Does the worker path go through `JobDispatcher`?
- Are docs updated if contracts changed?
- Is the agent layer still aligned with the backend architecture?

---

## Testing Expectations

At minimum for backend architecture changes:

- compile/import sanity
- integration coverage for upload → job → artifact flow
- coverage for artifact-scoped uploads, downloads, and waveform generation when those contracts change

---

## Documentation Expectations

Update docs whenever you change:

- public API shapes
- capability or provider availability
- artifact/job contracts
- architecture decisions
- known debt or migration state


## Pull request checks

The Checks workflow runs two jobs: frontend lint/typecheck/unit tests/production build on Node 22, and Python 3.11 fast backend tests plus the provider-import boundary guard. Both jobs must pass before merge under this workflow. Configure the named jobs as required branch checks to enforce that rule; a workflow file alone does not configure GitHub branch protection.

For frontend checks run `npm ci`, `npm run check` and `npm run build` from frontend. For backend checks install `backend/requirements-test.txt` into a clean Python 3.11 environment, then run `python -m pytest -q` and `python scripts/check_provider_imports.py` from the repository root. This fast-test environment uses fake providers and contains no model packages or checkpoints. Real-model smoke/benchmark runs stay separate.

The static import guard checks backend/app for model imports outside providers, including nested imports and common literal dynamic imports. It is not a runtime sandbox. Update its model-module list when adopting a library. Requirements-test.in records direct pins and requirements-test.txt records the resolved fast-test environment; regenerate in a clean environment and validate deliberately when changing them.

Use the PR template to report the concrete behavior, linked ticket, acceptance checks and actual validation. Distinguish fake-provider tests from model-quality evidence.
