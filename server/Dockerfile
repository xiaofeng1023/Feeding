FROM node:22-slim

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY src ./src
COPY scripts ./scripts

RUN mkdir -p /app/data /app/migration

ENV NODE_ENV=production
ENV PORT=3000
ENV DB_PATH=/app/data/feeding.db

EXPOSE 3000

CMD ["node", "src/index.js"]
