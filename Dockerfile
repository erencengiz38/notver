FROM node:24-bookworm-slim

# LibreOffice + Türkçe karakter destekli fontlar (PPTX -> birebir PDF render için)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice-impress \
    fonts-dejavu \
    fonts-liberation \
    fonts-crosextra-carlito \
    fonts-crosextra-caladea \
    fontconfig \
    && fc-cache -f \
    && rm -rf /var/lib/apt/lists/*

# node:24-bookworm-slim image already has uid 1000 ('node'), matching Hugging Face Spaces uid 1000
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html vite.config.ts tsconfig.json ./
COPY public ./public
COPY src ./src
COPY server ./server

RUN npm run build \
    && mkdir -p /app/data /app/uploads/.pptx_pdf_cache \
    && chown -R node:node /app

USER node

ENV HOME=/home/node \
    NODE_ENV=production \
    PORT=7860

EXPOSE 7860

CMD ["node", "server/index.js"]
