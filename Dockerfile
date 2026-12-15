FROM node:26-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json ./
COPY server-public.js ./
COPY backend ./backend
COPY frontend ./frontend

RUN mkdir -p /data

ENV PORT=8080
ENV PUBLIC_DATA_DIR=/data
ENV COOKIE_SECURE=1
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server-public.js"]
