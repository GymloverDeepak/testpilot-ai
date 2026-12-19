# Production image for the TestPilot AI backend (Render).
# The Playwright base image already contains Chromium and its system libraries,
# pinned to the same version as the "playwright" npm package (1.66.1).
FROM mcr.microsoft.com/playwright:v1.66.1-noble

ENV NODE_ENV=production \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    NODE_OPTIONS=--max-old-space-size=256

WORKDIR /app

# Production uses PostgreSQL (DATABASE_URL), so the optional local SQLite driver is skipped.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional && npm cache clean --force

COPY src ./src

# Run as the image's unprivileged user.
USER pwuser
EXPOSE 5000
CMD ["node", "src/server.js"]
