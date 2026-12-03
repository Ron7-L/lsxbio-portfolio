FROM cloudflare/cloudflared:2026.11.2 AS tunnel
FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*
COPY --from=tunnel /usr/local/bin/cloudflared /usr/local/bin/cloudflared
ENV NO_AUTOUPDATE=true
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --include=optional && npm cache clean --force
COPY . .
USER node
RUN cloudflared --version && node --input-type=module -e "import sharp from 'sharp'; import {DatabaseSync} from 'node:sqlite'; new DatabaseSync(':memory:').close(); await sharp({create:{width:8,height:8,channels:3,background:'white'}}).jpeg().toBuffer()"
CMD ["node", "server.mjs", "--with-tunnel"]
