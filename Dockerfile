FROM node:22-slim
ARG GEMINI_CLI_VERSION=latest
ARG CODEX_CLI_VERSION=latest
# ca-certificates: Codex (Rust) uses the system certificate store; bubblewrap: its sandbox
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates bubblewrap \
 && rm -rf /var/lib/apt/lists/*
RUN npm install -g @google/gemini-cli@${GEMINI_CLI_VERSION} @openai/codex@${CODEX_CLI_VERSION} \
 && npm cache clean --force
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev && npm cache clean --force
COPY server.js ./
COPY prompts ./prompts
USER node
ENV NODE_ENV=production PORT=8790
EXPOSE 8790
CMD ["node", "server.js"]
