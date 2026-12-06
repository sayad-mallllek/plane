# Architecture

## Current Backend

The project's official backend is implemented in TypeScript.

Every new feature, fix, refactor or improvement must be done exclusively in the TypeScript implementation.

## Legacy Django Code

The `api/` folder contains the old Django/Python implementation.

This structure was kept only as a reference for looking up business rules, legacy behavior, endpoints and existing processes.

### Rules

- Do not create new Django code.
- Do not fix bugs in the Django implementation.
- Do not add Django endpoints.
- Do not generate Django migrations.
- Do not change Django models, except when explicitly requested.
- Treat the Django code as read-only.
- Use the Django code only to understand legacy behavior during the migration or the TypeScript implementation.

### When analyzing the project

When there are equivalent implementations in Django and TypeScript:

1. Consider the TypeScript implementation the source of truth.
2. Use the Django code only for historical reference.
3. Never propose solutions based on expanding or continuing the Django architecture.
4. Every new implementation must follow the project's current TypeScript patterns.
