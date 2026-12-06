FROM oven/bun:1.3.8-alpine AS base
WORKDIR /app

FROM base AS deps
COPY package.json bun.lock* bun.lockb* ./
RUN bun install

FROM deps AS builder
COPY . .
RUN bunx prisma generate

FROM base AS runner
ENV NODE_ENV=production
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/src ./src
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/prisma ./prisma
# Prisma client. Lives outside src/ because compose mounts ./src as a volume and
# would hide what the image generated.
COPY --from=builder /app/generated ./generated
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder /app/tsconfig.json ./tsconfig.json
# bunfig.toml loads the aliases (@db, @generated, …) at runtime.
COPY --from=builder /app/bunfig.toml ./bunfig.toml
EXPOSE 8002
CMD ["bun", "run", "src/index.ts"]
