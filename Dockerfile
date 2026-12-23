FROM node:20-slim AS frontend-builder
WORKDIR /frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL
ENV VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY
RUN npm run build

FROM python:3.11-slim-bookworm

# Prevent Python from writing .pyc files and enable unbuffered logging
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV PYTHONPATH=/app

WORKDIR /app

# Install build dependencies and system tools
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Install Python requirements
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Install Playwright and chromium browser system dependencies
RUN playwright install --with-deps chromium

# Copy application files
COPY . .
COPY --from=frontend-builder /frontend/dist /app/frontend/dist

# Setup directories for persistent data storage
RUN mkdir -p backend/storage/uploads backend/storage/reports/screenshots

# Expose port (default 5000, overridden by Render's PORT env)
EXPOSE 5000

# One worker on purpose: job progress, the QA queue and desktop sign-in codes live in this process.
# Run with Gunicorn, using the port environment variable injected by Render
CMD ["sh", "-c", "gunicorn --bind 0.0.0.0:${PORT:-5000} --workers 1 --threads 4 --timeout 120 backend.app:app"]
