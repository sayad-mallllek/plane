⚠️ IMPORTANT

This project NO LONGER uses Django in production.

The `api/` folder contains legacy code for reference only.

All implementation must be done in the current TypeScript architecture.
Never suggest new solutions based on Django.

The api-ts folder is the reimplementation of the Django API. The Django API holds the API contracts, the types, the responses and everything as it worked before. Any missing endpoint, incorrect type, etc. must be checked against the old API and the frontend.

On top of that, we are adding features, so a feature will not always exist in the original API.

Whenever we create a new feature, the backend and the frontend must be built together, so the feature can be tested without requiring extra commands to create the frontend.

You must follow the existing visual pattern. Whenever you go through a screen and see anything referring to plans and payments, you must remove that piece and implement the feature so that it is actually available, because we are recreating premium features in the application.

Always check the component typing to avoid leaving wrong types or invalid props in the frontend.

Always generate memory files describing the architecture you create, in the project's .claude folder, so that use in other IDEs can take advantage of the generated memory.

Always add the knowledge you acquire about the project to the project folder, so other AI agents can read and understand the project scopes faster.

## Deploy

Staging server 10.1.2.12: follow `.claude/DEPLOY.md` and use `./deploy-homolog.sh` (password only through the `SSHPASS` variable, never in a file).
