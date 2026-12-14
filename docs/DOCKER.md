# Docker & Development Commands

No local Node.js or WASM toolchain required — everything runs inside Docker Compose.

```bash
# Start the development server (http://localhost:5173)
docker compose up app

# Run all unit + integration tests
docker compose run --rm test

# Run integration tests only
docker compose run --rm test-integration

# Check linting, formatting, and TypeScript
docker compose run --rm test npm run lint
docker compose run --rm test npm run format:check
docker compose run --rm test npx tsc --noEmit

# Apply Prettier formatting
docker compose run --rm test npm run format
```
